from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

import numpy as np
import pandas as pd

from ml.src.config import PipelineConfig


STATUS_LABELS_VI = {
    "positive_feedback_low_sales": "Phản hồi tốt nhưng bán thấp",
    "low_rating_low_sales": "Đánh giá thấp và bán thấp",
    "performing_well": "Đang tốt",
    "untapped_potential": "Tiềm năng chưa khai thác",
    "difficult_to_sell": "Khó bán theo dữ liệu",
    "insufficient_data": "Chưa đủ dữ liệu",
}

# Decision 0014. Under `low_sales_rule: peer_p25` a product that has sold is
# compared with its own peers' sales, and review feedback no longer splits the
# low-sales status: in the snapshot every product the rule flags has fewer than
# ten reviews, because reviews accumulate with sales (Spearman 0.815). The two
# feedback-split statuses are therefore never emitted under this rule.
PEER_P25_LOW_SALES_STATUS = "below_peer_sales"
PEER_P25_STATUS_LABELS_VI = {
    PEER_P25_LOW_SALES_STATUS: "Bán thấp hơn sản phẩm tương tự",
    "performing_well": "Đang tốt",
    "untapped_potential": "Tiềm năng chưa khai thác",
    "difficult_to_sell": "Khó bán theo dữ liệu",
    "insufficient_data": "Chưa đủ dữ liệu",
}
LOW_SALES_RULES = ("lower_bound", "peer_p25")


def status_labels(config: PipelineConfig) -> dict[str, str]:
    """The statuses the configured low-sales rule can emit, with display labels."""
    _check_low_sales_rule(config)
    return PEER_P25_STATUS_LABELS_VI if config.low_sales_rule == "peer_p25" else STATUS_LABELS_VI


def _check_low_sales_rule(config: PipelineConfig) -> None:
    if config.low_sales_rule not in LOW_SALES_RULES:
        raise ValueError(
            f"Unknown low_sales_rule {config.low_sales_rule!r}; expected one of {LOW_SALES_RULES}"
        )

STATUS_REASONS_VI = {
    "out_of_scope_product": "Sản phẩm nằm ngoài phạm vi phân tích thời trang của dự án.",
    "unresolved_product_type": "Chưa xác định được loại sản phẩm để xây cơ sở so sánh đáng tin cậy.",
    "zero_sales_high_reference_probability": "Chưa ghi nhận bán hàng; xác suất có bán tham chiếu từ 50% trở lên.",
    "zero_sales_low_reference_probability": "Chưa ghi nhận bán hàng; xác suất có bán tham chiếu thấp hơn 50%.",
    "sales_not_below_prediction_interval": "Lượng bán ghi nhận không thấp hơn cận dưới của mức bán tham chiếu.",
    "good_feedback_sales_below_lower_bound": "Lượng bán thấp hơn cận dưới tham chiếu; rating tốt và đủ số đánh giá.",
    "low_rating_sales_below_lower_bound": "Lượng bán thấp hơn cận dưới tham chiếu; rating thấp và đủ số đánh giá.",
    "insufficient_feedback_for_low_sales_interpretation": "Lượng bán thấp hơn cận dưới tham chiếu nhưng chưa đủ phản hồi để diễn giải.",
    "peer_count_below_minimum": "Chưa đủ sản phẩm tương đồng để phân tích.",
    "peer_similarity_below_minimum": "Độ tương đồng trung bình của nhóm peer chưa đạt ngưỡng.",
    "invalid_essential_data": "Dữ liệu thiết yếu của sản phẩm không hợp lệ.",
    "missing_observed_sales": "Chưa có số lượng bán hợp lệ để so sánh.",
    "missing_reference_prediction": "Chưa có dự đoán tham chiếu hợp lệ cho sản phẩm.",
    "peer_quality_failed": "Chưa đủ cơ sở so sánh từ nhóm sản phẩm tương đồng.",
    "sales_below_selling_peer_reference": (
        "Lượng bán thấp hơn mức giữa của nhóm sản phẩm tương tự và chưa bằng một nửa "
        "mức bán thấp (phân vị 25) của các sản phẩm tương tự đã có bán."
    ),
    "sales_not_below_peer_reference": "Lượng bán không thấp rõ rệt so với nhóm sản phẩm tương tự.",
    "peer_price_segment_mismatch": (
        "Lượng bán thấp hơn nhóm sản phẩm tương tự, nhưng giá sản phẩm chênh quá xa "
        "giá giữa của nhóm nên chưa so sánh được."
    ),
}

