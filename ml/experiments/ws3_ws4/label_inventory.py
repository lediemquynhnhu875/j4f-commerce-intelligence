"""Gom mọi nhãn do người gán, khử trùng lặp theo product_id."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
_OUT = os.environ.get("WS_OUT", "tmp/ws/out")
import pandas as pd, glob, os
from collections import Counter

BASE = f"{_AISC}"
CAND = ["human_product_type", "final_product_type", "second_product_type",
        "corrected_product_type", "expected_product_type"]
HOLD = set(pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_review.csv",
                       encoding="utf-8-sig")["product_id"].astype(str))

labels = {}
for path in glob.glob(f"{BASE}/**/*.csv", recursive=True):
    if "holdout" in path.lower():
        continue
    try:
        head = pd.read_csv(path, nrows=0, encoding="utf-8-sig")
    except Exception:
        continue
    cols = [c for c in CAND if c in head.columns]
    if not cols or "product_id" not in head.columns:
        continue
    try:
        df = pd.read_csv(path, encoding="utf-8-sig", low_memory=False,
                         usecols=["product_id"] + cols)
    except Exception:
        continue
    added = 0
    for col in cols:
        v = df[["product_id", col]].dropna()
        v = v[v[col].astype(str).str.strip().str.lower().ne("")]
        for pid, lab in zip(v["product_id"].astype(str), v[col].astype(str).str.strip().str.lower()):
            if lab in {"nan", ""} or pid in HOLD:
                continue
            labels.setdefault(pid, lab)
            added += 1
    if added:
        print(f"{added:6} nhãn  <- {os.path.relpath(path, BASE)[:88]}")

print(f"\nTỔNG sản phẩm có nhãn người (ngoài holdout): {len(labels)}")
c = Counter(labels.values())
print(f"số nhãn khác nhau: {len(c)}")
print(f"nhãn có >=10 mẫu: {sum(1 for v in c.values() if v>=10)} | >=5: {sum(1 for v in c.values() if v>=5)} | ==1: {sum(1 for v in c.values() if v==1)}")
print(f"15 nhãn nhiều mẫu nhất: {c.most_common(15)}")
pd.DataFrame({"product_id": list(labels), "label": list(labels.values())}).to_csv(
    f"{_OUT}/human_labels.csv", index=False)
print("-> tmp/ws/out/human_labels.csv")
