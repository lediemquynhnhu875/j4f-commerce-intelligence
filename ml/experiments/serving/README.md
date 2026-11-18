# Serving verification

Measurement scripts for `ml/src/serving/`. Not imported by `ml/src/`.

## Inputs

A completed pipeline run plus the bundle built from it:

```bash
export AISC_DATA_ROOT="$HOME/Desktop/COMPETITION/AISC 2026"
python -m ml.src.cli prepare --raw-dir "$AISC_DATA_ROOT/data/raw" --processed-dir <run>/processed
# fill and validate the taxonomy review sample, then
python -m ml.src.cli peers --processed-dir <run>/processed
python -m ml.src.cli train --processed-dir <run>/processed
python -m ml.src.cli score --processed-dir <run>/processed
python -m ml.src.cli build-serving-bundle --processed-dir <run>/processed
```

## `verify_serving.py`

Asks whether scoring one product at a time agrees with the batch pipeline, and
reports where it cannot.

```bash
python ml/experiments/serving/verify_serving.py --processed-dir <run>/processed --sample 150
```

Result on the six-file snapshot, 150 randomly sampled products,
`model_version: j4f-20261118T184812Z`:

| Question | Result |
| --- | --- |
| Same retrieved peer group | 149 / 150 (99.3%) |
| Same status, given the pipeline's stored prediction | 150 / 150 |
| Same status reason | 150 / 150 |
| Identical recommendation list | 150 / 150 |
| Peer medians (price, sales, images, description length) | exact for every product |

Two inputs differ by construction, and the script measures both rather than
asserting they are equal:

| Difference | Why | Measured |
| --- | --- | --- |
| Prediction | The pipeline stores out-of-fold figures; serving uses the final estimators, because an unseen product has no out-of-fold alternative | median \|gap\| 0.376 units; the final models predict *higher* for only 43.3% of products, so this is not a uniform optimism |
| `baseline_sold_rate` | The pipeline removes the product from its own baseline group; a served product is not a member, so nothing is removed | median 0.0038, maximum 0.205 |
| `baseline_median_sales` | same | unchanged for 90.7%, maximum gap 4.0 |

`mean_peer_similarity`, `peer_video_share` and `good_peer_video_share` differ
only below 1e-4, which is float accumulation order, not a different peer set.

## What this does not establish

The agreement above is between two implementations of the same rules on the
same snapshot. It says nothing about whether the rules are right, and nothing
about accuracy on products collected later - 37.3% of sampled snapshot products
are already delisted and none of them had ever sold, so a later collection is a
different population. See `docs/decisions/0005-model-automation.md`.