# How well this snapshot supports each rule's premise, measured with the what-if
# scenarios in ml/src/scoring/whatif.py over all 41,576 products (see
# docs/verification/ws3-ws4-findings.md). Three tiers, because "measured and
# found to do nothing" is a different claim from "never measured":
#
#   supported   the model responds consistently when the lever moves
#               price -> peer median: 92.0% of products rise, median +2.91
#   unsupported the model does not respond, measured
#               images -> peer median: 50.6% rise / 45.5% fall, median +0.00
#               description -> threshold: 54.3% / 39.2%, median +0.02
#   unmeasured  no lever exists for it in Model A, so no scenario can be run
#
# Ahead of all three sits one precondition. A listing that cannot be found, or
# has nothing in stock, makes every other lever moot: there is no point advising
# a price change on a product nobody can buy. That rule also only fires for
# untapped_potential, where it is the status's own finding, so it leads.
#
# Recommendations are ordered by tier first and gap size second, so a rule the
# data cannot support never leads the list. It is not removed: the gap it
# reports is real, and absence of evidence here is not evidence of absence -
# the model is correlational and these fields carry little usable variance.
EVIDENCE_PRECONDITION = "precondition"
EVIDENCE_SUPPORTED = "supported"
EVIDENCE_UNMEASURED = "unmeasured"
EVIDENCE_UNSUPPORTED = "unsupported"

EVIDENCE_TIERS: dict[str, str] = {
    "review_visibility_and_stock": EVIDENCE_PRECONDITION,
    "review_price_positioning": EVIDENCE_SUPPORTED,
    "consider_product_video": EVIDENCE_UNMEASURED,
    "review_quality_feedback": EVIDENCE_UNMEASURED,
    "add_product_images": EVIDENCE_UNSUPPORTED,
    "improve_product_description": EVIDENCE_UNSUPPORTED,
}

_TIER_ORDER = {
    EVIDENCE_PRECONDITION: 0,
    EVIDENCE_SUPPORTED: 1,
    EVIDENCE_UNMEASURED: 2,
    EVIDENCE_UNSUPPORTED: 3,
}

# Appended to validation_needed, never to action: the caveat is about what still
# needs proving, which is exactly what that field is for, and it keeps the
# recommendation object's five keys unchanged for the strict backend schema.
UNSUPPORTED_EVIDENCE_NOTE_VI = (
    " Lưu ý: snapshot hiện tại chưa cho thấy mối liên hệ giữa yếu tố này và "
    "lượng bán, nên cần thử nghiệm có đối chứng trước khi kết luận."
)


def _tier(rule_id: str) -> str:
    return EVIDENCE_TIERS.get(rule_id, EVIDENCE_UNMEASURED)


# The snapshot's description field is a capped preview: every value ends in an
# ellipsis and the shortest are the ellipsis alone, meaning no description at
# all. Anything this short carries no text of the seller's own.
EMPTY_DESCRIPTION_LENGTH = 5

SCORING_RULES_VERSION = "rule-based-v2-good-peer-video"
PEER_P25_SCORING_RULES_VERSION = "rule-based-v3-peer-p25"

ANALYSIS_LIMITATION_VI = (
    "Trạng thái và đề xuất là giả thuyết cần rà soát từ dữ liệu snapshot; "
    "không xác định nguyên nhân hoặc bảo đảm tăng doanh số. "
    "Chưa xác minh thời gian quan sát lượng bán; kết quả phụ thuộc chất lượng taxonomy và peer."
)


def _number(value: Any) -> float | None:
    try:
        number = float(value)
        return number if np.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def _boolean(value: Any) -> bool | None:
    if value is None or pd.isna(value):
        return None
    return {"true": True, "1": True, "1.0": True, "yes": True,
            "false": False, "0": False, "0.0": False, "no": False}.get(
        str(value).strip().lower()
    )


