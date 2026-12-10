-- Decision 0014: the peer-P25 low-sales rule emits ml_v2 status 'below_peer_sales'.
-- Additive only: every existing legacy_v1 and ml_v2 value stays valid, so rows
-- scored under the earlier rule remain as they are.
ALTER TABLE product_analyses DROP CONSTRAINT product_analyses_status_check;
ALTER TABLE product_analyses ADD CONSTRAINT product_analyses_status_check CHECK (
 (status_schema_version='legacy_v1' AND status IN (
 'positive_feedback_below_reference','low_rating_below_reference','at_or_above_reference',
 'zero_sales_needs_investigation','zero_sales_no_priority_signal','below_reference_insufficient_reviews',
 'monitor_gap','undecided','insufficient_basis')) OR
 (status_schema_version='ml_v2' AND status IN (
 'positive_feedback_low_sales','low_rating_low_sales','below_peer_sales','performing_well',
 'untapped_potential','difficult_to_sell','insufficient_data'))
);
