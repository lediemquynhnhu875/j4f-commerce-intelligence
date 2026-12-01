"""Kết hợp TF-IDF và embedding; có cache vector để chạy lại nhanh."""
import os
_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
_OUT = os.environ.get("WS_OUT", "tmp/ws/out")
import time, numpy as np, pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.svm import LinearSVC
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline, make_union
from sklearn.calibration import CalibratedClassifierCV
from sentence_transformers import SentenceTransformer

BASE=f"{_AISC}"
RUN=f"{BASE}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
SEED, HW, CACHE = 42, 20.0, f"{_OUT}/emb_cache.npz"
clean=pd.read_csv(f"{RUN}/clean_products.csv",low_memory=False,
    usecols=["product_id","product_name","description","category_raw","product_type","taxonomy_source"])
clean["product_id"]=clean["product_id"].astype(str)
text=lambda d:(d["product_name"].fillna("")+" || "+d["category_raw"].fillna("")
               +" || "+d["description"].fillna("").str.slice(0,400)).str.lower()
hold=pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_review.csv",encoding="utf-8-sig")
hold["product_id"]=hold["product_id"].astype(str)
priv=pd.read_csv(f"{BASE}/data/processed/review_queues/taxonomy_holdout_predictions_private.csv")
priv["product_id"]=priv["product_id"].astype(str)
h=(hold.merge(priv[["product_id","taxonomy_source","predicted_product_type"]],on="product_id",how="left")
       .merge(clean[["product_id","product_name","description","category_raw"]],on="product_id",how="left",suffixes=("","_c")))
for c in ["product_name","description","category_raw"]: h[c]=h[c].fillna(h.get(f"{c}_c"))
h["y"]=h["human_product_type"].astype(str).str.strip().str.lower()
h["rule_pred"]=h["predicted_product_type"].astype(str).str.strip().str.lower(); h["X"]=text(h)
human=pd.read_csv(f"{_OUT}/human_labels.csv"); human["product_id"]=human["product_id"].astype(str)
human=human.merge(clean,on="product_id",how="inner"); human["y"]=human["label"].str.lower(); human["X"]=text(human)
rule=clean[clean["taxonomy_source"].isin(["name_rule","name_gender_rule","name_context_rule"])].copy()
rule=rule[~rule["product_id"].isin(set(h["product_id"]))]
rule["y"]=rule["product_type"].str.lower(); rule["X"]=text(rule)
train=pd.concat([rule[["X","y"]].assign(w=1.0),human[["X","y"]].assign(w=HW)],ignore_index=True)
k=train["y"].value_counts(); train=train[train["y"].isin(k[k>=3].index)].reset_index(drop=True)

if os.path.exists(CACHE):
    z=np.load(CACHE); Xtr,Xho=z["tr"],z["ho"]; print("dùng vector đã cache")
else:
    m=SentenceTransformer("intfloat/multilingual-e5-small"); t0=time.time()
    Xtr=m.encode(["query: "+s for s in train["X"]],normalize_embeddings=True,batch_size=128,show_progress_bar=False)
    Xho=m.encode(["query: "+s for s in h["X"]],normalize_embeddings=True,batch_size=128,show_progress_bar=False)
    np.savez(CACHE,tr=Xtr,ho=Xho); print(f"nhúng {time.time()-t0:.0f}s")

emb=LogisticRegression(max_iter=2000,C=4.0,class_weight="balanced",random_state=SEED)
emb.fit(Xtr,train["y"],sample_weight=train["w"])
P_emb=pd.DataFrame(emb.predict_proba(Xho),columns=emb.classes_)

tf=make_pipeline(make_union(
    TfidfVectorizer(analyzer="char_wb",ngram_range=(2,5),min_df=2,max_features=200_000,sublinear_tf=True),
    TfidfVectorizer(analyzer="word",ngram_range=(1,2),min_df=2,max_features=100_000,sublinear_tf=True)),
    CalibratedClassifierCV(LinearSVC(C=1.0,class_weight="balanced",random_state=SEED),cv=3,method="sigmoid"))
tf.fit(np.repeat(train["X"].to_numpy(),np.where(train["w"]>1,int(HW),1)),
       np.repeat(train["y"].to_numpy(),np.where(train["w"]>1,int(HW),1)))
P_tf=pd.DataFrame(tf.predict_proba(h["X"]),columns=tf.classes_)

cols=sorted(set(P_emb.columns)|set(P_tf.columns))
A=P_emb.reindex(columns=cols,fill_value=0.0).to_numpy()
B=P_tf.reindex(columns=cols,fill_value=0.0).to_numpy()
cls=np.array(cols); y=h["y"].to_numpy(); src=h["taxonomy_source"].to_numpy()

def per_source(pred,name):
    print(f"\n{name}: tổng {(pred==y).mean()*100:.1f}%")
    for s in sorted(set(src)):
        m=src==s; print(f"      {s:22} {m.sum():4} mẫu  {(pred[m]==y[m]).mean()*100:5.1f}%")
    return pred

per_source(cls[A.argmax(1)],"embedding")
per_source(cls[B.argmax(1)],"tf-idf")
for w in [0.3,0.5,0.7]:
    per_source(cls[(w*A+(1-w)*B).argmax(1)],f"kết hợp mềm (embedding {w:.0%})")

best=cls[(0.5*A+0.5*B).argmax(1)]
WEAK={"source_fallback","category_rule"}
weak=np.isin(src,list(WEAK))
hyb=np.where(weak,best,h["rule_pred"].to_numpy())
print(f"\n*** LAI GHÉP + KẾT HỢP MỀM 50/50: {(hyb==y).mean()*100:.1f}% ***")
for s in sorted(set(src)):
    m=src==s; print(f"      {s:22} {m.sum():4} mẫu  {(hyb[m]==y[m]).mean()*100:5.1f}%")
conf=(0.5*A+0.5*B).max(1)
print("\n   cổng tin cậy:")
for t in [0.30,0.40,0.50,0.60]:
    res=~weak|(conf>=t)
    p=np.where(weak&(conf>=t),best,np.where(weak,"unresolved",h["rule_pred"].to_numpy()))
    print(f"      ngưỡng {t:.2f}: giữ {res.mean()*100:5.1f}% | chính xác trên phần giữ {(p[res]==y[res]).mean()*100:5.1f}%")
