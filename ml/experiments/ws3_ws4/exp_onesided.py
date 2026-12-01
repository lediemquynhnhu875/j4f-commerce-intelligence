"""Khoảng một phía + Mondrian theo xác suất bán dự đoán (biến đặc trưng, hợp lệ)."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
import numpy as np, pandas as pd
from sklearn.model_selection import GroupShuffleSplit

RUN = f"{_AISC}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
COVERAGE, SEED = 0.90, 42
peers = pd.read_csv(f"{RUN}/peer_features.csv", low_memory=False)
pred = pd.read_csv(f"{RUN}/model_predictions.csv", low_memory=False)
df = peers.merge(pred, on="product_id", how="left")
df = df[df["reference_sales"].notna() & df["sale_probability"].notna()].reset_index(drop=True)
df["quantity_sold"] = pd.to_numeric(df["quantity_sold"], errors="coerce").fillna(0)

sold = df["quantity_sold"].to_numpy(float)
ref = df["reference_sales"].to_numpy(float)
prob = df["sale_probability"].to_numpy(float)
rev = pd.to_numeric(df["review_count"], errors="coerce").fillna(0).to_numpy()
rate = pd.to_numeric(df["rating_average"], errors="coerce").to_numpy()
groups = df["seller_id"].fillna("unknown").astype(str)
alpha = 1 - COVERAGE
cal, ev = next(GroupShuffleSplit(1, test_size=0.5, random_state=SEED).split(df, groups=groups))

# phần dư CÓ DẤU theo hướng "quan sát thấp hơn tham chiếu"
shortfall = np.log1p(ref) - np.log1p(sold)

def fq(v, a):
    n = len(v)
    if n == 0: return None
    k = int(np.ceil((n + 1) * (1 - a)))
    return float(np.max(v)) if k > n else float(np.sort(v)[k - 1])

def report(name, r_ev):
    lo = np.maximum(0.0, np.expm1(np.log1p(ref[ev]) - r_ev))
    s = sold[ev]
    cov = np.mean(s >= lo)                      # độ phủ MỘT PHÍA
    pos = s > 0; below = pos & (s < lo)
    fb = below & (rev[ev] >= 10)
    print(f"{name}")
    print(f"   P(quan sát >= cận dưới) = {cov*100:.2f}%  (mục tiêu {COVERAGE*100:.0f}%)")
    print(f"   bán kính trung vị {np.median(r_ev):.3f} | cận dưới > 0: {np.mean(lo>0)*100:.1f}%")
    print(f"   dưới cận dưới: {below.sum()} sp | >=10 đánh giá: {fb.sum()}"
          f" (rating>=4: {(fb&(rate[ev]>=4)).sum()}, <4: {(fb&(rate[ev]<4)).sum()})\n")

r1 = fq(shortfall[cal], alpha)
report("MỘT PHÍA toàn cục", np.full(len(ev), r1))

# Mondrian theo thập phân vị xác suất bán (đặc trưng, không phải kết quả)
edges = np.quantile(prob[cal], np.linspace(0, 1, 11))
bins = np.clip(np.digitize(prob, edges[1:-1]), 0, 9)
radius = np.full(len(df), r1)
for b in range(10):
    m = cal[bins[cal] == b]
    if len(m) >= 100:
        q = fq(shortfall[m], alpha)
        if q is not None: radius[bins == b] = q
report("MỘT PHÍA + Mondrian theo xác suất bán (10 nhóm)", radius[ev])
print("   bán kính theo nhóm xác suất:")
for b in range(10):
    m = bins == b
    print(f"      nhóm {b} (prob {prob[m].min():.2f}-{prob[m].max():.2f}): bán kính {radius[m][0]:.3f}, {m.sum()} sp")