def _evidence(row: pd.Series, peer_sales: bool = False) -> list[dict[str, Any]]:
    comparisons = [
        ("price", "peer_median_price"),
        ("discount_rate", "peer_median_discount_rate"),
        ("image_count", "peer_median_image_count"),
        ("rating_average", "peer_median_rating_average"),
        ("review_count", "peer_median_review_count"),
        ("description_length", "peer_median_description_length"),
    ]
    evidence: list[dict[str, Any]] = []
    for observed_column, peer_column in comparisons:
        observed = _number(row.get(observed_column))
        peer_median = _number(row.get(peer_column))
        evidence.append(
            {
                "metric": observed_column,
                "observed": observed,
                "peer_median": peer_median,
                "difference": observed - peer_median
                if observed is not None and peer_median is not None
                else None,
            }
        )
    evidence.append(
        {
            "metric": "has_video",
            "observed": _boolean(row.get("has_video")),
            "peer_share": _number(row.get("peer_video_share")),
            "good_peer_share": _number(row.get("good_peer_video_share")),
            "good_peer_count": _number(row.get("good_peer_count")),
            "good_peer_video_known_count": _number(row.get("good_peer_video_known_count")),
            "good_peer_sales_threshold": _number(row.get("good_peer_sales_threshold")),
        }
    )
    evidence.append({
        "metric": "quantity_sold",
        "observed": _number(row.get("quantity_sold")),
        "reference_sales": _number(row.get("reference_sales")),
        "prediction_lower": _number(row.get("prediction_lower")),
        "prediction_upper": _number(row.get("prediction_upper")),
        "sale_probability": _number(row.get("sale_probability")),
    })
    evidence.append({
        "metric": "peer_quality",
        "peer_count": _number(row.get("peer_count")),
        "mean_peer_similarity": _number(row.get("mean_peer_similarity")),
    })
    if peer_sales:
        # Only under the peer_p25 rule, so the lower_bound output is unchanged.
        evidence.append({
            "metric": "peer_sales",
            "observed": _number(row.get("quantity_sold")),
            "peer_median": _number(row.get("peer_median_quantity_sold")),
            "selling_peer_sales_p25": _number(row.get("selling_peer_sales_p25")),
            "selling_peer_count": _number(row.get("selling_peer_count")),
        })
    return evidence


def _quantity(value: float) -> str:
    """Thousands-separated integer, for amounts a seller reads as money."""
    return f"{value:,.0f}".replace(",", ".")


