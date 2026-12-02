# WS3 / WS4 — Measured Findings

Date: 2026-11-17. Owner: requesting contributor, Claude-assisted.
Branch: `feature/ml-taxonomy-and-intervals`.
Scope: the two workstreams assigned to this contributor — taxonomy and peer
quality (WS3), reference intervals and recommendation value (WS4).

Revised the same day to add the embedding results (WS3.2 classifier, WS3.4 peer
retrieval), which the first pass recorded as blocked on a missing dependency.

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

**Wired into the pipeline (2026-11-18).** `_fit_oof_configuration` in
`ml/src/models/reference.py` now calibrates the Mondrian bound on the
seller-grouped calibration half instead of a global symmetric radius. Measured
on the production code path over all 41,575 eligible products:

| Measure | Before | After |
| --- | --- | --- |
| Lower-bound coverage, all | - | **90.32%** |
| Lower-bound coverage, evaluation half | 89.53% (two-sided) | **90.57%** |
| Mean absolute deviation from 90% across deciles | 9.77 pp | **1.45 pp** |
| Products with a usable (non-zero) lower bound | 15.1% | **23.0%** |
| Radius (`log1p`) | 2.114 fixed | 0.548 - 2.286 by stratum |
| Strata needing the global fallback | - | **0 of 10** |
| Model A ROC-AUC | 0.7012 | 0.7012 (unchanged, as expected) |

Per-decile coverage now runs 87.96% to 92.96%, against 72.9% to 100.0% before.
The model metrics are untouched because the interval is calibrated after
prediction and changes no fitted parameter.

