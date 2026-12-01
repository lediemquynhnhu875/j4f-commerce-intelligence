"""So sánh 3 nguồn giám sát cho bộ phân loại thay rule yếu."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
_OUT = os.environ.get("WS_OUT", "tmp/ws/out")
import numpy as np, pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.svm import LinearSVC
from sklearn.pipeline import make_pipeline
from sklearn.model_selection import cross_val_score, StratifiedKFold

BASE = f"{_AISC}"
RUN = f"{BASE}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
SEED = 42

clean = pd.read_csv(f"{RUN}/clean_products.csv", low_memory=False,
                    usecols=["product_id","product_name","description","category_raw",
                             "product_type","taxonomy_source"])
clean["product_id"] = clean["product_id"].astype(str)
def text(df):
    return (df["product_name"].fillna("") + " || " + df["category_raw"].fillna("")
            + " || " + df["description"].fillna("").str.slice(0, 400)).str.lower()

hold = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_review.csv", encoding="utf-8-sig")
hold["product_id"] = hold["product_id"].astype(str)
priv = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_predictions_private.csv")
priv["product_id"] = priv["product_id"].astype(str)
h = hold.merge(priv[["product_id","taxonomy_source"]], on="product_id", how="left") \
        .merge(clean[["product_id","product_name","description","category_raw"]], on="product_id",
               how="left", suffixes=("","_c"))
for c in ["product_name","description","category_raw"]:
    h[c] = h[c].fillna(h.get(f"{c}_c"))
h["y"] = h["human_product_type"].astype(str).str.strip().str.lower()
h["X"] = text(h)
print(f"holdout {len(h)} dòng | thiếu text: {h['X'].str.strip().eq('|| ||').sum()}")

human = pd.read_csv(f"{_OUT}/human_labels.csv")
human["product_id"] = human["product_id"].astype(str)
human = human.merge(clean, on="product_id", how="inner")
human["y"] = human["label"].astype(str).str.lower()
human["X"] = text(human)
print(f"nhãn người khớp được text: {len(human)}")

rule = clean[clean["taxonomy_source"].isin(["name_rule","name_gender_rule","name_context_rule"])].copy()
rule = rule[~rule["product_id"].isin(set(h["product_id"]))]
rule["y"] = rule["product_type"].astype(str).str.lower()
rule["X"] = text(rule)
print(f"nhãn từ rule mạnh (giám sát yếu): {len(rule)}")

def model():
    return make_pipeline(
        TfidfVectorizer(analyzer="char_wb", ngram_range=(2,5), min_df=2,
                        max_features=200_000, sublinear_tf=True),
        LinearSVC(C=1.0, class_weight="balanced", random_state=SEED))

def evaluate(name, Xtr, ytr, cv=False):
    keep = ytr.value_counts()
    Xtr, ytr = Xtr[ytr.isin(keep[keep >= 2].index)], ytr[ytr.isin(keep[keep >= 2].index)]
    m = model().fit(Xtr, ytr)
    pred = m.predict(h["X"])
    acc = (pred == h["y"]).mean()
    print(f"\n{name}  (train {len(ytr)} mẫu, {ytr.nunique()} nhãn)")
    print(f"   holdout tổng: {acc*100:.1f}%")
    for src, g in h.assign(p=pred).groupby("taxonomy_source"):
        print(f"      {src:22} {len(g):4} mẫu  {(g['p']==g['y']).mean()*100:5.1f}%")
    if cv:
        n = min(5, int(ytr.value_counts().min()))
        if n >= 2:
            s = cross_val_score(model(), Xtr, ytr, cv=StratifiedKFold(n, shuffle=True, random_state=SEED))
            print(f"   CV trên tập huấn luyện: {s.mean()*100:.1f}% (±{s.std()*100:.1f})")
    return pred

print("\n" + "="*62)
evaluate("A. Chỉ 600 nhãn người", human["X"], human["y"], cv=True)
evaluate("B. Giám sát yếu từ rule mạnh (~36k)", rule["X"], rule["y"])
both = pd.concat([rule[["X","y"]]] + [human[["X","y"]]] * 20, ignore_index=True)
evaluate("C. Rule mạnh + nhãn người (trọng số x20)", both["X"], both["y"])
