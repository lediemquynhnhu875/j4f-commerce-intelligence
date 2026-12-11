# 0014 Peer-P25 low-sales status

Date 2026-12-10 (Asia/Saigon).
Owner Như (data science/ML), Claude Code-assisted. Affected owners: Mai
(backend, database), Huy (frontend), Nhung (reports, demo).
Status: enabled in `ml/config/pipeline.yml` (`low_sales_rule: peer_p25`) on
2026-12-10, together with database, backend and frontend support. At the
requesting contributor's instruction, the database, backend and frontend parts
were done in the same branch instead of by Mai and Huy. Merged as PR #33 and
live on the web since 2026-12-10.

## Context

The deployed rule flags a product that has sold as low only when its sales fall
below the conformal lower bound, then splits it by review feedback into
`positive_feedback_low_sales` or `low_rating_low_sales`. On the 41,576-product
snapshot both statuses hold 0 products:

- The lower bound is 0 for 84.9% of products (23.6% usable after the Mondrian
  fix), so most products can never be flagged.
- The feedback split needs at least 10 reviews, but reviews accumulate with
  sales (Spearman 0.815). Products selling below their peers almost never have
  10 reviews.

The 2026-12-05 mentor review suggested a hybrid of the Mondrian bound and the
25th percentile of the peer group, with review feedback treated separately: too
few reviews means too little customer information, not a negative signal.

A plain peer-group P25 does not work either. More than half of the snapshot has
never sold, so the peer P25 is 0 for 88.0% of products, and only 0.7% of
products with peers have sold yet fall below it.

## Evidence

The rule was developed and measured in three manually reviewed rounds of 50
randomly sampled flagged products each. One reviewer (Như) labelled whether the
flag was reasonable, following a written guide. Files are kept outside Git in
`data/processed/review_queues/` (`HUONG_DAN.md`, three CSV files).

| Round | Rule | Precision (95% Wilson CI) | Unbiased |
| --- | --- | --- | --- |
| 1 | Mondrian bound where usable; otherwise below half of selling-peer P25 (P25 >= 5) | 40% (28-55%) | Yes |
| 2 | Round 1 plus sales below the median of all peers | 64% (50-76%) | Yes |
| 2, re-measured | Round 2 rule, Mondrian dropped, peer median >= 5, price band | 90% (75-97%) | **No**, tuned on round 2 |
| 3 | Final rule (below) | **64% (50-76%)** | Yes |

Findings that shaped the rule:

- Comparing only against selling peers flags products that out-sell most of
  their group. All 19 round-1 flags at or above the whole-group median were
  wrong; adding the median condition raised precision from 40% to 64%.
- The Mondrian bound flagged 4 of 11 correctly over rounds 1-2. Its flags were
  mostly 1 order against a bound of 1.0-2.3.
- Every flagged product in the snapshot has fewer than 10 reviews, so the
  feedback split stays empty under any low-sales definition tested.
- The extra conditions added after round 2 did not raise precision on a fresh
  sample (64% in both rounds 2 and 3). They are kept because they make the rule
  simpler (one method instead of two) and remove the price-segment errors seen
  in round 2. Remaining round-3 errors are small gaps (10), wrong peer groups
  (6) and price segments (2). Wrong peer groups come from taxonomy and
  retrieval, not from the thresholds.

## Decision

Under `low_sales_rule: peer_p25`, a product with sales > 0 and a valid peer
group is `below_peer_sales` when all of the following hold:

1. The 25th percentile of sales among peers that sold at least once
   (`selling_peer_sales_p25`) is at least 5 orders.
2. Sales are below half of that P25.
3. The median sales of all retrieved peers (`peer_median_quantity_sold`) is at
   least 5 orders.
4. Sales are below that median.
5. The price is within 1/3 to 3 times the peer median price.

If conditions 1-4 hold but 5 does not, the status is `insufficient_data` with
reason `peer_price_segment_mismatch`: the product looks low, but its peers sit
in another price segment, so no verdict is given. Otherwise the product is
`performing_well` with reason `sales_not_below_peer_reference`.

Other paths are unchanged: zero sales still yields `untapped_potential` or
`difficult_to_sell`, and peer-quality or missing-input failures still yield
`insufficient_data`.

- Reviews do not affect the low-sales status. Rating and review count stay in
  the evidence for display as a separate feedback axis.
- The Mondrian lower bound is still computed and reported in
  `prediction_lower`, but it does not drive any status under this rule.
- Thresholds are fixed at the reviewed values. Changing them requires a new
  review round on products not reviewed before, not re-measuring the reviewed
  rounds.
- Present the result as about two thirds of flags (64%, 95% CI 50-76%) judged
  reasonable by a reviewer on an independent sample, and describe the flag as a
  hint to review, not a conclusion.

On the snapshot the rule yields 441 `below_peer_sales` (1.1% of products, 2.4%
of products that sold) and 62 `peer_price_segment_mismatch`, against 0
low-sales products under the deployed rule.

## Consequences

- **`PipelineConfig` still defaults to `lower_bound`**, so a bundle whose
  `pipeline.yml` omits the key keeps the earlier rule. The repository
  `pipeline.yml` sets `peer_p25`.
- Support for `below_peer_sales`:
  - `backend/db/migrations/009_below_peer_sales_status.sql` admits it in
    `product_analyses_status_check`.
  - `mlStatuses` (`backend/src/server/ml-sample.ts`), the notification
    low-sales list and `backend/scripts/prepare-ml-import.py` accept it.
  - The frontend has its label, colour, quick filter, `peer_sales` evidence
    row and the `peer_price_segment_mismatch` explanation.
  - `/v1/infer` returns `selling_peer_count` and `selling_peer_sales_p25` in
    `comparison`.
- Deployment order matters:
  1. Migration 009 on Neon.
  2. Backend, frontend and serving code.
  3. A serving archive whose `pipeline.yml` sets `peer_p25`.

  Older serving code rejects the unknown `low_sales_rule` key, and an older
  database rejects the status.
- Stored analyses keep their earlier status until a product is re-analysed or
  a new import run is made.
- `positive_feedback_low_sales` and `low_rating_low_sales` stay valid stored
  values for existing analyses. The new rule never emits them.
- With the rule disabled, scoring output is unchanged: statuses and reasons
  reproduce the stored snapshot for all 41,576 products, and evidence carries no
  new entry. Peer feature tables gain two columns, `selling_peer_count` and
  `selling_peer_sales_p25`, under either rule.
- The retraining output gate compares status shares and will report the switch
  as a large shift. That is expected once and must be accepted manually.
- Limits: one reviewer; 50 products per round, so the interval is wide;
  thresholds were developed on the same snapshot; the snapshot has no time
  dimension, so low sales may reflect a recent listing (`date_created` is still
  unverified).

See the [data contract](../rules/data-contracts.md#peer-p25-low-sales-rule-decision-0014).
