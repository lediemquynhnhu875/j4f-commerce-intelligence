"""Lai ghép rule + bộ phân loại, có cổng tin cậy."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
_OUT = os.environ.get("WS_OUT", "tmp/ws/out")
import numpy as np, pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.svm import LinearSVC
from sklearn.pipeline import make_pipeline, make_union
from sklearn.calibration import CalibratedClassifierCV

BASE = f"{_AISC}"
RUN = f"{BASE}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
SEED = 42
clean = pd.read_csv(f"{RUN}/clean_products.csv", low_memory=False,
                    usecols=["product_id","product_name","description","category_raw","product_type","taxonomy_source"])
clean["product_id"] = clean["product_id"].astype(str)
text = lambda d: (d["product_name"].fillna("") + " || " + d["category_raw"].fillna("")
                  + " || " + d["description"].fillna("").str.slice(0,400)).str.lower()

hold = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_review.csv", encoding="utf-8-sig")
hold["product_id"] = hold["product_id"].astype(str)
priv = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_predictions_private.csv")
priv["product_id"] = priv["product_id"].astype(str)
h = hold.merge(priv[["product_id","taxonomy_source","predicted_product_type"]], on="product_id", how="left") \
        .merge(clean[["product_id","product_name","description","category_raw"]], on="product_id", how="left", suffixes=("","_c"))
for c in ["product_name","description","category_raw"]:
    h[c] = h[c].fillna(h.get(f"{c}_c"))
h["y"] = h["human_product_type"].astype(str).str.strip().str.lower()
h["rule_pred"] = h["predicted_product_type"].astype(str).str.strip().str.lower()
h["X"] = text(h)

human = pd.read_csv(f"{_OUT}/human_labels.csv"); human["product_id"]=human["product_id"].astype(str)
human = human.merge(clean, on="product_id", how="inner"); human["y"]=human["label"].str.lower(); human["X"]=text(human)
rule = clean[clean["taxonomy_source"].isin(["name_rule","name_gender_rule","name_context_rule"])].copy()
rule = rule[~rule["product_id"].isin(set(h["product_id"]))]
rule["y"]=rule["product_type"].str.lower(); rule["X"]=text(rule)

train = pd.concat([rule[["X","y"]]] + [human[["X","y"]]]*20, ignore_index=True)
keep = train["y"].value_counts(); train = train[train["y"].isin(keep[keep>=3].index)]

feats = make_union(
    TfidfVectorizer(analyzer="char_wb", ngram_range=(2,5), min_df=2, max_features=200_000, sublinear_tf=True),
    TfidfVectorizer(analyzer="word", ngram_range=(1,2), min_df=2, max_features=100_000, sublinear_tf=True))
clf = make_pipeline(feats, CalibratedClassifierCV(LinearSVC(C=1.0, class_weight="balanced",
                     random_state=SEED), cv=3, method="sigmoid"))
clf.fit(train["X"], train["y"])
proba = clf.predict_proba(h["X"]); classes = clf.classes_
pred = classes[proba.argmax(1)]; conf = proba.max(1)

print(f"Bộ phân loại đơn thuần (word+char): {(pred==h['y']).mean()*100:.1f}%\n")

WEAK = {"source_fallback", "category_rule"}
hybrid = np.where(h["taxonomy_source"].isin(WEAK), pred, h["rule_pred"])
print(f"LAI GHÉP (thay rule yếu: {sorted(WEAK)})")
print(f"   holdout tổng: {(hybrid==h['y']).mean()*100:.1f}%   [mốc cũ 50,3%]")
for src, g in h.assign(p=hybrid).groupby("taxonomy_source"):
    print(f"      {src:22} {len(g):4} mẫu  {(g['p']==g['y']).mean()*100:5.1f}%")

print("\nCỔNG TIN CẬY trên phần dùng bộ phân loại (phần còn lại -> 'unresolved'):")
weak = h["taxonomy_source"].isin(WEAK).to_numpy()
for t in [0.0, 0.20, 0.30, 0.40, 0.50]:
    resolved = ~weak | (conf >= t)
    p = np.where(weak & (conf >= t), pred, np.where(weak, "unresolved", h["rule_pred"]))
    acc_res = (p[resolved] == h["y"].to_numpy()[resolved]).mean()
    print(f"   ngưỡng {t:.2f}: giữ lại {resolved.mean()*100:5.1f}% sản phẩm | "
          f"chính xác trên phần giữ {acc_res*100:5.1f}% | tổng {(p==h['y']).mean()*100:5.1f}%")
