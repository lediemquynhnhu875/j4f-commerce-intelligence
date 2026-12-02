"""Thử conformal theo nhóm (Mondrian) thay cho bán kính toàn cục."""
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
df = df[df["reference_sales"].notna()].reset_index(drop=True)
df["quantity_sold"] = pd.to_numeric(df["quantity_sold"], errors="coerce").fillna(0)

sold = df["quantity_sold"].to_numpy(float)
ref = df["reference_sales"].to_numpy(float)
resid = np.abs(np.log1p(sold) - np.log1p(ref))
groups = df["seller_id"].fillna("unknown").astype(str)
alpha = 1 - COVERAGE

cal_idx, ev_idx = next(GroupShuffleSplit(n_splits=1, test_size=0.5, random_state=SEED).split(df, groups=groups))
print(f"hiệu chuẩn {len(cal_idx)} dòng | đánh giá {len(ev_idx)} dòng\n")

def finite_quantile(values, alpha):
    """Phân vị conformal có hiệu chỉnh mẫu hữu hạn."""
    n = len(values)
    if n == 0: return None
    k = int(np.ceil((n + 1) * (1 - alpha)))
    if k > n: return float(np.max(values))
    return float(np.sort(values)[k - 1])

def report(name, radius_ev):
    lo = np.maximum(0.0, np.expm1(np.log1p(ref[ev_idx]) - radius_ev))
    hi = np.maximum(0.0, np.expm1(np.log1p(ref[ev_idx]) + radius_ev))
    s = sold[ev_idx]
    cov = np.mean((s >= lo) & (s <= hi))
    width = hi - lo
    usable = np.mean(lo > 0)
    pos = s > 0
    below = pos & (s < lo)
    rev = pd.to_numeric(df["review_count"], errors="coerce").fillna(0).to_numpy()[ev_idx]
    rate = pd.to_numeric(df["rating_average"], errors="coerce").to_numpy()[ev_idx]
    fb = below & (rev >= 10)
    print(f"{name}")
    print(f"   độ phủ {cov*100:.2f}%  | bán kính trung vị {np.median(radius_ev):.3f}")
    print(f"   độ rộng trung vị {np.median(width):.1f} đơn vị | cận dưới > 0: {usable*100:.1f}%")
    print(f"   dưới cận dưới: {below.sum()} sp | có >=10 đánh giá: {fb.sum()}"
          f"  (rating>=4: {(fb & (rate>=4)).sum()}, <4: {(fb & (rate<4)).sum()})\n")

# 1) hiện tại: toàn cục
r_global = finite_quantile(resid[cal_idx], alpha)
report("TOÀN CỤC (hiện tại)", np.full(len(ev_idx), r_global))

# 2) Mondrian theo product_type
def mondrian(keys, min_rows, label):
    k = keys.to_numpy()
    radius = np.full(len(df), r_global)
    small = 0
    for g in pd.unique(k[cal_idx]):
        m = cal_idx[k[cal_idx] == g]
        if len(m) < min_rows:
            small += 1; continue
        q = finite_quantile(resid[m], alpha)
        if q is not None: radius[k == g] = q
    report(f"{label} (nhóm <{min_rows} dòng dùng bán kính toàn cục: {small} nhóm)", radius[ev_idx])
    return radius

mondrian(df["product_type"].fillna("unknown").astype(str), 100, "MONDRIAN theo product_type")

# 3) Mondrian theo product_type x nhóm giá (tứ phân vị trong từng loại)
price = pd.to_numeric(df["price"], errors="coerce")
band = price.groupby(df["product_type"]).transform(
    lambda s: pd.qcut(s, 4, labels=False, duplicates="drop")).fillna(-1).astype(int)
mondrian(df["product_type"].astype(str) + "|" + band.astype(str), 100, "MONDRIAN theo product_type x nhóm giá")
