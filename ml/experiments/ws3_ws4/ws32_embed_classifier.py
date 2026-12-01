"""WS3.2 phương án A — embedding + logistic regression, so với TF-IDF + LinearSVC."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
_OUT = os.environ.get("WS_OUT", "tmp/ws/out")
import time
import numpy as np, pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import cross_val_score, StratifiedKFold
from sentence_transformers import SentenceTransformer

BASE = f"{_AISC}"
RUN = f"{BASE}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
MODEL = "intfloat/multilingual-e5-small"
SEED, HUMAN_WEIGHT = 42, 20.0

clean = pd.read_csv(f"{RUN}/clean_products.csv", low_memory=False,
                    usecols=["product_id", "product_name", "description", "category_raw",
                             "product_type", "taxonomy_source"])
clean["product_id"] = clean["product_id"].astype(str)
text = lambda d: (d["product_name"].fillna("") + " || " + d["category_raw"].fillna("")
                  + " || " + d["description"].fillna("").str.slice(0, 400)).str.lower()

hold = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_review.csv", encoding="utf-8-sig")
hold["product_id"] = hold["product_id"].astype(str)
priv = pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_predictions_private.csv")
priv["product_id"] = priv["product_id"].astype(str)
h = (hold.merge(priv[["product_id", "taxonomy_source", "predicted_product_type"]], on="product_id", how="left")
         .merge(clean[["product_id", "product_name", "description", "category_raw"]],
                on="product_id", how="left", suffixes=("", "_c")))
for c in ["product_name", "description", "category_raw"]:
    h[c] = h[c].fillna(h.get(f"{c}_c"))
h["y"] = h["human_product_type"].astype(str).str.strip().str.lower()
h["rule_pred"] = h["predicted_product_type"].astype(str).str.strip().str.lower()
h["X"] = text(h)

human = pd.read_csv(f"{_OUT}/human_labels.csv")
human["product_id"] = human["product_id"].astype(str)
human = human.merge(clean, on="product_id", how="inner")
human["y"] = human["label"].astype(str).str.lower()
human["X"] = text(human)

rule = clean[clean["taxonomy_source"].isin(["name_rule", "name_gender_rule", "name_context_rule"])].copy()
rule = rule[~rule["product_id"].isin(set(h["product_id"]))]
rule["y"] = rule["product_type"].astype(str).str.lower()
rule["X"] = text(rule)

train = pd.concat([rule[["X", "y"]].assign(w=1.0),
                   human[["X", "y"]].assign(w=HUMAN_WEIGHT)], ignore_index=True)
keep = train["y"].value_counts()
train = train[train["y"].isin(keep[keep >= 3].index)].reset_index(drop=True)
print(f"huấn luyện {len(train)} văn bản, {train['y'].nunique()} nhãn | holdout {len(h)}")

model = SentenceTransformer(MODEL)
print(f"nhúng bằng {MODEL} (chiều {model.get_sentence_embedding_dimension()}) ...")
t0 = time.time()
Xtr = model.encode(["query: " + s for s in train["X"]], normalize_embeddings=True,
                   batch_size=128, show_progress_bar=False)
Xho = model.encode(["query: " + s for s in h["X"]], normalize_embeddings=True,
                   batch_size=128, show_progress_bar=False)
print(f"   xong trong {time.time()-t0:.0f} giây")

clf = LogisticRegression(max_iter=2000, C=4.0, class_weight="balanced", random_state=SEED)
clf.fit(Xtr, train["y"], sample_weight=train["w"])
proba = clf.predict_proba(Xho)
pred = clf.classes_[proba.argmax(1)]
conf = proba.max(1)

print(f"\nEMBEDDING + LOGISTIC REGRESSION")
print(f"   holdout tổng: {(pred == h['y']).mean()*100:.1f}%   [TF-IDF+SVC: 68,0% | rule: 50,3%]")
for src, g in h.assign(p=pred).groupby("taxonomy_source"):
    print(f"      {src:22} {len(g):4} mẫu  {(g['p'] == g['y']).mean()*100:5.1f}%")

WEAK = {"source_fallback", "category_rule"}
weak = h["taxonomy_source"].isin(WEAK).to_numpy()
hybrid = np.where(weak, pred, h["rule_pred"])
print(f"\nLAI GHÉP (rule mạnh + embedding cho nguồn yếu)")
print(f"   holdout tổng: {(hybrid == h['y']).mean()*100:.1f}%   [lai ghép TF-IDF: 71,7%]")
for src, g in h.assign(p=hybrid).groupby("taxonomy_source"):
    print(f"      {src:22} {len(g):4} mẫu  {(g['p'] == g['y']).mean()*100:5.1f}%")

print("\n   cổng tin cậy:")
for t in [0.30, 0.40, 0.50, 0.60]:
    res = ~weak | (conf >= t)
    p = np.where(weak & (conf >= t), pred, np.where(weak, "unresolved", h["rule_pred"]))
    print(f"      ngưỡng {t:.2f}: giữ {res.mean()*100:5.1f}% | "
          f"chính xác trên phần giữ {(p[res] == h['y'].to_numpy()[res]).mean()*100:5.1f}%")

sub = train[train["w"] > 1]
if sub["y"].value_counts().min() >= 3:
    idx = train.index[train["w"] > 1]
    s = cross_val_score(LogisticRegression(max_iter=2000, C=4.0, class_weight="balanced",
                                           random_state=SEED),
                        Xtr[idx], train.loc[idx, "y"],
                        cv=StratifiedKFold(3, shuffle=True, random_state=SEED))
    print(f"\n   CV trên 600 nhãn người: {s.mean()*100:.1f}% (±{s.std()*100:.1f})")
