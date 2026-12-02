"""Chẩn đoán khoảng tham chiếu hiện tại: vì sao 2 trạng thái rỗng."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
import numpy as np, pandas as pd

RUN = f"{_AISC}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
peers = pd.read_csv(f"{RUN}/peer_features.csv", low_memory=False)
pred = pd.read_csv(f"{RUN}/model_predictions.csv", low_memory=False)
df = peers.merge(pred, on="product_id", how="left")
df["quantity_sold"] = pd.to_numeric(df["quantity_sold"], errors="coerce").fillna(0)

ok = df["reference_sales"].notna() & df["prediction_lower"].notna()
d = df[ok].copy()
print(f"sản phẩm có dự đoán: {len(d)} / {len(df)}")

sold = d["quantity_sold"].to_numpy(float)
lo, hi, ref = (d[c].to_numpy(float) for c in ["prediction_lower", "prediction_upper", "reference_sales"])

# bán kính conformal trong thang log1p (đối xứng)
radius = np.log1p(hi) - np.log1p(ref)
print(f"bán kính log1p: trung vị {np.median(radius):.4f}  (đồng nhất: {np.allclose(radius, radius[0], atol=1e-6)})")
print(f"độ rộng khoảng (thang thật): trung vị {np.median(hi-lo):.1f} đơn vị, p90 {np.percentile(hi-lo,90):.0f}")
print(f"cận dưới = 0 ở {np.mean(lo <= 0)*100:.1f}% sản phẩm  -> không bao giờ cảnh báo được")

pos = sold > 0
print(f"\nSản phẩm có bán (>0): {pos.sum()}")
print(f"  trong đó dưới cận dưới: {(sold[pos] < lo[pos]).sum()}  = {np.mean(sold[pos] < lo[pos])*100:.2f}%")
rev = pd.to_numeric(d["review_count"], errors="coerce").fillna(0).to_numpy()
rate = pd.to_numeric(d["rating_average"], errors="coerce").to_numpy()
below = pos & (sold < lo)
print(f"  dưới cận dưới VÀ >=10 đánh giá: {(below & (rev>=10)).sum()}   <- nguồn của 2 trạng thái rỗng")
print(f"     trong đó rating >=4,0: {(below & (rev>=10) & (rate>=4)).sum()} (positive_feedback_low_sales)")
print(f"     trong đó rating <4,0 : {(below & (rev>=10) & (rate<4)).sum()} (low_rating_low_sales)")
print(f"  dưới cận dưới nhưng <10 đánh giá: {(below & (rev<10)).sum()} -> rơi vào insufficient_data")