# Each rule reports how far the product sits from its peer reference on one
# observable attribute, as a share of that reference. The scores are what the
# ordering below is built from; see ``_recommendations``.
def _recommendations(row: pd.Series, config: PipelineConfig) -> list[dict[str, str]]:
    """Ranked improvement hypotheses, each carrying this product's own numbers.

    Returned **most significant gap first**. The ordering is by relative
    shortfall against the peer reference, not by predicted sales impact: the
    snapshot cannot support a causal claim, so the list answers "where is this
    product furthest from its comparison group" and nothing stronger.

    Consumers must preserve list order. ``action`` is capped at 255 characters
    to match ``improvement_actions.title``.
    """
    if _boolean(row.get("peer_insufficient_data")) is not False:
        return []
    if row.get("status_reason") in {"missing_reference_prediction", "missing_observed_sales"}:
        return []

    candidates: list[tuple[float, dict[str, str]]] = []

    probability = _number(row.get("sale_probability"))
    if row.get("status") == "untapped_potential":
        share = f"{probability:.0%}" if probability is not None else "cao"
        candidates.append((
            probability if probability is not None else 0.0,
            {
                "rule_id": "review_visibility_and_stock",
                "evidence": f"Chưa phát sinh bán hàng; xác suất có bán tham chiếu là {share}.",
                "hypothesis": "Khả năng hiển thị hoặc cách diễn đạt tên sản phẩm có thể cần rà soát.",
                "action": (
                    f"Kiểm tra từ khóa trong tên, khả năng xuất hiện khi tìm kiếm và tồn kho: "
                    f"mức tham chiếu cho sản phẩm tương tự là {share} khả năng có bán, "
                    f"nhưng sản phẩm này chưa ghi nhận đơn nào."
                ),
                "validation_needed": "Bổ sung dữ liệu lượt hiển thị, lượt nhấp và tồn kho để xác minh.",
            },
        ))

    price = _number(row.get("price"))
    peer_price = _number(row.get("peer_median_price"))
    if price is not None and peer_price and price > peer_price * (1 + config.price_gap_ratio):
        premium = (price / peer_price) - 1
        candidates.append((
            premium,
            {
                "rule_id": "review_price_positioning",
                "evidence": f"Giá cao hơn trung vị peer {premium:.0%}.",
                "hypothesis": "Định vị giá có thể chưa phù hợp với nhóm sản phẩm tương đồng.",
                "action": (
                    f"Rà soát định vị giá: {_quantity(price)}đ cao hơn trung vị peer "
                    f"({_quantity(peer_price)}đ) {premium:.0%}. Về ngang nhóm peer cần giảm "
                    f"{_quantity(price - peer_price)}đ; nếu giữ giá, hãy nêu rõ điểm khác biệt."
                ),
                "validation_needed": "Theo dõi thay đổi lượt xem, chuyển đổi và doanh số sau thử nghiệm giá.",
            },
        ))

    images = _number(row.get("image_count"))
    peer_images = _number(row.get("peer_median_image_count"))
    if images is not None and peer_images is not None and images < peer_images:
        missing = peer_images - images
        candidates.append((
            missing / peer_images if peer_images else 0.0,
            {
                "rule_id": "add_product_images",
                "evidence": f"Sản phẩm có {images:.0f} ảnh; trung vị peer là {peer_images:.0f}.",
                "hypothesis": "Thông tin hình ảnh có thể chưa đủ để người mua đánh giá sản phẩm.",
                "action": (
                    f"Bổ sung khoảng {missing:.0f} ảnh để đạt trung vị peer ({peer_images:.0f} ảnh, "
                    f"hiện có {images:.0f}), ưu tiên ảnh rõ chất liệu, kích thước và các góc sử dụng."
                ),
                "validation_needed": "So sánh tương tác và chuyển đổi trước/sau khi bổ sung ảnh.",
            },
        ))

    peer_video_share = _number(row.get("good_peer_video_share"))
    known_video_count = _number(row.get("good_peer_video_known_count")) or 0
    no_video = _boolean(row.get("has_video")) is False
    if (no_video and peer_video_share is not None
            and known_video_count >= config.minimum_good_peer_video_count
            and peer_video_share >= config.video_peer_share_threshold):
        candidates.append((
            peer_video_share,
            {
                "rule_id": "consider_product_video",
                "evidence": f"Không có video; {peer_video_share:.0%} trong {known_video_count:.0f} peer bán ở nhóm trên và biết rõ trạng thái video có video.",
                "hypothesis": "Video có thể giúp trình bày hình dáng hoặc cách sử dụng rõ hơn.",
                "action": (
                    f"Kiểm tra khả năng bổ sung video ngắn: {peer_video_share:.0%} trong "
                    f"{known_video_count:.0f} peer bán ở nhóm trên có video, sản phẩm này chưa có."
                ),
                "validation_needed": "Theo dõi thời gian xem và chuyển đổi sau khi bổ sung video.",
            },
        ))

    description = _number(row.get("description_length"))
    peer_description = _number(row.get("peer_median_description_length"))
    description_threshold = max(100.0, (peer_description or 0) * (1 - config.description_gap_ratio))
    if description is not None and description < description_threshold:
        missing = description_threshold - description
        # No character target is quoted. The snapshot's description field is a
        # preview capped at about 200 characters (every value ends in an
        # ellipsis), so both this product's length and the peer median are
        # floored by the collection, not by the listings. The gap is real
        # evidence that the description is thin; its size in characters is not.
        # See docs/verification/ws3-ws4-findings.md.
        if description <= EMPTY_DESCRIPTION_LENGTH:
            evidence = "Sản phẩm chưa có mô tả trong dữ liệu thu được."
            action = (
                "Viết mô tả cho sản phẩm: chất liệu, kích thước, công dụng và "
                "hướng dẫn sử dụng, kèm các câu hỏi người mua thường đặt."
            )
        else:
            evidence = (
                "Mô tả mỏng hơn mức tham chiếu của nhóm peer; dữ liệu nguồn "
                "chỉ lưu được phần đầu mô tả nên chưa đo được độ dài thật."
            )
            action = (
                "Bổ sung mô tả: chất liệu, kích thước, công dụng và hướng dẫn "
                "sử dụng, kèm các câu hỏi người mua thường đặt."
            )
        candidates.append((
            missing / description_threshold,
            {
                "rule_id": "improve_product_description",
                "evidence": evidence,
                "hypothesis": "Mô tả có thể thiếu thông tin hỗ trợ quyết định mua.",
                "action": action,
                "validation_needed": (
                    "Thu lại mô tả đầy đủ từ trang chi tiết sản phẩm để đo đúng độ dài, "
                    "rà soát nội dung với câu hỏi thường gặp và theo dõi chuyển đổi."
                ),
            },
        ))

    rating = _number(row.get("rating_average"))
    reviews = _number(row.get("review_count")) or 0
    if rating is not None and 0 < rating < config.positive_rating_threshold and reviews >= config.minimum_review_evidence:
        deficit = config.positive_rating_threshold - rating
        candidates.append((
            deficit / config.positive_rating_threshold,
            {
                "rule_id": "review_quality_feedback",
                "evidence": f"Rating {rating:.1f}/5 từ {reviews:.0f} đánh giá.",
                "hypothesis": "Có thể tồn tại vấn đề lặp lại về chất lượng hoặc trải nghiệm sau mua.",
                "action": (
                    f"Đọc đánh giá và phân nhóm phản hồi trước khi thay đổi sản phẩm: rating "
                    f"{rating:.1f}/5 từ {reviews:.0f} đánh giá, thấp hơn ngưỡng tham chiếu "
                    f"{config.positive_rating_threshold:.1f}/5 là {deficit:.1f} điểm."
                ),
                "validation_needed": "Ghi nhận tần suất từng vấn đề và theo dõi rating sau cải thiện.",
            },
        ))

    # Tier first, then gap size. Stable, so equal keys keep rule-evaluation
    # order and the output is deterministic for a given row.
    for _, recommendation in candidates:
        if _tier(recommendation["rule_id"]) == EVIDENCE_UNSUPPORTED:
            recommendation["validation_needed"] += UNSUPPORTED_EVIDENCE_NOTE_VI
    ranked = sorted(
        candidates,
        key=lambda item: (_TIER_ORDER[_tier(item[1]["rule_id"])], -item[0]),
    )
    return [recommendation for _, recommendation in ranked]


