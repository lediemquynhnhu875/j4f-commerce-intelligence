"""Vì sao 'bán dưới tham chiếu' và '>=10 đánh giá' gần như loại trừ nhau."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
import numpy as np, pandas as pd
RUN = f"{_AISC}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
df = pd.read_csv(f"{RUN}/peer_features.csv", low_memory=False)
sold = pd.to_numeric(df["quantity_sold"], errors="coerce").fillna(0).to_numpy(float)
rev = pd.to_numeric(df["review_count"], errors="coerce").fillna(0).to_numpy(float)

print(f"Tổng sản phẩm: {len(df)}")
print(f"có >=10 đánh giá: {(rev>=10).sum()} = {np.mean(rev>=10)*100:.2f}%")
print(f"có >=1 đánh giá : {(rev>=1).sum()} = {np.mean(rev>=1)*100:.2f}%")
print(f"tương quan Spearman(đánh giá, số bán) = {pd.Series(rev).corr(pd.Series(sold), method='spearman'):.3f}\n")

print("Số bán trung vị theo mức đánh giá:")
for lo, hi, lab in [(0,0,'0 đánh giá'),(1,4,'1-4'),(5,9,'5-9'),(10,49,'10-49'),(50,10**9,'>=50')]:
    m = (rev>=lo)&(rev<=hi)
    if m.sum(): print(f"   {lab:12} {m.sum():6} sp | số bán trung vị {np.median(sold[m]):8.1f} | trung bình {sold[m].mean():9.1f}")

print("\nTrong nhóm >=10 đánh giá:")
m = rev>=10
print(f"   số bán nhỏ nhất {sold[m].min():.0f} | phân vị 10% {np.percentile(sold[m],10):.0f} | trung vị {np.median(sold[m]):.0f}")
print(f"   bán bằng 0: {(sold[m]==0).sum()} sp")
print("\n=> Sản phẩm đủ 10 đánh giá hầu như đã bán rất nhiều, nên rất khó rơi xuống dưới cận dưới.")
