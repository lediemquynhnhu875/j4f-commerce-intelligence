# WS3 / WS4 — Measured Findings

Date: 2026-11-17. Owner: requesting contributor, Claude-assisted.
Branch: `feature/ml-taxonomy-and-intervals`.
Scope: the two workstreams assigned to this contributor — taxonomy and peer
quality (WS3), reference intervals and recommendation value (WS4).

Inputs are the completed v2 run in the separate AISC checkout
(`data/processed/taxonomy_v2_run/`) and the independent review queues in
`AISC 2026/data/processed/review_queues/`. Nothing was retrained; the stored
out-of-fold predictions were reused, so every number below is reproducible from
the existing artifacts.

---

## WS4.1 — Reference interval: root cause and fix

### What was actually wrong

The published run calibrated **one symmetric conformal radius for the whole
catalog**: 2.1137 in `log1p` space, identical for all 41,575 scored products.
Two consequences, both measured:

| Measure | Value |
| --- | --- |
| Products whose lower bound collapses to 0 | **84.9%** |
| Products with positive sales falling below the lower bound | 195 (0.97%) |
| Of those, products with ≥10 reviews | **0** |

A lower bound of zero cannot be crossed, so for roughly six products in seven the
system was **structurally incapable of raising an underperformance flag**,
whatever the observed sales. This is a stronger statement than "the interval is
wide" and it is the real reason two statuses are empty.

Coverage was also badly non-uniform. Measured per predicted-sale-probability
decile against the 90% target:

| Decile | Global radius | One-sided Mondrian |
| --- | --- | --- |
| 0 (least predictable) | 100.0% | 88.8% |
| 4 | 97.2% | 90.7% |
| 8 | 72.9% | 89.1% |
| 9 (most predictable) | 73.2% | 88.3% |
| **Mean absolute deviation from 90%** | **9.77 pp** | **1.58 pp** |

The global bound was simultaneously far too loose where it did not matter and
too tight where it did — the latter meaning real under-coverage, i.e. false
alerts, exactly where the system is most likely to speak.

### The fix

`ml/src/scoring/intervals.py` implements a **one-sided, group-conditional
(Mondrian) conformal lower bound**:

- **One-sided**, because the status rule only ever asks whether observed sales
  fall below the reference. Calibrating the signed shortfall instead of the
  absolute residual spends the whole error budget on the side that is used.
- **Mondrian over predicted-sale-probability deciles**, a feature-measurable
  partition, so the conformal guarantee survives. Conditioning on the observed
  outcome would not.
- Strata with fewer than 100 calibration rows fall back to the global radius. On
  this snapshot no stratum needed the fallback.

Calibration uses the same seller-grouped 50/50 split as the existing model code.

### Result

| Measure | Before | After |
| --- | --- | --- |
| Radius (`log1p`) | 2.114, fixed | 0.672 – 2.456, by stratum |
| Coverage on the evaluation half | 89.53% (two-sided) | **90.55%** (one-sided) |
| Mean absolute deviation from target | 9.77 pp | **1.58 pp** |
| Products with a usable (non-zero) lower bound | 15.1% | **23.3%** |
| Products changing status | — | 98 |

Verified by `ml/tests/test_intervals.py` (12 tests), including a regression test
that reproduces the conditional-coverage failure of the global radius.

**Caveat on the status counts.** The before/after comparison applies the interval
change under a simplified status rule that omits the peer-quality, out-of-scope
and unresolved-type guards. It is a controlled comparison of the interval's
effect, not a restatement of the production status distribution.

---

## WS4.1 — The two empty statuses are empty correctly

`positive_feedback_low_sales` and `low_rating_low_sales` both require sales below
the lower bound **and** at least 10 reviews. Measured on the snapshot:

| Measure | Value |
| --- | --- |
| Spearman(review_count, quantity_sold) | **0.815** |
| Products with ≥10 reviews | 2,664 = **6.41%** |
| Among those, 10th percentile of sales | 32 units |
| Among those, median sales | 87 units |

A product only accumulates ten reviews by selling well, so "sold unusually
little" and "has ten reviews" are close to mutually exclusive **by construction**,
not by threshold mis-tuning. Lowering the bar does not rescue them:

| Review threshold | Products reaching the two statuses |
| --- | --- |
| ≥10 (current) | 0 |
| ≥5 | 0 |
| ≥3 | 1 |
| ≥ max(3, peer median) | 1 |
| ≥1 | 34 |

Only `≥1` produces a non-trivial count, and one review cannot distinguish a
quality problem from a visibility problem — which is the entire purpose of these
two statuses. The existing
`insufficient_feedback_for_low_sales_interpretation` outcome is the honest
answer for those products.

