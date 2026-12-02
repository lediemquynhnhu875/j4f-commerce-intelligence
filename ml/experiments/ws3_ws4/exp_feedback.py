"""Chọn kiểu khoảng (độ phủ có điều kiện) + ngưỡng phản hồi tương đối."""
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
# peer_features.csv đã chứa sẵn các cột peer_*; không merge lại để tránh hậu tố _x/_y
df = peers.merge(pred, on="product_id", how="left")
df = df[df["reference_sales"].notna() & df["sale_probability"].notna()].reset_index(drop=True)

sold = pd.to_numeric(df["quantity_sold"], errors="coerce").fillna(0).to_numpy(float)
ref = df["reference_sales"].to_numpy(float)
prob = df["sale_probability"].to_numpy(float)
rev = pd.to_numeric(df["review_count"], errors="coerce").fillna(0).to_numpy(float)
rate = pd.to_numeric(df["rating_average"], errors="coerce").to_numpy(float)
pmr = pd.to_numeric(df["peer_median_review_count"], errors="coerce").fillna(0).to_numpy(float)
alpha = 1 - COVERAGE
cal, ev = next(GroupShuffleSplit(1, test_size=0.5, random_state=SEED).split(
    df, groups=df["seller_id"].fillna("unknown").astype(str)))
short = np.log1p(ref) - np.log1p(sold)

def fq(v, a):
    n = len(v)
    if n == 0: return None
    k = int(np.ceil((n + 1) * (1 - a)))
    return float(np.max(v)) if k > n else float(np.sort(v)[k - 1])

r_glob = fq(short[cal], alpha)
edges = np.quantile(prob[cal], np.linspace(0, 1, 11))
bins = np.clip(np.digitize(prob, edges[1:-1]), 0, 9)
r_mond = np.full(len(df), r_glob)
for b in range(10):
    m = cal[bins[cal] == b]
    if len(m) >= 100:
        q = fq(short[m], alpha)
        if q is not None: r_mond[bins == b] = q

print("ĐỘ PHỦ CÓ ĐIỀU KIỆN theo nhóm xác suất bán (mục tiêu 90% ở MỌI nhóm):")
print(f"{'nhóm':>5} {'n':>6} {'toàn cục':>10} {'mondrian':>10}")
for b in range(10):
    m = ev[bins[ev] == b]
    cg = np.mean(sold[m] >= np.maximum(0, np.expm1(np.log1p(ref[m]) - r_glob)))
    cm = np.mean(sold[m] >= np.maximum(0, np.expm1(np.log1p(ref[m]) - r_mond[m])))
    print(f"{b:>5} {len(m):>6} {cg*100:>9.1f}% {cm*100:>9.1f}%")
dev_g = np.mean([abs(np.mean(sold[ev[bins[ev]==b]] >= np.maximum(0, np.expm1(np.log1p(ref[ev[bins[ev]==b]]) - r_glob))) - .9) for b in range(10)])
dev_m = np.mean([abs(np.mean(sold[ev[bins[ev]==b]] >= np.maximum(0, np.expm1(np.log1p(ref[ev[bins[ev]==b]]) - r_mond[ev[bins[ev]==b]]))) - .9) for b in range(10)])
print(f"\nSai lệch tuyệt đối trung bình khỏi 90%: toàn cục {dev_g*100:.2f}đ%  |  mondrian {dev_m*100:.2f}đ%")

print("\n\nNGƯỠNG PHẢN HỒI — số sản phẩm vào 2 trạng thái (toàn bộ dữ liệu, khoảng mondrian):")
lo_all = np.maximum(0, np.expm1(np.log1p(ref) - r_mond))
below = (sold > 0) & (sold < lo_all)
print(f"   sản phẩm bán dưới cận dưới: {below.sum()}")
for lab, mask in [
    ("A. rev >= 10 (hiện tại)", rev >= 10),
    ("B. rev >= 5", rev >= 5),
    ("C. rev >= 3", rev >= 3),
    ("D. rev >= max(3, trung vị peer)", rev >= np.maximum(3, pmr)),
    ("E. rev >= 1", rev >= 1),
]:
    f = below & mask
    print(f"   {lab:34} {f.sum():4} sp  -> tốt {(f&(rate>=4)).sum():3} / kém {(f&(rate<4)).sum():3}")