def _status(row: pd.Series, config: PipelineConfig) -> tuple[str, str]:
    if _boolean(row.get("peer_insufficient_data")) is not False:
        reason = row.get("peer_quality_reason")
        return "insufficient_data", str(reason) if pd.notna(reason) and reason else "peer_quality_failed"
    sales = _number(row.get("quantity_sold"))
    if sales is None or sales < 0:
        return "insufficient_data", "missing_observed_sales"
    probability = _number(row.get("sale_probability"))
    reference = _number(row.get("reference_sales"))
    lower = _number(row.get("prediction_lower"))
    upper = _number(row.get("prediction_upper"))
    if (reference is None or reference < 0 or probability is None
            or not 0 <= probability <= 1 or lower is None or upper is None
            or not 0 <= lower <= reference <= upper):
        return "insufficient_data", "missing_reference_prediction"

    if sales <= 0:
        if probability >= config.high_sale_probability_threshold:
            return "untapped_potential", "zero_sales_high_reference_probability"
        return "difficult_to_sell", "zero_sales_low_reference_probability"

    if config.low_sales_rule == "peer_p25":
        return _peer_p25_status(row, sales, config)

    if sales >= lower:
        return "performing_well", "sales_not_below_prediction_interval"

    reviews = _number(row.get("review_count")) or 0.0
    rating = _number(row.get("rating_average"))
    if reviews < config.minimum_review_evidence or rating is None or not 0 < rating <= 5:
        return "insufficient_data", "insufficient_feedback_for_low_sales_interpretation"
    if rating >= config.positive_rating_threshold:
        return "positive_feedback_low_sales", "good_feedback_sales_below_lower_bound"
    return "low_rating_low_sales", "low_rating_sales_below_lower_bound"


