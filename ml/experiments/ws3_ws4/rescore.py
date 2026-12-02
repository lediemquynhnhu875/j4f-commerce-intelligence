"""Chấm lại snapshot với khoảng một phía Mondrian; so sánh với bản hiện tại."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
_OUT = os.environ.get("WS_OUT", "tmp/ws/out")
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
from sklearn.model_selection import GroupShuffleSplit

sys.path.insert(0, "/Users/nhule/j4f-commerce-intelligence")
from ml.src.scoring.intervals import (MondrianLowerBound, coverage_by_stratum, empirical_coverage)

RUN = Path(f"{_AISC}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run")
peers = pd.read_csv(RUN / "peer_features.csv", low_memory=False)
pred = pd.read_csv(RUN / "model_predictions.csv", low_memory=False)
df = peers.merge(pred, on="product_id", how="left")
df = df[df["reference_sales"].notna() & df["sale_probability"].notna()].reset_index(drop=True)

sold = pd.to_numeric(df["quantity_sold"], errors="coerce").fillna(0).to_numpy(float)
ref = df["reference_sales"].to_numpy(float)
prob = df["sale_probability"].to_numpy(float)
rev = pd.to_numeric(df["review_count"], errors="coerce").fillna(0).to_numpy(float)
rate = pd.to_numeric(df["rating_average"], errors="coerce").to_numpy(float)
sellers = df["seller_id"].fillna("unknown").astype(str)

cal, ev = next(GroupShuffleSplit(1, test_size=0.5, random_state=42).split(df, groups=sellers))
bound = MondrianLowerBound().fit(sold[cal], ref[cal], prob[cal])

lower_ev = bound.lower_bound(ref[ev], prob[ev])
print(f"Độ phủ trên tập đánh giá: {empirical_coverage(sold[ev], lower_ev)*100:.2f}%  (mục tiêu 90%)")
print(f"Nhóm dùng bán kính toàn cục: {bound.fallback_strata_}/{bound.strata}")
devs = [abs(s["coverage"] - 0.90) for s in coverage_by_stratum(sold[ev], lower_ev, prob[ev], bound)]
print(f"Sai lệch tuyệt đối trung bình khỏi 90%: {np.mean(devs)*100:.2f} điểm %\n")

lower = bound.lower_bound(ref, prob)
old_lower = np.maximum(0.0, np.expm1(np.log1p(ref) - 2.1137411532347463))

def statuses(lo):
    out = np.full(len(df), "", dtype=object)
    zero = sold <= 0
    out[zero & (prob >= 0.50)] = "untapped_potential"
    out[zero & (prob < 0.50)] = "difficult_to_sell"
    pos = ~zero
    out[pos & (sold >= lo)] = "performing_well"
    below = pos & (sold < lo)
    out[below & (rev < 10)] = "insufficient_data"
    out[below & (rev >= 10) & (rate >= 4.0)] = "positive_feedback_low_sales"
    out[below & (rev >= 10) & (rate < 4.0)] = "low_rating_low_sales"
    return out

old_s, new_s = statuses(old_lower), statuses(lower)
print(f"{'trạng thái':<32}{'cũ':>8}{'mới':>8}{'đổi':>8}")
for s in ["performing_well", "untapped_potential", "difficult_to_sell",
          "insufficient_data", "positive_feedback_low_sales", "low_rating_low_sales"]:
    a, b = int((old_s == s).sum()), int((new_s == s).sum())
    print(f"{s:<32}{a:>8}{b:>8}{b-a:>+8}")
print(f"\nCận dưới dùng được (>0): {np.mean(old_lower>0)*100:.1f}% -> {np.mean(lower>0)*100:.1f}%")
print(f"Bán kính log1p: 2,114 (cố định) -> {bound.radius_.min():.3f}–{bound.radius_.max():.3f} theo nhóm")
print(f"Sản phẩm đổi trạng thái: {(old_s != new_s).sum()}")

Path(f"{_OUT}").mkdir(parents=True, exist_ok=True)
json.dump({"manifest": bound.manifest(),
           "evaluation_coverage": empirical_coverage(sold[ev], lower_ev),
           "mean_abs_deviation_from_target_pp": float(np.mean(devs) * 100),
           "coverage_by_stratum": coverage_by_stratum(sold[ev], lower_ev, prob[ev], bound),
           "status_counts_before": {s: int((old_s == s).sum()) for s in set(old_s)},
           "status_counts_after": {s: int((new_s == s).sum()) for s in set(new_s)},
           "usable_lower_bound_share_before": float(np.mean(old_lower > 0)),
           "usable_lower_bound_share_after": float(np.mean(lower > 0))},
          open(f"{_OUT}/interval_rescore.json", "w"), indent=2, ensure_ascii=False)
print("\n-> tmp/ws/out/interval_rescore.json")
