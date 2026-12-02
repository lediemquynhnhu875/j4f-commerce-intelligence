"""Score one product against a frozen model version.

The guarantee this module is built around: ``score_products`` in
``ml/src/scoring/status.py`` contains no corpus-level computation - every status
and every recommendation is decided from one row's own columns. So a product
scored one at a time goes through byte-for-byte the same rules as the batch
pipeline, and the only way the two can disagree is if the *inputs* differ.

Two inputs do differ, both measured on the real snapshot by
ml/experiments/serving/verify_serving.py over 150 products:

* **The prediction.** The pipeline stores out-of-fold figures, so each product's
  reference comes from models that never saw it; a served product is scored by
  the final models, fitted on the whole training set. The gap is a median 0.376
  units, and it is *not* a uniform optimism - the final models predict higher
  for only 43.3% of products. For an unseen product there is no out-of-fold
  alternative, which is why serving uses the final models. ``prediction`` lets
  a caller supply stored values instead, which is how the verification script
  isolates the rules from the models.
* **The baseline.** The pipeline computes a leave-one-out sold rate because the
  product is a member of its own baseline group; a served product is not a
  member, so nothing is removed. That shifts ``baseline_sold_rate`` by a median
  0.0038 and ``baseline_median_sales`` not at all for 90.7% of products.

With the stored prediction supplied, the two paths agreed on status,
status_reason and the full recommendation list for 150 of 150 products, and
retrieved an identical peer group for 149 of 150.

Nothing here fits a model. See ml/src/serving/bundle.py for why.
"""

from __future__ import annotations

import json
from typing import Any

import numpy as np
import pandas as pd
from sklearn.neighbors import NearestNeighbors

from ml.src.models.reference import prepare_features
from ml.src.peers.build import (
    PEER_MEDIAN_COLUMNS,
    _empty_peer_record,
    _peer_record,
    add_peer_action_features,
    peer_text,
    select_peers,
)
from ml.src.scoring.status import score_products
from ml.src.serving.bundle import (
    UNRESOLVED_TYPES,
    ServingBundle,
    assign_quartile,
)

NON_CAUSAL_NOTE_VI = (
    "Kết quả là giả thuyết hỗ trợ quyết định dựa trên một ảnh chụp dữ liệu, "
    "không phải dự báo doanh số và không khẳng định quan hệ nhân quả."
)

# Fields a caller may send. Everything else is derived or looked up.
INPUT_FIELDS = (
    "product_id",
    "product_name",
    "description",
    "seller_id",
    "brand",
    "category_raw",
    "fulfillment_type",
    "price",
    "original_price",
    "discount_rate",
    "rating_average",
    "review_count",
    "quantity_sold",
    "has_video",
    "image_count",
    "product_type",
)


def _number(value: Any) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return float("nan")
    return number if np.isfinite(number) else float("nan")


