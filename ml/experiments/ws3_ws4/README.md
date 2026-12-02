# WS3 / WS4 experiment scripts

Throwaway measurement scripts kept so the numbers in
`docs/verification/ws3-ws4-findings.md` can be re-derived. **Not production
code**: nothing here is imported by `ml/src/`, there are no tests, and the
output is printed to the terminal rather than written to a contract. Logic worth
keeping has already been moved to `ml/src/scoring/intervals.py`.

## Running them

The inputs are the completed v2 run and the review queues, which live in the
separate AISC working checkout, not in this repository. Point `AISC_DATA_ROOT`
at it:

```bash
export AISC_DATA_ROOT="$HOME/Desktop/COMPETITION/AISC 2026"
mkdir -p tmp/ws/out                     # or set WS_OUT elsewhere
python ml/experiments/ws3_ws4/tax_baseline.py
```

Scripts expect to be run from the repository root. `WS_OUT` (default
`tmp/ws/out`, gitignored) holds intermediate files; `label_inventory.py` writes
`human_labels.csv`, which several of the taxonomy scripts then read, so run it
first.

## What each one measured

| Script | Question it answers |
| --- | --- |
| `diag_interval.py` | How wide is the published conformal interval, and how many lower bounds collapse to zero? |
| `exp_onesided.py` | Does calibrating the signed shortfall instead of the absolute residual help? |
| `exp_mondrian.py` | Does stratifying the radius by predicted-sale-probability decile restore conditional coverage? |
| `rescore.py` | How many products change status under the new bound? |
| `diag_reviews.py` | Why are `positive_feedback_low_sales` and `low_rating_low_sales` empty? |
| `exp_feedback.py` | Does lowering the review threshold fill them? |
| `label_inventory.py` | How much human-labelled taxonomy supervision exists, and how is it distributed? |
| `tax_baseline.py` | Rule accuracy on the 300-row holdout, per label source. |
| `tax_classifier.py` | TF-IDF + LinearSVC against the rules; weak supervision vs human labels. |
| `tax_hybrid.py` | Keeping rules where strong, classifier where weak; confidence gate. |
| `tax_merge.py` | Does merging rare labels (WS3.1) improve accuracy? |
| `ws32_embed_classifier.py` | `multilingual-e5-small` embeddings + logistic regression against TF-IDF. |
| `ws32_ensemble.py` | Soft-voting the two classifiers, with an embedding cache for re-runs. |
| `ws34_peer_embed.py` | Do embeddings separate relevant from irrelevant peer pairs better than TF-IDF? |

## Dependencies

The taxonomy and interval scripts need only the project's existing
`numpy` / `pandas` / `scikit-learn`. `ws32_embed_classifier.py`,
`ws32_ensemble.py` and `ws34_peer_embed.py` additionally need `torch`,
`sentence-transformers` and `transformers`, which are **not** declared in any
requirements file — they were installed locally for these measurements only. See
the dependency note at the end of the findings document.

## Guardrail

The 300-row independent holdout is used for **evaluation only**. No script
writes to it, feeds its human labels into training data, or tunes the taxonomy
rules against it, per `AGENTS.md` §3.
