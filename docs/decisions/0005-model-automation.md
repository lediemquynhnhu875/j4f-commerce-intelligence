# 0005 - What to automate in the model pipeline, and what not to

Date: 2026-11-18. Status: proposed. Author: ML workstream, Claude-assisted.
Supersedes nothing. Depends on `docs/verification/ws3-ws4-findings.md` for every
measurement cited.

## Context

The pipeline is four CLI steps run by hand (`prepare`, `peers`, `train`,
`score`), writing CSV that `backend/scripts/import-ml-batch.ts` loads into
PostgreSQL under a run key with SHA-256 checksums. There is no CI
(`.github/workflows` does not exist), no scheduler, and no model service.

The question put to this workstream was how to automate the model. The honest
answer is that the usual automation - scheduled retraining - is the **least**
valuable thing to build here, and for one part of it actively harmful. The
reasoning below comes from defects measured during this workstream, not from
general practice.

## What already exists, and works

The project is not starting from nothing. `ml/src/cli.py` already **refuses to
continue** when taxonomy quality drops:

```
if coverage < config.taxonomy_min_coverage:
    raise ... "Improve taxonomy rules before building peers."
if review_metrics["accuracy"] < config.taxonomy_min_accuracy:
    raise ...
```

That is a real quality gate, enforced in code, with thresholds in config
(`taxonomy_min_coverage: 0.90`, `taxonomy_min_accuracy: 0.85`). It is the
pattern the rest of this proposal extends rather than replaces. The import side
is likewise already idempotent: run keys plus checksums mean a repeated import
cannot silently double-write.

## The decision: automate checking, not scheduling

### Why not scheduled retraining

1. **The data is a static snapshot.** Nothing changes between runs until someone
   collects new data. A nightly retrain over identical inputs produces identical
   models and burns review attention on notifications that mean nothing.

2. **Re-collection is not a refresh, it is a different population.** Measured on
   150 random snapshot products, 37.3% are already delisted, and of those,
   **0% had ever sold anything** against a 48.2% corpus base rate. Tiki delists
   products that do not sell. So a later collection is not the same catalogue
   with fresher numbers; it is the surviving subset, and survival is nearly the
   variable the model predicts. An automated retrain on each new collection
   would quietly shift what the model means, with no step where a human notices.
   **Retraining on new collections must stay a reviewed decision.**

3. **The quality ceiling is human-labelled, not compute-bound.** A full
   repo-config run measures taxonomy at 87.9% on the 199-row reviewed sample,
   and the blocker on measuring it better is a fresh 300-product holdout that
   two people must label (WS3.3). One already-reviewed row is marked incorrect
   with no corrected label, which this pipeline is forbidden to fill in. No
   amount of scheduling moves any of that.

### Why checking is worth building

Four defects were found in this workstream. Every one of them was found by a
person deciding to look, and every one of them is mechanically detectable:

| Defect found | What a check would have caught |
| --- | --- |
| One global conformal radius drove the lower bound to **0 for 84.9%** of products, so no underperformance could ever be flagged | `usable_lower_bound_share` below a floor |
| Coverage ranged **100% to 72.9%** across probability deciles against a 90% target | Per-stratum coverage deviating from target |
| `source_fallback` taxonomy accuracy was **2.0%** while overall accuracy passed its gate | Per-source accuracy, not just overall |
| `description` is a preview capped near 200 characters; **70.8%** of products share one value | Feature variance and value-ceiling checks |

The existing accuracy gate did not catch the third one because it is computed
**overall**. A third of the holdout being near-random was invisible behind an
average. That is the general shape of the problem: the pipeline reports means,
and defects hide in subgroups.

## Proposal

### 1. A `check` command, run after `score` and in CI (highest value)

Assertions over the run's own outputs, failing the run rather than warning:

- **Interval health**: `usable_lower_bound_share` above a floor; per-stratum
  lower-bound coverage within a tolerance of `prediction_coverage`; no stratum
  falling back to the global radius without saying so.
- **Taxonomy per source**: accuracy per `taxonomy_source` on the reviewed
  sample, with its own floor, so no single source can be near-random behind a
  passing average.
- **Feature sanity**: for each Model A feature, the share of products holding
  the modal value, and the share at the observed maximum. Either crossing a
  threshold means the field is capped or constant - exactly the description
  defect, detected without knowing to look for it.