def _boolean(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    if value is None or (isinstance(value, float) and not np.isfinite(value)):
        return None
    text = str(value).strip().lower()
    if text in {"true", "1", "1.0", "yes"}:
        return True
    if text in {"false", "0", "0.0", "no"}:
        return False
    return None


def derive_fields(product: dict[str, Any]) -> dict[str, Any]:
    """Fill the columns the pipeline derives during cleaning.

    Mirrors ml/src/data/clean.py so a product submitted through the API gets
    the same ``discount_rate``, ``name_length`` and ``description_length`` the
    trained model saw, rather than values computed a second, different way.
    """
    result = {key: product.get(key) for key in INPUT_FIELDS}
    name = "" if result.get("product_name") is None else str(result["product_name"])
    description = "" if result.get("description") is None else str(result["description"])
    result["product_name"] = name
    result["description"] = description
    result["name_length"] = len(name)
    result["description_length"] = len(description)

    price = _number(result.get("price"))
    original = _number(result.get("original_price"))
    discount = _number(result.get("discount_rate"))
    if np.isfinite(discount) and discount > 1:
        discount = discount / 100
    if not np.isfinite(discount) and np.isfinite(price) and np.isfinite(original) and original > 0:
        discount = 1 - price / original
    result["discount_rate"] = float(np.clip(discount, 0, 1)) if np.isfinite(discount) else np.nan
    result["price"] = price

    rating = _number(result.get("rating_average"))
    result["rating_average"] = float(np.clip(rating, 0, 5)) if np.isfinite(rating) else np.nan
    reviews = _number(result.get("review_count"))
    result["review_count"] = int(max(0, round(reviews))) if np.isfinite(reviews) else 0
    sold = _number(result.get("quantity_sold"))
    result["quantity_sold"] = int(max(0, round(sold))) if np.isfinite(sold) else 0
    images = _number(result.get("image_count"))
    result["image_count"] = int(max(0, round(images))) if np.isfinite(images) else 0
    result["has_video"] = _boolean(result.get("has_video"))

    for key, fallback in (("fulfillment_type", "unknown"), ("category_raw", "unknown"),
                          ("brand", "unknown"), ("seller_id", "unknown")):
        value = result.get(key)
        text = "" if value is None else str(value).strip().lower() if key == "fulfillment_type" else str(value).strip()
        result[key] = text or fallback
    result["product_id"] = str(result.get("product_id") or "query")
    return result


class ProductScorer:
    """Scores a product against one frozen bundle. Fits nothing."""

    def __init__(self, bundle: ServingBundle, configuration: str = "model_a") -> None:
        if configuration not in bundle.configurations():
            raise ValueError(
                f"Bundle has no configuration {configuration!r}; it has "
                f"{sorted(bundle.configurations())}"
            )
        models = bundle.models[configuration]
        for required in ("classifier", "regressor", "lower_bound"):
            if required not in models:
                raise ValueError(
                    f"Configuration {configuration!r} is missing {required!r}. Rebuild "
                    "the serving bundle from a run of `train` that saves it."
                )
        self.bundle = bundle
        self.configuration = configuration
        self.models = models
        feature_key = f"{configuration}_features"
        if feature_key not in bundle.models:
            raise ValueError(f"Bundle has no {feature_key}")
        self.numeric = list(bundle.models[feature_key]["numeric"])
        self.categorical = list(bundle.models[feature_key]["categorical"])
        self._corpus = bundle.corpus
        self._seller_ids = self._corpus["seller_id"].to_numpy(dtype=object)
        self._product_ids = self._corpus["product_id"].to_numpy(dtype=object)
        self._peer_numeric = np.column_stack([
            pd.to_numeric(self._corpus[column], errors="coerce").to_numpy(float)
            for column in PEER_MEDIAN_COLUMNS
        ])
        self._peer_video = (
            self._corpus["has_video"]
            .map({True: 1.0, False: 0.0, "True": 1.0, "False": 0.0,
                  "true": 1.0, "false": 0.0})
            .to_numpy(float)
        )
        self._neighbors: dict[str, NearestNeighbors] = {}

    # -- taxonomy ---------------------------------------------------------

    def resolve_product_type(self, product: dict[str, Any]) -> dict[str, Any]:
        """The product's type, from the caller or from the classifier."""
        given = product.get("product_type")
        text = "" if given is None else str(given).strip().lower()
        if text and text not in UNRESOLVED_TYPES:
            return {"product_type": text, "taxonomy_source": "caller", "taxonomy_margin": None}
        if self.bundle.taxonomy is None:
            return {
                "product_type": "unknown",
                "taxonomy_source": "unresolved_no_classifier",
                "taxonomy_margin": None,
            }
        frame = pd.DataFrame([{
            "product_name": product.get("product_name", ""),
            "category_raw": product.get("category_raw", ""),
            "description": product.get("description", ""),
        }])
        label, margin = self.bundle.taxonomy.predict(frame)
        return {
            "product_type": str(label[0]),
            "taxonomy_source": "text_classifier",
            "taxonomy_margin": float(margin[0]),
        }

    # -- peers ------------------------------------------------------------

    def _neighbor_model(self, product_type: str) -> NearestNeighbors:
        if product_type not in self._neighbors:
            index = self.bundle.indexes[product_type]
            candidate_count = min(
                len(index.positions),
                max(self.bundle.config.peer_count + 1, self.bundle.config.peer_count * 4),
            )
            model = NearestNeighbors(
                metric="cosine", algorithm="brute", n_neighbors=candidate_count
            )
            model.fit(index.matrix)
            self._neighbors[product_type] = model
        return self._neighbors[product_type]

    def retrieve_peers(self, product: dict[str, Any], product_type: str) -> dict[str, Any]:
        """The frozen peer group for this product, retrieved as the pipeline would."""
        if product_type not in self.bundle.indexes:
            return {**_empty_peer_record(), "peer_positions": []}
        index = self.bundle.indexes[product_type]
        query = peer_text(pd.DataFrame([{
            "product_name": product.get("product_name", ""),
            "description": product.get("description", ""),
        }]))
        vector = index.vectorizer.transform(query)
        distances, local = self._neighbor_model(product_type).kneighbors(
            vector, return_distance=True
        )
        positions, similarities = select_peers(
            zip(distances[0], local[0]),
            index.positions,
            self._seller_ids,
            str(product.get("seller_id") or "unknown"),
            self.bundle.config,
            exclude_product_id=str(product.get("product_id") or ""),
            product_ids=self._product_ids,
        )
        record = _peer_record(
            self._product_ids, self._peer_numeric, self._peer_video, positions, similarities
        )
        return {**record, "peer_positions": positions}

    def baseline(self, product_type: str, price: float) -> dict[str, Any]:
        """Frozen sales median and sold rate for this type and price quartile."""
        quartile = assign_quartile(price, self.bundle.quartile_edges.get(product_type, []))
        table = self.bundle.baselines
        match = table[
            table["product_type"].eq(product_type) & table["price_quartile"].eq(quartile)
        ]
        if match.empty:
            return {
                "price_quartile": quartile,
                "baseline_peer_count": 0,
                "baseline_median_sales": np.nan,
                "baseline_sold_rate": np.nan,
            }
        row = match.iloc[0]
        return {
            "price_quartile": quartile,
            "baseline_peer_count": int(row["baseline_peer_count"]),
            "baseline_median_sales": _number(row["baseline_median_sales"]),
            "baseline_sold_rate": _number(row["baseline_sold_rate"]),
        }

    # -- model ------------------------------------------------------------

    def predict(self, frame: pd.DataFrame) -> pd.DataFrame:
        """Reference figure and conformal interval from the final fitted models.

        The same composition the pipeline uses: a sale-probability classifier
        times a conditional-sales regressor on the log1p scale, with the
        group-conditional lower bound applied afterwards.
        """
        features = prepare_features(frame, self.numeric, self.categorical)
        probability = self.models["classifier"].predict_proba(features)[:, 1]
        conditional = np.maximum(0.0, np.expm1(self.models["regressor"].predict(features)))
        reference = np.maximum(0.0, probability * conditional)
        bound = self.models["lower_bound"]
        return pd.DataFrame({
            "product_id": frame["product_id"].astype(str).to_numpy(),
            "sale_probability": probability,
            "conditional_sales": conditional,
            "reference_sales": reference,
            "prediction_lower": bound.lower_bound(reference, probability),
            "prediction_upper": bound.upper_bound(reference, probability),
            "model_version": self.bundle.model_version,
        })

    # -- assembly ---------------------------------------------------------

    def peer_features_row(self, product: dict[str, Any]) -> pd.DataFrame:
        """A one-row equivalent of the pipeline's peer_features table.

        Built so the query row and its retrieved peers sit in one frame, which
        is what ``add_peer_action_features`` needs in order to describe the
        well-selling peers - it reads the peers' own sales and video flags.
        """
        derived = derive_fields(product)
        resolved = self.resolve_product_type(derived)
        product_type = resolved["product_type"]
        derived["product_type"] = product_type
        peers = self.retrieve_peers(derived, product_type)
        peer_positions = peers.pop("peer_positions")
        baseline = self.baseline(product_type, derived["price"])

        config = self.bundle.config
        valid = np.isfinite(derived["price"]) and derived["price"] > 0
        row: dict[str, Any] = {
            **derived,
            **peers,
            **baseline,
            "taxonomy_match": resolved["taxonomy_source"],
            "taxonomy_source": resolved["taxonomy_source"],
            "valid_for_model": bool(valid),
            "data_quality_issue": "none" if valid else "non_positive_price",
            "source_file": "api_request",
            "date_created_raw": "",
            "peer_config": json.dumps({
                "peer_count": config.peer_count,
                "minimum_peer_count": config.minimum_peer_count,
                "minimum_mean_peer_similarity": config.minimum_mean_peer_similarity,
                "text_max_features": config.text_max_features,
                "text_min_document_frequency": config.text_min_document_frequency,
                "exclude_same_seller_from_peers": config.exclude_same_seller_from_peers,
            }, ensure_ascii=False),
        }
        reason = ""
        if not valid:
            reason = "invalid_essential_data"
        elif product_type in UNRESOLVED_TYPES:
            reason = "unresolved_product_type"
        elif row["peer_count"] < config.minimum_peer_count:
            reason = "peer_count_below_minimum"
        elif not (
            np.isfinite(_number(row["mean_peer_similarity"]))
            and _number(row["mean_peer_similarity"]) >= config.minimum_mean_peer_similarity
        ):
            reason = "peer_similarity_below_minimum"
        row["peer_quality_reason"] = reason
        row["insufficient_data"] = bool(reason)

        columns = self.bundle.peer_feature_columns or list(row)
        query = pd.DataFrame([{column: row.get(column) for column in columns}])

        if len(peer_positions):
            # reset_index first: the corpus rows keep their original labels, and
            # building a frame from them under a fresh index would reindex every
            # column to NaN instead of carrying the values across.
            peer_rows = self._corpus.iloc[peer_positions].reset_index(drop=True)
            peer_frame = pd.DataFrame({
                column: (peer_rows[column] if column in peer_rows
                         else pd.Series([None] * len(peer_rows)))
                for column in columns
            })
            # The peers are present only so the query's good-peer features can
            # read their sales and video flags; they carry no peers of their own.
            peer_frame["peer_ids"] = "[]"
            combined = pd.concat([query, peer_frame], ignore_index=True)
        else:
            combined = query
        with_actions = add_peer_action_features(combined)
        return with_actions.iloc[[0]].reset_index(drop=True)

    def score(
        self, product: dict[str, Any], prediction: pd.DataFrame | None = None
    ) -> dict[str, Any]:
        """Status, reference interval, peer evidence and ranked recommendations."""
        frame = self.peer_features_row(product)
        predictions = self.predict(frame) if prediction is None else prediction
        scored = score_products(frame, predictions, self.bundle.config)
        result = scored.iloc[0].to_dict()
        recommendations = result.get("recommendations")
        if isinstance(recommendations, str):
            result["recommendations"] = json.loads(recommendations)
        result["model_version"] = self.bundle.model_version
        result["configuration"] = self.configuration
        result["peer_ids"] = json.loads(frame["peer_ids"].iloc[0])
        result["analysis_is_hypothesis"] = True
        result["disclaimer_vi"] = NON_CAUSAL_NOTE_VI
        return result