def _peer_p25_status(row: pd.Series, sales: float, config: PipelineConfig) -> tuple[str, str]:
    """Decision 0014: low when well below the peers that sell, and below the group.

    Each condition answers a failure seen in manual review. Half of a P25 of at
    least five orders is the core test; the peer median keeps a product that
    out-sells most of its group from being flagged against the few peers that
    sell; the minimum median keeps a gap of one or two orders from counting; the
    price band withholds a verdict when the peers sit in another price segment.
    Reviews are not read here.
    """
    median = _number(row.get("peer_median_quantity_sold"))
    p25 = _number(row.get("selling_peer_sales_p25"))
    low = (
        median is not None and p25 is not None
        and p25 >= config.low_sales_minimum_selling_peer_p25
        and median >= config.low_sales_minimum_peer_median
        and sales < median
        and sales < config.low_sales_maximum_ratio_to_p25 * p25
    )
    if not low:
        return "performing_well", "sales_not_below_peer_reference"
    price = _number(row.get("price"))
    peer_price = _number(row.get("peer_median_price"))
    band = config.low_sales_price_band
    comparable = (
        price is not None and peer_price is not None and price > 0 and peer_price > 0
        and 1 / band <= price / peer_price <= band
    )
    if not comparable:
        return "insufficient_data", "peer_price_segment_mismatch"
    return PEER_P25_LOW_SALES_STATUS, "sales_below_selling_peer_reference"


