"""WS3.1: gộp nhãn hiếm theo họ sản phẩm, đo lại tác động."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
_OUT = os.environ.get("WS_OUT", "tmp/ws/out")
import numpy as np, pandas as pd, re, json
from collections import Counter
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.svm import LinearSVC
from sklearn.pipeline import make_pipeline, make_union
from sklearn.calibration import CalibratedClassifierCV

BASE = f"{_AISC}"
RUN = f"{BASE}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
SEED, MIN_SIZE = 42, 50
clean = pd.read_csv(f"{RUN}/clean_products.csv", low_memory=False,
                    usecols=["product_id","product_name","description","category_raw","product_type","taxonomy_source"])
clean["product_id"]=clean["product_id"].astype(str)
sizes = Counter(clean["product_type"].astype(str).str.lower())
print(f"nhãn hiện tại: {len(sizes)} | nhãn < {MIN_SIZE} sản phẩm: {sum(1 for v in sizes.values() if v<MIN_SIZE)}")

def family(label):
    """Họ sản phẩm = từ khoá cấu trúc đầu tiên; bỏ hậu tố giới tính/biến thể."""
    l = re.sub(r"\s+(nam|nữ|unisex|khác)$", "", label).strip()
    for fam in ["giày lười","giày thể thao","giày cao gót","giày tây","giày búp bê","giày",
                "dép","sandal","boots","balo","vali","túi xách","túi đeo","túi laptop","túi",
                "ví","kính","mũ","phụ kiện","tất vớ","khăn","găng tay","khẩu trang","đồng hồ"]:
        if l.startswith(fam): return fam
    return l

merge_map = {}
for lab, n in sizes.items():
    merge_map[lab] = family(lab) if n < MIN_SIZE else lab
merged_sizes = Counter()
for lab, n in sizes.items(): merged_sizes[merge_map[lab]] += n
# họ sau khi gộp vẫn quá nhỏ -> dồn tiếp vào 'khác'
for fam, n in list(merged_sizes.items()):
    if n < MIN_SIZE:
        for lab, tgt in merge_map.items():
            if tgt == fam: merge_map[lab] = "phụ kiện thời trang khác"
merged = Counter(merge_map[l] for l in clean["product_type"].astype(str).str.lower())
print(f"sau khi gộp: {len(merged)} nhãn | nhỏ nhất {min(merged.values())} sản phẩm")
changed = {k:v for k,v in merge_map.items() if k!=v}
print(f"nhãn bị gộp: {len(changed)}")
for k,v in sorted(changed.items())[:12]: print(f"   {k:28} -> {v}  ({sizes[k]} sp)")

text = lambda d: (d["product_name"].fillna("")+" || "+d["category_raw"].fillna("")
                  +" || "+d["description"].fillna("").str.slice(0,400)).str.lower()
hold = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_review.csv", encoding="utf-8-sig")
hold["product_id"]=hold["product_id"].astype(str)
priv = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_predictions_private.csv")
priv["product_id"]=priv["product_id"].astype(str)
h = hold.merge(priv[["product_id","taxonomy_source","predicted_product_type"]], on="product_id", how="left") \
        .merge(clean[["product_id","product_name","description","category_raw"]], on="product_id", how="left", suffixes=("","_c"))
for c in ["product_name","description","category_raw"]: h[c]=h[c].fillna(h.get(f"{c}_c"))
h["X"]=text(h)
M = lambda s: s.astype(str).str.strip().str.lower().map(lambda x: merge_map.get(x, family(x)))
h["y"], h["rule_pred"] = M(h["human_product_type"]), M(h["predicted_product_type"])

human = pd.read_csv(f"{_OUT}/human_labels.csv"); human["product_id"]=human["product_id"].astype(str)
human = human.merge(clean, on="product_id", how="inner"); human["y"]=M(human["label"]); human["X"]=text(human)
rule = clean[clean["taxonomy_source"].isin(["name_rule","name_gender_rule","name_context_rule"])].copy()
rule = rule[~rule["product_id"].isin(set(h["product_id"]))]
rule["y"]=M(rule["product_type"]); rule["X"]=text(rule)

train = pd.concat([rule[["X","y"]]]+[human[["X","y"]]]*20, ignore_index=True)
k = train["y"].value_counts(); train = train[train["y"].isin(k[k>=3].index)]
clf = make_pipeline(make_union(
        TfidfVectorizer(analyzer="char_wb", ngram_range=(2,5), min_df=2, max_features=200_000, sublinear_tf=True),
        TfidfVectorizer(analyzer="word", ngram_range=(1,2), min_df=2, max_features=100_000, sublinear_tf=True)),
    CalibratedClassifierCV(LinearSVC(C=1.0, class_weight="balanced", random_state=SEED), cv=3, method="sigmoid"))
clf.fit(train["X"], train["y"])
proba = clf.predict_proba(h["X"]); pred = clf.classes_[proba.argmax(1)]; conf = proba.max(1)
WEAK = {"source_fallback","category_rule"}
weak = h["taxonomy_source"].isin(WEAK).to_numpy()
hybrid = np.where(weak, pred, h["rule_pred"])
print(f"\nSAU KHI GỘP NHÃN ({len(merged)} nhãn)")
print(f"   rule gốc trên nhãn đã gộp: {(h['rule_pred']==h['y']).mean()*100:.1f}%")
print(f"   lai ghép:                  {(hybrid==h['y']).mean()*100:.1f}%")
for src, g in h.assign(p=hybrid).groupby("taxonomy_source"):
    print(f"      {src:22} {len(g):4} mẫu  {(g['p']==g['y']).mean()*100:5.1f}%")
print("\n   cổng tin cậy:")
for t in [0.30, 0.40, 0.50, 0.60]:
    res = ~weak | (conf>=t)
    p = np.where(weak&(conf>=t), pred, np.where(weak, "unresolved", h["rule_pred"]))
    print(f"      ngưỡng {t:.2f}: giữ {res.mean()*100:5.1f}% | chính xác trên phần giữ {(p[res]==h['y'].to_numpy()[res]).mean()*100:5.1f}%")
json.dump({"merge_map": merge_map, "labels_before": len(sizes), "labels_after": len(merged)},
          open(f"{_OUT}/merge_map.json","w"), ensure_ascii=False, indent=1)