The run report gains `prediction_lower_coverage_all`,
`prediction_lower_coverage_evaluation`, `prediction_lower_coverage_by_stratum`,
`usable_lower_bound_share` and `interval_calibration` (the bound's manifest).
`conformal_radius_log1p` is gone, replaced by the per-stratum radii inside that
manifest; nothing outside `ml/reports/metrics/` read it.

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

### TF-IDF alone misses the target

The workstream target was ≥80% on the holdout. With TF-IDF features the
measured result is **71.7% overall**, or **78.8% on the 86% of products the gate
keeps**. Adding embeddings closes part of the remaining gap — see the two
sections below. Merging rare
labels (the WS3.1 lever) was tested and does not help: with the planned `<50
products` threshold only 6 of 67 labels merge, and accuracy moves from 71.7% to
71.3%, because labels that are rare in the corpus are also rare in the holdout.

Reaching 40–50 labels, as WS3.1 proposes, requires merging gender and variant
distinctions that are currently meaningful to the product (`sandal nữ` versus
`sandal`). That is a product decision, not a tuning choice, and it needs the
one-page labelling guide the plan calls for before it can be evaluated honestly.

### Embeddings: measured, not blocked

`torch 2.15.0`, `sentence-transformers 6.3.0` and `transformers 5.23.0` were
installed into the AISC checkout's virtual environment, so the two items the
first pass recorded as blocked on a missing dependency are now measured.
Model: `intfloat/multilingual-e5-small`, 384 dimensions, 36,213 training texts
embedded in 70 seconds on MPS.

Standalone, the embedding classifier is slightly stronger than TF-IDF overall
but the two are **complementary by source**, which is what makes combining them
worthwhile:

| Source | Rows | Rule | TF-IDF + LinearSVC | Embedding + LogReg |
| --- | --- | --- | --- | --- |
| `name_rule` | 85 | 80.0% | 74.1% | 74.1% |
| `name_priority_rule` | 39 | 79.5% | 79.5% | 76.9% |
| `category_rule` | 76 | 65.8% | 72.4% | **77.6%** |
| `source_fallback` | 100 | 2.0% | **64.0%** | 58.0% |
| **Overall** | 300 | 50.3% | 71.0% | **70.0%** |

Character n-grams win where the label is carried by a literal token in the
source filename; sentence embeddings win where it has to be inferred from the
meaning of the name and category text.

### Soft-vote ensemble — the best measured configuration

Averaging the two classifiers' calibrated probabilities (equal weights) and
keeping the strong rules where they are strong:

| Configuration | Holdout overall |
| --- | --- |
| Rule baseline | 50.3% |
| TF-IDF hybrid | 71.7% |
| Embedding hybrid | 72.0% |
| Soft vote 50/50, classifier everywhere | 73.7% |
| **Soft vote 50/50 + rule routing** | **74.7%** |

Per source, with the ensemble routed: `name_rule` 80.0%, `name_priority_rule`
79.5%, `category_rule` 77.6%, `source_fallback` **66.0%** (from 2.0%).
Weighting the embedding at 0.3 or 0.7 instead of 0.5 gives 72.7% and 73.3%, so
the equal weight is not a tuned edge case.

With a confidence gate on the classifier-handled portion:

| Confidence threshold | Products kept | Accuracy on kept |
| --- | --- | --- |
| none | 100.0% | 74.7% |
| 0.40 | 90.0% | 79.3% |
| 0.50 | 84.3% | 79.8% |
| 0.60 | 75.7% | **80.2%** |

**The ≥80% target is reached only at 0.60, which leaves 24.3% of products
`unresolved`.** Whether that trade is acceptable is a product decision: an
unresolved type raises no alert, which is the same honest-silence behaviour the
system already uses for insufficient data, but it does reduce coverage of the
catalog.

---

## WS3.4 — Embedding peer retrieval does not beat TF-IDF

Evaluated on the 250 already-reviewed peer pairs (194 relevant / 56 not), so no
new labelling was required. The question asked is whether each method's
similarity separates relevant from irrelevant pairs:

| Method | ROC-AUC |
| --- | --- |
| TF-IDF (current pipeline) | 0.855 |
| Embedding `multilingual-e5-small` | 0.861 |

A 0.006 difference. Mean similarity for relevant / irrelevant pairs is
0.388 / 0.136 for TF-IDF against 0.926 / 0.884 for the embedding: the embedding
scores are compressed into a narrow high band, which is why the better AUC does
not translate into a better operating point.

The useful finding is that the workstream's ≥85% peer-relevance target is
**already reachable with the existing TF-IDF retriever** by raising the
similarity floor:

| Weakest pairs dropped | Pairs kept | Relevance |
| --- | --- | --- |
| 0% (current) | 100% | 77.6% |
| **20%** | 80% | **86.5%** |
| 30% | 70% | 92.6% |

That is a change to `minimum_mean_peer_similarity` in `ml/config/pipeline.yml`,
not a new model. Relevance by the bands the pipeline already reports: high
95.0%, medium 78.3%, low 57.8%, which is consistent with dropping the low band.

**Limit of this evidence.** It only scores pairs TF-IDF already retrieved. An
embedding retriever might surface relevant peers TF-IDF never proposed, and
these 250 pairs cannot detect that. Settling it needs a fresh review queue built
from embedding candidates.

---

### In the pipeline, measured against the current rules

The figures above came from an experiment script that read `taxonomy_source`
from `taxonomy_holdout_predictions_private.csv`, which holds an **older run**.
The production module reads the current v2 `clean_products`, where the holdout's
source distribution is materially different because the v2 rules already
improved:

| Source | Experiment | Current v2 |
| --- | --- | --- |
| `name_rule` | 85 | **162** |
| `name_gender_rule` | 0 | **79** |
| `source_fallback` | 100 | **33** |
| `category_rule` | 76 | 23 |
| `name_priority_rule` | 39 | 0 |
| `description_rule` | 0 | 3 |

Re-measured with `ml/src/taxonomy/classifier.py`, the shipped module, training
on 35,616 rule-labelled rows with the holdout excluded:

| Source | Rows | Rules | With the classifier |
| --- | --- | --- | --- |
| `name_rule` | 162 | 82.1% | 82.1% (untouched) |
| `name_gender_rule` | 79 | **57.0%** | 57.0% (untouched) |
| `source_fallback` | 33 | 3.0% | **54.5%** |
| `category_rule` | 23 | 34.8% | 39.1% |
| `description_rule` | 3 | 66.7% | 66.7% (untouched) |
| **Overall** | 300 | **63.0%** | **69.0%** |

**The honest claim is +6.0 points overall, not the +21.4 reported above.** The
v2 rules had already fixed most of what the classifier was built to fix:
`source_fallback` fell from a third of the holdout to a ninth. That source
itself still improves eighteenfold.

Over the whole corpus the classifier reclassifies 5,472 products, changes 3,258
labels, leaves none unresolved, and raises the distinct labels on those products
from 45 to 62.

### `name_gender_rule` is now the largest weak source

At 79 holdout rows and **57.0%** accuracy it is more than twice the size of
`source_fallback`. It is **not** reclassified.

That restraint is deliberate. Re-routing sources by their accuracy on this same
300-row holdout is precisely the tuning `AGENTS.md` §3 forbids, and this branch
has already spent its selection budget on that once. The rule assigns gender
suffixes (`sandal nữ` against `sandal`), so its errors may equally be human
labellers disagreeing about gender granularity - the same product question WS3.1
raised about merging those labels. Settling it needs WS3.3's fresh holdout and a
labelling guide, not another pass over this one.

---

## Methodological caveat, restated more strongly

Every design choice above was compared on the **same 300-row holdout**: which
sources to hand to the classifier (4 decisions), which classifier, the ensemble
weight, and the confidence threshold. Model fitting itself used only the
training data, and the holdout's human labels were never fed back into the rules
or the training set, so there is no label leakage. But selection pressure on a
300-row set is real: **74.7% and 80.2% are optimistic as estimates of
performance on unseen products**, and the gap grows with the number of choices
made this way.

Do not present either figure to judges as the system's accuracy. The honest
claim is the direction and size of the improvement — `source_fallback` moving
from 2.0% to 66.0% is far too large to be selection noise on 100 samples —
together with the statement that a clean estimate awaits WS3.3's fresh holdout.
That holdout requires two people labelling 300 new products and cannot be
produced by this contributor alone.

---

## Not done, and why

| Item | Status |
| --- | --- |
| WS3.2 embeddings (multilingual-e5) | **Measured, not adopted** — 74.7% in the experiment, but the team chose TF-IDF to avoid a 2.5 GB serving dependency |
| WS3.2 LLM classification | **Blocked** — no API credential available |
| WS3.3 new independent holdout, Cohen's kappa | **Blocked** — requires two people labelling 300 fresh products |
| WS3.4 peer retrieval by embedding | **Done, negative** — no better than TF-IDF (ROC-AUC 0.861 vs 0.855); the ≥85% target is reachable by raising the existing similarity floor |
| WS4.3 SHAP contributions | **Blocked** — `shap` is not installed. The what-if simulation it was paired with is **done**; see the section below |
| WS4.4 LLM content suggestions | **Blocked** — no API credential |
| WS4.2 recommendations carrying their own numbers | **Done**, and ranked by evidence tier |
| Re-importing new results into PostgreSQL | **Not started, by decision** — the team chose not to touch the shared database in this pass |
| Model automation | **Researched** — `docs/decisions/0005-model-automation.md`: automate checking, not scheduling |

No production model was retrained, no database row was written, and no existing
artifact was overwritten during this work. The classifier experiments wrote only
to the gitignored `tmp/ws/` scratch directory; adopting any of them requires a
pipeline change, a re-score and a re-import, none of which were performed.

**Dependency note.** The embedding results depend on `torch`,
`sentence-transformers` and `transformers`, which are installed in a local
virtual environment only and are **not** declared in any requirements file.
Adopting the ensemble means adding roughly 2.5 GB of dependencies plus a model
download to the serving environment — a deployment decision for Mai, not an ML
tuning choice. The TF-IDF-only hybrid at 71.7% needs no new dependency.

---

## WS4.2 - Recommendations carry their own numbers and are ranked

### What was generic

The `evidence` field already carried product-specific figures. The `action`
field did not: across the 41,576-product snapshot the previous generator emitted
**5 distinct action strings** for 39,362 recommendations, and one sentence
("Bổ sung ảnh rõ chất liệu, kích thước và các góc sử dụng.") was the entire
advice given to **16,234 products**. The list was also unordered, emitted in the
fixed sequence the rules happened to be evaluated in.

### The change

`_recommendations` in `ml/src/scoring/status.py` now builds each action from the
product's own figures - current value, peer reference and the difference - and
returns the list sorted by relative gap, largest first. Measured by running the
previous generator (loaded from git) and the current one on identical input:

| Measure | Before | After |
| --- | --- | --- |
| Distinct `action` strings | **5** | **11,091** |
| Products sharing the most-repeated string | 16,234 | 1,298 |
| Recommendations emitted | 39,362 | 39,362 |
| Longest `action` | 108 chars | 174 chars (cap 255) |
| Products whose recommendation order changes | - | 4,148 of 27,153 |

The identical recommendation count confirms no rule's firing condition moved;
only the wording and the order changed.

### Why ranking is carried by array order, not a `priority` field

The backend's `suggestion` schema (`backend/src/server/ml-sample.ts:34-42`) is
`.strict()`, so **adding any key makes the import reject every row**. This was
confirmed, not assumed: a suggestion with an added `priority` field fails
`sourceProductSchema`. Array order is already preserved end to end -
`import-ml-batch.ts` inserts in array order, `improvement_actions.id` is an
identity column, and `services/actions.ts:12` reads back with `ORDER BY id` -
so ordering the list delivers the ranking with no schema, migration or
validation change. All 39,362 generated suggestions pass the real schema
unmodified, 0 rejected.

### What the ranking does and does not claim

The sort key is each rule's **relative gap to the peer reference** on the
attribute it inspects: the price premium over the peer median, the image or
description shortfall as a share of the reference, the share of well-selling
peers that have a video, the rating deficit against the positive threshold, and
for `untapped_potential` the reference sale probability itself. Equal gaps keep
rule-evaluation order, so output is deterministic per row.

This ranks by **how far the product sits from its comparison group**, not by
predicted sales impact. The snapshot cannot support the latter, and
`AGENTS.md` §3 forbids claiming it. The gaps are also not strictly commensurable
between rules - a 50% image shortfall and a 20% price premium are different
quantities - so the ordering is a defensible heuristic for "most anomalous
first", not a utility ranking. Stated plainly rather than presented as a score.

### Known gap, for the frontend owner

`frontend/src/features/connected/actions.tsx:141` sorts the work queue by
`updated_at` then id **descending**, which reverses the ranking on that page.
The per-product analysis view (`evidence.tsx:55`) filters without re-sorting and
does render the ranking correctly. A recency sort is defensible for a task
queue, so this was left to Huy rather than changed from an ML workstream.

### Not done

The three-part action structure the plan proposes (diagnosis / action / expected
effect) was not implemented. "Expected effect" would require a causal estimate
the snapshot cannot support, and the diagnosis and action parts are already
carried by `evidence` and `action`. Implementing it as written would mean either
inventing effect sizes or adding fields the strict backend schema rejects.

---

## WS4.3 - What-if scenarios, and what they revealed

`ml/src/scoring/whatif.py` re-predicts the reference with one or more actionable
features changed, using the Model A bundle that is already trained. Model A's
feature set maps exactly onto the recommendation rules, so every rule that fires
can be paired with a scenario: price, image count, description length, name
length and video presence.

Three guards are built in and tested:

- **Only actionable features are levers.** Model B's `review_count` and
  `rating_average` predict well, but a seller cannot set them, and offering to
  "simulate" a higher review count invites gaming a number instead of improving
  a listing. Requesting one raises `ValueError`.
- **Extrapolation is flagged.** Gradient-boosted trees extrapolate as a flat
  line, so a lever moved outside the fitted range returns
  `within_observed_range: false` and a warning.
- **Linked features move together.** `discount_rate` is derived from price and
  `original_price`; changing price alone would build a vector the model never
  saw, so a price scenario recomputes the discount exactly as
  `ml/src/data/clean.py` does.

Every scenario also carries a non-causal statement in `interpretation`, so a
consumer cannot render the number without it. Combined scenarios additionally
report `sum_of_separate_changes`, because the model is not additive and the sum
of single-lever effects is not the joint effect.

### What the scenarios say about our own recommendations

Run over the full snapshot with the published Model A bundle
(`j4f-20261011T181008Z`), moving each lever to its peer target:

| Lever | Products | Reference rises | Falls | Median change |
| --- | --- | --- | --- | --- |
| `image_count` -> peer median | 18,215 | 50.6% | 45.5% | **+0.00** |
| `description_length` -> threshold | 3,141 | 54.3% | 39.2% | **+0.02** |
| `price` -> peer median | 20,340 | **92.0%** | 7.8% | **+2.91** |

**The image recommendation has no support in this snapshot.** It is the
highest-volume rule we ship, firing for 16,234 products, and moving a product's
image count to its peer median is a coin flip in the model: half up, half down,
median change zero. Independently, Spearman(`image_count`, `quantity_sold`) is
**+0.020** over 41,576 products and **-0.007** among the 20,028 that sold
anything. Median sales by image band is 0 units for 1-9 images and 1-2 units for
9-30.

**Price is the one lever the model responds to**, consistently and at a usable
size - which is also the lever with a direct cost to the seller, so the
recommendation must keep saying so rather than presenting it as free upside.

### A data-quality finding: the description field is a capped preview

`description_length` is **capped at 203 characters across the entire corpus**
(median 198). This is not a cleaning artifact. Measured on the raw source CSVs
in `data/raw/`, over all 41,603 rows:

| Measure | Value |
| --- | --- |
| Values ending in a literal `...` | **41,603 = 100.0%** |
| Length 196-203, i.e. pinned at the ceiling | 29,475 = **70.8%** |
| Length 4-195 | 11,932 = 28.7% |
| Value is the bare ellipsis, i.e. **no description at all** | 906 = **2.2%** |

The longest values cut mid-word (`"...hữu dụng cho bạn tr..."`). **The source
collection stored a preview, not the description.**

Consequences, which are not the same for the model and for the rule:

1. **The model feature is the serious damage.** 70.8% of products share
   essentially one value, so `description_length` is near-constant over most of
   the corpus and the model can learn little from it. No change to wording fixes
   this; it needs the data.
2. **The rule's direction is right; its magnitude was wrong.** Products below
   the threshold really do have thin or absent descriptions, 906 of them none at
   all. What could not be supported was the quoted target: the peer median that
   sets the threshold is floored by the same cap, so "write about N more
   characters" named a number the data cannot justify, and reaching it would
   still leave a poor description.
3. **The rule under-fires rather than mis-fires.** Only 3,141 products are
   flagged, while for the 70.8% at the ceiling the real description length is
   simply unknown - some of them likely need the same advice and never get it.

**Done (2026-11-18):** the rule keeps its firing condition and its rank, which
rest on a real gap, and no longer quotes a character target. Where
`description_length <= 5` the wording says the product has no description rather
than a short one. `docs/rules/data-contracts.md` records the exception to
"`action` carries the product's own figures", and `ml/tests/test_scoring.py`
pins both wordings.

### Refetching the field cannot repair the model feature

`ml/src/data/fetch_descriptions.py` refetches the description from the product
detail endpoint. It works, and it confirms the truncation directly. Measured on
a random sample of 150 snapshot products:

| Measure | Value |
| --- | --- |
| Recovered (`200`) | 94 = **62.7%** |
| Delisted (`404`) | 56 = **37.3%** |
| Median description length, snapshot | 194 |
| Median description length, refetched | **926** |
| Refetched longer than the snapshot | **100%** |
| Refetched length, p75 / max | 1,630 / 2,810 |

So real descriptions are roughly **five times** longer than the snapshot stores,
and the preview hid all of that variation.

**But the recoverable subset is defined by the outcome being predicted.** In the
same sample:

| Group | Products | Share with any sales |
| --- | --- | --- |
| Recovered | 94 | **69.1%** |
| Delisted | 56 | **0.0%** |
| Whole corpus, for reference | 41,576 | 48.2% |

Not one delisted product had sold anything. Against a 48.2% base rate, 0 of 56
is not chance: **Tiki delists products that do not sell.** Therefore
"a refetched description exists" is very nearly the same variable as "this
product sold", and adding the refetched length to Model A would leak the target
rather than inform it. This holds however many products are refetched; it is a
property of which ones can be, not of the sample size.

**This corrects an earlier recommendation in this document and in the handoff.**
Re-collecting the description was listed as the fix for the model feature. It is
not. What it can do is make the recommendation honest for products that are
still listed, where a real length is now observable.

### The feature is not inert, so it should not be dropped

The obvious next move was to drop `description_length` from Model A, on the
reasoning that a near-constant feature cannot be carrying much. Measured instead
of assumed, by refitting Model A on all 41,575 eligible products with the same
grouped out-of-fold split:

| Metric | Model A as shipped | Without `description_length` |
| --- | --- | --- |
| ROC-AUC | **0.7012** | 0.6781 |
| PR-AUC | **0.6904** | 0.6689 |
| Brier (lower is better) | **0.2187** | 0.2250 |
| Spearman | **0.3853** | 0.3283 |
| Conditional MAE (log1p) | **1.0126** | 1.0314 |

Dropping it makes every metric worse: 0.023 of ROC-AUC and 0.057 of Spearman, a
15% relative loss in ranking quality. **Do not drop it.**

That is consistent with the truncation rather than at odds with it. The feature
is uninformative across the 70.8% at the ceiling, but the remaining 29% - and
especially the 906 products with no description at all - carry real signal.
What the feature actually measures is therefore **whether a product has a
description worth the name, not how long it is**: it cannot tell 500 characters
from 5,000, and nothing in this snapshot can.

*Limitation:* one run per configuration, same seed, no repeated-seed variance
estimate. The direction is consistent across five independent metrics, which is
what makes it credible rather than the size of any one gap.

### Where this leaves the field

| Use | Verdict |
| --- | --- |
| Model A feature | **Keep as shipped.** It contributes; understand it as a presence/thinness indicator, not a length. |
| Refetching to improve the feature | **No.** Recoverability is nearly the same variable as the target. |
| Recommendation wording | **Fixed**, above: no character target, absence named as absence. |
| Measuring real description quality | Needs a **fresh single-point-in-time collection** of products, descriptions and sales together. |

The last row is the only real repair and the only route that also escapes the
survivorship problem, because it observes the outcome and the description at the
same moment. It is a new collection effort and a team decision, not a patch to
this snapshot.

### What a near-zero response does and does not prove

It does not prove that adding images is useless. The model is correlational, so
a real effect could be masked by confounding; `image_count` may also carry too
little usable variance for the trees to split on. The defensible claim is
narrower and still important: **this snapshot provides no evidence for the image
and description recommendations, while it does for price.** Presenting all five
recommendations as equally grounded is not supportable, and the ranking
introduced in WS4.2 does not fix that, because it ranks by gap size, not by
evidence strength.

### Not done

SHAP per-product attributions remain blocked on the missing dependency. No
scoring output was regenerated and no database row was written; the module is
tested and demonstrated but not yet wired into the pipeline or the API, which
needs a contract addition and therefore Mai's review.

### Incidental fix

Running the real snapshot exposed a latent bug in
`ml/src/models/reference.py:prepare_features`: for an absent categorical column,
`frame.get(column, "unknown")` returns the scalar default, which has no
`.fillna`, so the documented fallback raised `AttributeError` instead. Fixed and
covered by two regression tests.