def score_products(
    peer_features: pd.DataFrame,
    model_predictions: pd.DataFrame | None,
    config: PipelineConfig,
) -> pd.DataFrame:
    labels = status_labels(config)
    peer_p25 = config.low_sales_rule == "peer_p25"
    scored = peer_features.copy().reset_index(drop=True)
    if model_predictions is not None:
        predictions = model_predictions.reset_index(drop=True)
        if "product_id" not in predictions:
            raise ValueError("Model predictions must include product_id")
        if predictions["product_id"].duplicated().any():
            raise ValueError("Model predictions contain duplicated product_id values")
        scored["product_id"] = scored["product_id"].astype(str)
        predictions["product_id"] = predictions["product_id"].astype(str)
        scored = scored.merge(predictions, on="product_id", how="left", validate="one_to_one")
    else:
        scored["sale_probability"] = scored["baseline_sold_rate"]
        scored["reference_sales"] = scored["baseline_median_sales"]
        scored["prediction_lower"] = scored["baseline_median_sales"]
        scored["prediction_upper"] = scored["baseline_median_sales"]
        scored["model_version"] = "peer-baseline-v1"

    flags = scored.get("insufficient_data", pd.Series(True, index=scored.index))
    counts = pd.to_numeric(scored.get("peer_count", pd.Series(index=scored.index, dtype=float)), errors="coerce")
    similarities = pd.to_numeric(scored.get("mean_peer_similarity", pd.Series(index=scored.index, dtype=float)), errors="coerce")
    scored["peer_insufficient_data"] = flags.map(_boolean).ne(False)
    invalid_count = ~np.isfinite(counts) | counts.lt(config.minimum_peer_count)
    invalid_similarity = ~np.isfinite(similarities) | similarities.lt(config.minimum_mean_peer_similarity)
    reasons = scored.get("peer_quality_reason", pd.Series("", index=scored.index))
    scored["peer_quality_reason"] = reasons.fillna("").astype(str)
    scored.loc[invalid_count, "peer_quality_reason"] = "peer_count_below_minimum"
    scored.loc[~invalid_count & invalid_similarity, "peer_quality_reason"] = "peer_similarity_below_minimum"
    scored["peer_insufficient_data"] |= invalid_count | invalid_similarity
    validity = scored.get("valid_for_model", pd.Series(True, index=scored.index)).map(_boolean)
    scored.loc[validity.ne(True), "peer_quality_reason"] = "invalid_essential_data"
    scored["peer_insufficient_data"] |= validity.ne(True)
    types = scored.get("product_type", pd.Series("unknown", index=scored.index)).fillna("unknown")
    unresolved = types.isin({"unknown", "ambiguous", "unmatched"})
    out_of_scope = types.eq("out_of_scope")
    scored.loc[unresolved, "peer_quality_reason"] = "unresolved_product_type"
    scored.loc[out_of_scope, "peer_quality_reason"] = "out_of_scope_product"
    scored["peer_insufficient_data"] |= unresolved | out_of_scope
    for column in ["sale_probability", "conditional_sales", "reference_sales", "prediction_lower", "prediction_upper"]:
        if column not in scored:
            scored[column] = np.nan
        values = pd.to_numeric(scored[column], errors="coerce").astype(float)
        scored[column] = values.where(np.isfinite(values), np.nan)
    statuses = scored.apply(lambda row: _status(row, config), axis=1)
    scored["status"] = statuses.map(lambda value: value[0])
    scored["status_label_vi"] = scored["status"].map(labels)
    scored["status_reason"] = statuses.map(lambda value: value[1])
    scored["status_explanation_vi"] = scored["status_reason"].map(STATUS_REASONS_VI)
    probability_threshold = f"{config.high_sale_probability_threshold:.0%}"
    for reason in ["zero_sales_high_reference_probability", "zero_sales_low_reference_probability"]:
        mask = scored["status_reason"].eq(reason)
        scored.loc[mask, "status_explanation_vi"] = scored.loc[mask, "status_explanation_vi"].str.replace(
            "50%", probability_threshold, regex=False
        )
    scored["analysis_is_hypothesis"] = True
    scored["scoring_rules_version"] = PEER_P25_SCORING_RULES_VERSION if peer_p25 else SCORING_RULES_VERSION
    scored["analysis_limitations_vi"] = ANALYSIS_LIMITATION_VI
    unsupported = scored["peer_insufficient_data"] | scored["status_reason"].isin(
        {"missing_reference_prediction", "missing_observed_sales"}
    )
    scored.loc[unsupported, ["sale_probability", "conditional_sales", "reference_sales", "prediction_lower", "prediction_upper"]] = np.nan
    scored["insufficient_data"] = scored["status"].eq("insufficient_data")
    scored["observed_sales"] = scored["quantity_sold"]
    gap = scored["reference_sales"].fillna(0) - scored["observed_sales"].fillna(0)
    scored["opportunity_score"] = (
        gap.clip(lower=0) / (scored["reference_sales"].fillna(0) + 1)
    ) * scored["sale_probability"].fillna(0)
    scored.loc[scored["insufficient_data"], "opportunity_score"] = np.nan
    scored["evidence"] = scored.apply(
        lambda row: json.dumps(_evidence(row, peer_p25), ensure_ascii=False, allow_nan=False), axis=1
    )
    scored["recommendations"] = scored.apply(
        lambda row: json.dumps(_recommendations(row, config), ensure_ascii=False, allow_nan=False), axis=1
    )
    scored["scored_at"] = datetime.now(timezone.utc).isoformat()

    preferred = [
        "product_id", "product_name", "seller_id", "brand", "category_raw", "product_type",
        "price", "quantity_sold", "observed_sales", "peer_ids", "peer_count",
        "mean_peer_similarity", "baseline_median_sales", "baseline_sold_rate",
        "peer_median_quantity_sold", "peer_median_price", "peer_median_discount_rate",
        "peer_median_image_count", "peer_video_share", "peer_median_rating_average",
        "peer_median_review_count", "peer_median_description_length", "sale_probability",
        "conditional_sales", "reference_sales", "prediction_lower", "prediction_upper",
        "opportunity_score", "status", "status_label_vi", "status_reason", "status_explanation_vi",
        "analysis_is_hypothesis", "analysis_limitations_vi", "scoring_rules_version", "insufficient_data",
        "peer_insufficient_data",
        "evidence", "recommendations", "model_version", "scored_at",
    ]
    remaining = [column for column in scored.columns if column not in preferred]
    return scored[[column for column in preferred if column in scored.columns] + remaining]
