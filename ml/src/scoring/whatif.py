"""Counterfactual scenarios over the actionable features of Model A.

A recommendation tells a seller that their product has four fewer images than
its peer group. The obvious next question is what the reference would look like
if they added them. This module answers that question with the model that is
already trained, and is careful about what the answer means.

**The answer is not a causal effect.** Re-predicting with a changed feature says
"the model places a product like yours, but with nine images, here" - it is a
statement about the model's fitted surface over a snapshot, not about what would
happen if this seller acted. Products with more images may sell more because
attentive sellers both photograph well and price well. Nothing here separates
those. Every returned scenario carries that statement in ``interpretation``, so
a consumer cannot render the number without it.

Three guards keep the output honest:

* **Only actionable features are levers.** Model B's ``review_count`` and
  ``rating_average`` predict well but a seller cannot set them, and inviting a
  seller to "simulate" a higher review count would be an invitation to game a
  number rather than improve a listing. Requesting one raises ``ValueError``.
* **Extrapolation is flagged.** A lever moved outside the range the model was
  fitted on is reported with ``within_observed_range: False``, because a
  gradient-boosted tree extrapolates as a flat line and the prediction carries
  no information there.
* **Linked features move together.** ``discount_rate`` is derived from price and
  ``original_price``; changing price while holding the discount fixed builds a
  feature vector the model never saw. Price changes recompute the discount the
  same way ``ml/src/data/clean.py`` does.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping

import numpy as np
import pandas as pd

from ml.src.models.reference import prepare_features
from ml.src.scoring.intervals import MondrianLowerBound


NON_CAUSAL_NOTE_VI = (
    "Kết quả mô phỏng là vị trí của một sản phẩm tương tự trên bề mặt dự đoán "
    "của mô hình, không phải tác động nhân quả của việc thay đổi. Dữ liệu là "
    "snapshot quan sát, không phải thử nghiệm có đối chứng."
)


@dataclass(frozen=True)
class Lever:
    """One feature a seller can actually change on a listing."""

    feature: str
    label_vi: str
    rule_id: str | None = None
    integer: bool = False
    minimum: float = 0.0

    def coerce(self, value: Any) -> float:
        number = float(value)
        if not np.isfinite(number):
            raise ValueError(f"Scenario value for {self.feature} must be finite")
        number = max(self.minimum, number)
        return float(round(number)) if self.integer else number


# Keyed by feature name. Each lever maps to the recommendation rule that would
# raise it, so a scenario can be offered directly from a recommendation.
ACTIONABLE_LEVERS: dict[str, Lever] = {
    "price": Lever("price", "Giá bán", "review_price_positioning", minimum=1.0),
    "image_count": Lever("image_count", "Số ảnh", "add_product_images", integer=True),
    "has_video": Lever("has_video", "Có video", "consider_product_video", integer=True),
    "description_length": Lever(
        "description_length", "Độ dài mô tả", "improve_product_description", integer=True
    ),
    "name_length": Lever(
        "name_length", "Độ dài tên sản phẩm", "review_visibility_and_stock", integer=True
    ),
}

# Predictive but not actionable: a seller cannot decide their own review count or
# rating, so these are rejected as levers rather than silently simulated.
BLOCKED_LEVERS = {
    "review_count": "Số đánh giá do người mua tạo ra, người bán không đặt được.",
    "rating_average": "Điểm đánh giá do người mua tạo ra, người bán không đặt được.",
    "quantity_sold": "Lượng bán là kết quả cần dự đoán, không phải đầu vào điều chỉnh được.",
    "product_type": "Loại sản phẩm là danh tính của sản phẩm, không phải đòn bẩy cải thiện.",
}


def observed_ranges(products: pd.DataFrame) -> dict[str, tuple[float, float]]:
    """Per-lever range seen in training, used to flag extrapolation."""
    ranges: dict[str, tuple[float, float]] = {}
    for feature in ACTIONABLE_LEVERS:
        values = pd.to_numeric(products.get(feature), errors="coerce")
        if values is None:
            continue
        finite = values[np.isfinite(values)]
        if finite.empty:
            continue
        ranges[feature] = (float(finite.min()), float(finite.max()))
    return ranges


def peer_targets(row: Mapping[str, Any]) -> dict[str, float]:
    """Lever values that would bring the product level with its peer median.

    Only levers whose peer reference is actually present are returned, so a
    product without a usable peer group yields no scenario rather than a
    scenario against a fabricated target.
    """
    targets: dict[str, float] = {}
    pairs = [
        ("image_count", "peer_median_image_count"),
        ("description_length", "peer_median_description_length"),
        ("price", "peer_median_price"),
    ]
    for feature, reference in pairs:
        current = pd.to_numeric(row.get(feature), errors="coerce")
        target = pd.to_numeric(row.get(reference), errors="coerce")
        if not np.isfinite(current) or not np.isfinite(target):
            continue
        # Images and description: only propose raising them. Price: only lowering.
        if feature == "price" and target < current:
            targets[feature] = float(target)
        elif feature != "price" and target > current:
            targets[feature] = float(target)
    if str(row.get("has_video")).strip().lower() in {"false", "0", "0.0", "no"}:
        targets["has_video"] = 1.0
    return targets


def _apply(row: Mapping[str, Any], changes: Mapping[str, float]) -> dict[str, Any]:
    """Row with the scenario applied, including features derived from a lever."""
    updated = dict(row)
    for feature, value in changes.items():
        updated[feature] = value
    if "price" in changes:
        original = pd.to_numeric(row.get("original_price"), errors="coerce")
        price = float(changes["price"])
        if np.isfinite(original) and original > 0:
            # Same derivation as ml/src/data/clean.py, clipped to [0, 1].
            updated["discount_rate"] = float(np.clip(1.0 - price / float(original), 0.0, 1.0))
    return updated


def _predict(model: Mapping[str, Any], features_spec: Mapping[str, list[str]],
             rows: list[Mapping[str, Any]]) -> tuple[np.ndarray, np.ndarray]:
    frame = pd.DataFrame(rows)
    features = prepare_features(frame, list(features_spec["numeric"]), list(features_spec["categorical"]))
    probability = model["classifier"].predict_proba(features)[:, 1]
    conditional = np.maximum(0.0, np.expm1(model["regressor"].predict(features)))
    return probability, conditional


def simulate(
    bundle: Mapping[str, Any],
    row: Mapping[str, Any],
    changes: Mapping[str, Any],
    *,
    ranges: Mapping[str, tuple[float, float]] | None = None,
    bound: MondrianLowerBound | None = None,
) -> dict[str, Any]:
    """Re-predict the reference for one product under one scenario.

    ``bundle`` is the dict ``train_reference_models`` persists, from which only
    Model A is read: Model A is the flagging model and the only one whose
    features a seller controls.

    ``bound`` is an optional calibrated lower bound. Supplying it matters,
    because the Mondrian radius is chosen by predicted probability: a scenario
    that changes the probability also moves the product to a different stratum,
    so the interval width changes with it.
    """
    if not changes:
        raise ValueError("A scenario needs at least one lever")
    for feature in changes:
        if feature in BLOCKED_LEVERS:
            raise ValueError(f"{feature} is not an actionable lever: {BLOCKED_LEVERS[feature]}")
        if feature not in ACTIONABLE_LEVERS:
            raise ValueError(
                f"{feature} is not a known lever; expected one of {sorted(ACTIONABLE_LEVERS)}"
            )

    model = bundle["model_a"]
    spec = bundle["model_a_features"]
    coerced = {name: ACTIONABLE_LEVERS[name].coerce(value) for name, value in changes.items()}

    before = dict(row)
    after = _apply(row, coerced)
    probability, conditional = _predict(model, spec, [before, after])
    reference = np.maximum(0.0, probability * conditional)

    detail: dict[str, Any] = {}
    extrapolated = False
    for feature, value in coerced.items():
        current = pd.to_numeric(row.get(feature), errors="coerce")
        span = (ranges or {}).get(feature)
        within = True if span is None else bool(span[0] <= value <= span[1])
        extrapolated = extrapolated or not within
        detail[feature] = {
            "label_vi": ACTIONABLE_LEVERS[feature].label_vi,
            "from": float(current) if np.isfinite(current) else None,
            "to": float(value),
            "within_observed_range": within,
            "observed_range": [float(span[0]), float(span[1])] if span else None,
        }

    scenario: dict[str, Any] = {
        "changes": detail,
        "sale_probability": {
            "before": float(probability[0]),
            "after": float(probability[1]),
            "change": float(probability[1] - probability[0]),
        },
        "reference_sales": {
            "before": float(reference[0]),
            "after": float(reference[1]),
            "change": float(reference[1] - reference[0]),
        },
        "extrapolated": extrapolated,
        "model_version": bundle.get("model_version"),
        "interpretation": NON_CAUSAL_NOTE_VI,
    }

    if bound is not None:
        lower = bound.lower_bound(reference, probability)
        radius = bound.radius_for(probability)
        scenario["prediction_lower"] = {
            "before": float(lower[0]),
            "after": float(lower[1]),
            "change": float(lower[1] - lower[0]),
        }
        scenario["interval_radius_log1p"] = {
            "before": float(radius[0]),
            "after": float(radius[1]),
        }
        observed = pd.to_numeric(row.get("quantity_sold"), errors="coerce")
        if np.isfinite(observed):
            # Whether the underperformance test flips, which is the only thing
            # the interval is used for.
            scenario["below_lower_bound"] = {
                "before": bool(observed < lower[0]),
                "after": bool(observed < lower[1]),
            }

    if extrapolated:
        scenario["warning"] = (
            "Có đòn bẩy vượt khoảng giá trị mô hình từng thấy; cây quyết định "
            "không ngoại suy nên kết quả ngoài khoảng này không mang thông tin."
        )
    return scenario


def simulate_peer_targets(
    bundle: Mapping[str, Any],
    row: Mapping[str, Any],
    *,
    ranges: Mapping[str, tuple[float, float]] | None = None,
    bound: MondrianLowerBound | None = None,
    combined: bool = True,
) -> dict[str, Any]:
    """One scenario per lever that is behind its peer median, plus the combination.

    This is the form a product surface wants: each recommendation gets the
    scenario for its own lever, and the combination answers "what if I did all
    of it", which is not the sum of the parts because the model is non-additive.
    """
    targets = peer_targets(row)
    scenarios = {
        feature: simulate(bundle, row, {feature: value}, ranges=ranges, bound=bound)
        for feature, value in targets.items()
    }
    result: dict[str, Any] = {"per_lever": scenarios}
    if combined and len(targets) > 1:
        result["combined"] = simulate(bundle, row, targets, ranges=ranges, bound=bound)
        separate = sum(item["reference_sales"]["change"] for item in scenarios.values())
        result["combined"]["sum_of_separate_changes"] = float(separate)
        result["combined"]["note"] = (
            "Tổng các thay đổi riêng lẻ không bằng thay đổi khi làm đồng thời, "
            "vì mô hình không cộng tính."
        )
    return result
