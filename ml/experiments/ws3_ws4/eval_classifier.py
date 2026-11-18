"""Evaluate the production TaxonomyClassifier against the independent holdout.

Confirms the shipped module reproduces what the throwaway experiment measured
(71.7% overall, source_fallback 62.0% from 2.0%) before it is wired into the
pipeline. Evaluation only: the holdout's human labels are never fed back, and
its products are excluded from training so the set stays independent.

    export AISC_DATA_ROOT="$HOME/Desktop/COMPETITION/AISC 2026"
    python ml/experiments/ws3_ws4/eval_classifier.py
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from ml.src.taxonomy.classifier import (  # noqa: E402
    RECLASSIFIED_SOURCES,
    TaxonomyClassifier,
    reclassification_summary,
)

_AISC = os.environ.get("AISC_DATA_ROOT")
if not _AISC:
    raise SystemExit("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")

RUN = f"{_AISC}/j4f-commerce-intelligence 23.25.32/data/processed/taxonomy_v2_run"
QUEUES = f"{_AISC}/data/processed/review_queues"


def main() -> int:
    products = pd.read_csv(f"{RUN}/clean_products.csv", low_memory=False)
    products["product_id"] = products["product_id"].astype(str)

    holdout = pd.read_csv(f"{QUEUES}/taxonomy_holdout_review.csv", encoding="utf-8-sig")
    holdout["product_id"] = holdout["product_id"].astype(str)
    holdout = holdout[holdout["human_product_type"].notna()]
    gold = holdout.set_index("product_id")["human_product_type"].astype(str).str.strip().str.lower()
    holdout_ids = set(gold.index)
    print(f"san pham: {len(products)} | holdout co nhan: {len(gold)}")

    evaluated = products[products["product_id"].isin(holdout_ids)].copy()
    print(f"holdout khop trong clean_products: {len(evaluated)}")
    print("\nnguon nhan trong holdout:")
    for source, count in evaluated["taxonomy_source"].value_counts().items():
        print(f"   {source:24} {count:4}")

    start = time.time()
    classifier = TaxonomyClassifier().fit(products, exclude_product_ids=holdout_ids)
    print(f"\nhuan luyen {classifier.training_rows_} dong, {classifier.labels_.size} nhan "
          f"({time.time() - start:.0f} giay); loai {classifier.excluded_rows_} dong de bao ve holdout")
    if classifier.dropped_labels_:
        print(f"   bo {len(classifier.dropped_labels_)} nhan qua it vi du")

    after = classifier.apply(evaluated)
    rule_label = evaluated.set_index("product_id")["product_type"].astype(str).str.strip().str.lower()
    new_label = after.set_index("product_id")["product_type"].astype(str).str.strip().str.lower()
    source = evaluated.set_index("product_id")["taxonomy_source"]

    common = gold.index.intersection(rule_label.index)
    gold, rule_label, new_label, source = (
        gold.loc[common], rule_label.loc[common], new_label.loc[common], source.loc[common])

    print(f"\n{'nguon':24} {'so mau':>7} {'rule':>8} {'sau khi thay':>13}")
    for name in sorted(source.unique()):
        rows = source.eq(name)
        print(f"{name:24} {int(rows.sum()):7} "
              f"{100 * (rule_label[rows] == gold[rows]).mean():7.1f}% "
              f"{100 * (new_label[rows] == gold[rows]).mean():12.1f}%")
    print(f"{'TONG':24} {len(common):7} "
          f"{100 * (rule_label == gold).mean():7.1f}% "
          f"{100 * (new_label == gold).mean():12.1f}%")
    print("\n   da do truoc day: rule 50.3% -> lai ghep 71.7%, source_fallback 2.0% -> 62.0%")

    full = classifier.apply(products)
    print("\ntac dong tren toan bo corpus:")
    for key, value in reclassification_summary(products, full).items():
        print(f"   {key}: {value}")
    print("\nnhan cua nguon duoc thay doi, truoc va sau:")
    touched = products["taxonomy_source"].isin(RECLASSIFIED_SOURCES)
    print(f"   so san pham: {int(touched.sum())}")
    print(f"   nhan khac nhau truoc: {products.loc[touched, 'product_type'].nunique()}"
          f" -> sau: {full.loc[touched, 'product_type'].nunique()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