- **Status distribution**: statuses whose count changed by more than a set
  share since the last accepted run, and statuses that are empty.
- **Recommendation health**: distinct `action` strings per rule. The 5-strings
  for-39,362-recommendations defect would have tripped this immediately.

All of these read artifacts the pipeline already writes. None needs new data.

### 2. A metric regression gate

`ml/reports/metrics/` already holds per-run metric JSON. Compare the new run
against the last accepted one and refuse to publish when a headline metric
drops beyond tolerance: Model A ROC-AUC, lower-bound coverage deviation,
taxonomy accuracy overall and per source, peer relevance proxy.

This is the gate that makes every other improvement safe to attempt. It is also
what would have made the `description_length` ablation unnecessary to run by
hand: dropping the feature costs 0.023 ROC-AUC, which a gate would have blocked.

### 3. Reproducibility before scheduling

Automation over a run nobody else can reproduce multiplies a problem. Three
concrete gaps, in order:

- **Dependencies are not pinned to a resolvable set.** `requirements.txt` uses
  ranges (`scikit-learn>=1.4,<2`), so two machines can fit different models from
  the same code. A lock file fixes this.
- **Undeclared dependencies exist.** `torch`, `sentence-transformers` and
  `transformers` were installed locally for the embedding measurements and
  appear in no requirements file. Any result involving them is currently
  unreproducible by anyone else. (The team chose the TF-IDF classifier, so this
  is a documentation debt rather than a deployment one.)
- **Input data lives outside the repo** at `AISC_DATA_ROOT`, with no checksum
  recorded in the run report. A run cannot currently prove which snapshot it
  read. Recording a manifest hash of the input files closes this.

### 4. CI, once 1-3 exist

`python -m unittest discover -s ml/tests` on every push is the obvious first
job, and it is cheap: 162 tests in about 8 seconds, no data outside the repo
needed. Add `check` on a committed fixture once it exists. Do **not** put a full
pipeline run in CI: it needs the external snapshot and several minutes of
training.

## Explicitly not proposed

| Not doing | Why |
| --- | --- |
| Nightly or weekly retraining | Static snapshot; identical inputs, identical outputs |
| Automatic retrain on new collection | Survivorship shift must be reviewed by a person |
| Automatic re-import to PostgreSQL | The database is shared and demoed from; a human should choose when it changes |
| Automated hyperparameter search | The limit is label quality and data collection, not tuning |
| Drift monitoring on live traffic | There is no live traffic; the system serves stored results |
| Auto-filling taxonomy review labels | Forbidden by `AGENTS.md` §3, and it would destroy the only independent measure of quality |

## Consequences

The pipeline stays manually triggered, which is correct for a snapshot-based
system. What changes is that a run can no longer pass while hiding a defect in a
subgroup, and a regression cannot be published silently. The cost is one new CLI
command, a comparison against stored metrics, a lock file, and one CI job.

### Update, 2026-11-19: scoring on demand is not scheduled retraining

`ml/src/serving/` now loads a frozen model version and scores a single product
on request, which is what "put the model on the web and press run" needs. It is
consistent with this decision rather than an exception to it: the bundle is
frozen at build time and `ProductScorer` fits nothing, so pressing run performs
inference and comparison, never learning. That is also what makes the answers
reproducible - two identical requests return the same status, interval and
recommendations, which an on-request fit could not promise.

The distinction matters for the service Mai will build: the endpoint may load a
bundle and score, and must not expose anything that trains. Rebuilding a bundle
stays a pipeline run that a person starts.

Ownership: the `check` command and the regression gate belong to the ML
workstream. CI configuration and the input manifest touch build and data
engineering, so they need Mai. Nothing here changes the data contract.

## Open question for the team

The thresholds in `check` are policy, not measurement. Reasonable starting
points from this snapshot: `usable_lower_bound_share >= 0.20` (currently 0.230),
per-stratum coverage within 5 pp of target (currently 1.45 pp mean absolute),
per-source taxonomy accuracy `>= 0.40` (currently `source_fallback` 0.62 after
the classifier, 0.02 before). Each needs agreeing before the gate can fail a
run rather than warn.
