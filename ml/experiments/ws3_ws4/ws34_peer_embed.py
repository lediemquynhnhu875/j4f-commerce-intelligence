"""WS3.4 — so sánh khả năng phân biệt peer liên quan: TF-IDF so với embedding.

Dùng 250 cặp đã được người rà soát (is_relevant = đúng/sai). Không cần gán nhãn mới:
ta đo xem độ tương đồng của mỗi phương pháp có tách được cặp "đúng" khỏi cặp "sai" không.
"""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
import numpy as np, pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import roc_auc_score
from sentence_transformers import SentenceTransformer

BASE = f"{_AISC}"
RUN = f"{BASE}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
MODEL = "intfloat/multilingual-e5-small"

pairs = pd.read_csv(f"{BASE}/data/processed/review_queues/peer_pairs_review.csv", encoding="utf-8-sig")
pairs["relevant"] = pairs["is_relevant"].astype(str).str.strip().str.lower().eq("đúng").astype(int)
print(f"cặp đã rà soát: {len(pairs)} | liên quan {pairs['relevant'].sum()} / không {len(pairs)-pairs['relevant'].sum()}")

def text(name, desc):
    return (name.fillna("") + " " + desc.fillna("").str.slice(0, 300)).str.lower()

t_txt = text(pairs["target_product_name"], pairs["target_description"])
p_txt = text(pairs["peer_product_name"], pairs["peer_description"])

# --- TF-IDF giống hệt pipeline hiện tại (word 1-2 gram, sublinear) ---
clean = pd.read_csv(f"{RUN}/clean_products.csv", low_memory=False,
                    usecols=["product_id", "product_name", "description", "product_type"])
corpus = text(clean["product_name"], clean["description"])
vec = TfidfVectorizer(lowercase=True, ngram_range=(1, 2), min_df=2,
                      max_features=50_000, sublinear_tf=True).fit(corpus)
A, B = vec.transform(t_txt), vec.transform(p_txt)
tfidf_sim = np.asarray(A.multiply(B).sum(axis=1)).ravel() / (
    np.sqrt(np.asarray(A.multiply(A).sum(axis=1)).ravel())
    * np.sqrt(np.asarray(B.multiply(B).sum(axis=1)).ravel()) + 1e-12)

# --- Embedding ---
model = SentenceTransformer(MODEL)
emb_t = model.encode(["query: " + s for s in t_txt], normalize_embeddings=True,
                     batch_size=64, show_progress_bar=False)
emb_p = model.encode(["query: " + s for s in p_txt], normalize_embeddings=True,
                     batch_size=64, show_progress_bar=False)
emb_sim = (emb_t * emb_p).sum(axis=1)

y = pairs["relevant"].to_numpy()
print(f"\nKhả năng tách cặp liên quan khỏi cặp không liên quan (ROC-AUC):")
print(f"   TF-IDF     {roc_auc_score(y, tfidf_sim):.3f}")
print(f"   Embedding  {roc_auc_score(y, emb_sim):.3f}")

print(f"\nTỉ lệ liên quan theo dải tương đồng hiện tại (TF-IDF):")
for band, g in pairs.groupby("similarity_band"):
    print(f"   {str(band):22} {len(g):4} cặp  {g['relevant'].mean()*100:5.1f}%")

print(f"\nĐộ tương đồng trung bình:")
for lab, m in [("cặp ĐÚNG", y == 1), ("cặp SAI ", y == 0)]:
    print(f"   {lab}: TF-IDF {tfidf_sim[m].mean():.3f} | embedding {emb_sim[m].mean():.3f}")

# Nếu chỉ giữ cặp trên một ngưỡng, tỉ lệ liên quan đạt bao nhiêu?
print(f"\nLọc theo ngưỡng embedding — đánh đổi độ phủ / độ liên quan:")
for q in [0.0, 0.1, 0.2, 0.3, 0.4, 0.5]:
    t = np.quantile(emb_sim, q)
    keep = emb_sim >= t
    print(f"   bỏ {q*100:4.0f}% cặp thấp nhất: giữ {keep.mean()*100:5.1f}% | liên quan {y[keep].mean()*100:5.1f}%")
print(f"\nSo sánh, lọc theo ngưỡng TF-IDF:")
for q in [0.0, 0.1, 0.2, 0.3, 0.4, 0.5]:
    t = np.quantile(tfidf_sim, q)
    keep = tfidf_sim >= t
    print(f"   bỏ {q*100:4.0f}% cặp thấp nhất: giữ {keep.mean()*100:5.1f}% | liên quan {y[keep].mean()*100:5.1f}%")