**Recommendation, requiring a team decision:** keep both statuses defined in the
data contract, keep the thresholds, and do **not** lower them to fill the
categories. Change the interface instead, so an empty status reads as a measured
finding rather than a defect: show the two statuses with a zero count and the
one-line reason, in the same spirit as the "Chưa đủ dữ liệu" explanation already
shipped. This is a product decision and has not been implemented.

---

## WS3 — Taxonomy classifier

### Baseline reproduced

Evaluated against the 300-row independent holdout, whose `human_product_type` is
filled for all 300 rows:

| Source of the rule label | Rows | Accuracy |
| --- | --- | --- |
| `name_rule` | 85 | 80.0% |
| `name_priority_rule` | 39 | 79.5% |
| `category_rule` | 76 | 65.8% |
| `source_fallback` | **100** | **2.0%** |
| **Overall** | 300 | **50.3%** |

Per-source figures match the planning table closely. The overall number differs
from the 63% recorded in `taxonomy_v2_run.json` because the private prediction
file on disk holds the earlier run; the per-source pattern, which is what drives
the design, is the same.

`source_fallback` — the label taken from the source filename when no rule fires —
is one third of the holdout and is **essentially random**. It is by far the
largest available lever.

### Supervision available

600 distinct human-labelled products outside the holdout, 55 distinct labels,
only 21 labels with ≥10 examples. Too few to train 55 classes directly, so three
supervision sources were compared:

| Training data | Holdout overall | `source_fallback` |
| --- | --- | --- |
| 600 human labels only | 65.0% | 56.0% |
| Weak supervision: 35,616 products labelled by the strong name rules | 67.3% | 61.0% |
| Both, human labels weighted ×20 | **68.0%** | 60.0% |

Weak supervision from the strong rules beats the human labels alone, because the
600 reviewed products are drawn from hard cases and are not representative.

### Hybrid design

A classifier applied everywhere is worse than the rules where the rules are good
(80.0% for `name_rule` against 70.6%). So the rules are kept where they are
strong and replaced only where they are weak:

| Source | Decision | Accuracy |
| --- | --- | --- |
| `name_rule` | keep rule | 80.0% |
| `name_priority_rule` | keep rule | 79.5% |
| `category_rule` | classifier | 71.1% |
| `source_fallback` | classifier | **62.0%** (from 2.0%) |
| **Overall** | | **71.7%** (from 50.3%) |

Features: union of character 2–5-grams and word 1–2-grams over name, raw category
and the first 400 characters of the description; `LinearSVC` with balanced class
weights, probability-calibrated for the confidence gate.

With a confidence gate on the classifier-handled portion, low-confidence products
become `unresolved` and raise no alert, matching how the system already handles
insufficient basis:

| Confidence threshold | Products kept | Accuracy on kept |
| --- | --- | --- |
| none | 100.0% | 71.7% |
| 0.40 | 92.7% | 75.9% |
| 0.50 | 89.7% | 77.0% |
| 0.60 | 86.3% | **78.8%** |

### Target not met

The workstream target was ≥80% on the holdout. The measured result is **71.7%
overall**, or **78.8% on the 86% of products the gate keeps**. Merging rare
labels (the WS3.1 lever) was tested and does not help: with the planned `<50
products` threshold only 6 of 67 labels merge, and accuracy moves from 71.7% to
71.3%, because labels that are rare in the corpus are also rare in the holdout.

Reaching 40–50 labels, as WS3.1 proposes, requires merging gender and variant
distinctions that are currently meaningful to the product (`sandal nữ` versus
`sandal`). That is a product decision, not a tuning choice, and it needs the
one-page labelling guide the plan calls for before it can be evaluated honestly.

### Methodological caveat

The routing decision — which sources to hand to the classifier — was made by
comparing per-source accuracy on the holdout. That is four decisions informed by
300 samples, so the 71.7% figure is mildly optimistic as an estimate of
performance on unseen data. Model selection within the classifier used
cross-validation on the training data only.

---

## Not done, and why

| Item | Status |
| --- | --- |
| WS3.2 embeddings (PhoBERT / multilingual-e5) | **Blocked** — `torch` and `sentence_transformers` are not installed in the project environment |
| WS3.2 LLM classification | **Blocked** — no API credential available |
| WS3.3 new independent holdout, Cohen's kappa | **Blocked** — requires two people labelling 300 fresh products |
| WS3.4 peer retrieval by embedding | **Blocked** — same missing dependency |
| WS4.3 SHAP contributions | **Blocked** — `shap` is not installed; the what-if simulation does not need it and remains feasible |
| WS4.4 LLM content suggestions | **Blocked** — no API credential |
| WS4.2 recommendations carrying their own numbers | **Not started** |
| Re-importing new results into PostgreSQL | **Not started** — depends on accepting the changes above |

No model was retrained, no database row was written, and no existing artifact was
overwritten during this work.
