"""Dựng lại mốc 63% trên holdout và kiểm kê dữ liệu nhãn có sẵn."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
import pandas as pd, numpy as np
from collections import Counter

R = f"{_AISC}/data/processed/review_queues"
L = f"{_AISC}/j4f-commerce-intelligence 23.25.32/data/local_reviews/taxonomy_round_3"

hold = pd.read_csv(f"{R}/taxonomy_holdout_review.csv", encoding="utf-8-sig")
priv = pd.read_csv(f"{R}/taxonomy_holdout_predictions_private.csv", encoding="utf-8-sig")
h = hold.merge(priv, on="product_id", how="inner")
print(f"HOLDOUT: {len(h)} dòng")
h["human"] = h["human_product_type"].astype(str).str.strip().str.lower()
h["pred"] = h["predicted_product_type"].astype(str).str.strip().str.lower()
h["correct"] = h["human"] == h["pred"]
print(f"  độ chính xác tổng: {h['correct'].mean()*100:.1f}%")
print("  theo nguồn gán nhãn:")
for src, g in h.groupby("taxonomy_source"):
    print(f"     {src:22} {len(g):4} mẫu  {g['correct'].mean()*100:5.1f}%")
print(f"  số nhãn người gán khác nhau: {h['human'].nunique()}")
print(f"  số nhãn mô hình dự đoán: {h['pred'].nunique()}")
unseen = set(h['human']) - set(h['pred'])
print(f"  nhãn người dùng mà mô hình không hề dự đoán: {len(unseen)} -> {sorted(unseen)[:8]}")

dev = pd.read_csv(f"{L}/taxonomy_pending_review_labelled.csv", encoding="utf-8-sig")
print(f"\nTẬP PHÁT TRIỂN: {len(dev)} dòng")
for c in ["human_product_type", "second_product_type", "final_product_type", "ai_product_type"]:
    if c in dev.columns:
        n = dev[c].astype(str).str.strip().replace({"nan": "", "": None}).notna().sum()
        print(f"  {c:24} có nhãn: {n}")
lab = dev["final_product_type"].astype(str).str.strip().str.lower()
lab = lab[~lab.isin(["", "nan"])]
print(f"  nhãn dùng được (final_product_type): {len(lab)} | nhãn khác nhau: {lab.nunique()}")
print(f"  10 nhãn phổ biến nhất: {Counter(lab).most_common(10)}")
