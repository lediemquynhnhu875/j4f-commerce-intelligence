from __future__ import annotations

import json
import unittest

import numpy as np
import pandas as pd

from ml.src.config import PipelineConfig
from ml.src.scoring.status import score_products, status_labels


class ScoringTest(unittest.TestCase):
    def setUp(self) -> None:
        self.config = PipelineConfig(minimum_mean_peer_similarity=0.10)
        self.product = {
            "product_id": "sample", "product_type": "balo", "quantity_sold": 2, "price": 120,
            "peer_median_price": 100, "image_count": 2,
            "peer_median_image_count": 4, "has_video": "False",
            "peer_video_share": 0.6, "description_length": 50,
            "good_peer_video_share": 0.6, "good_peer_count": 8,
            "good_peer_video_known_count": 8, "good_peer_sales_threshold": 20,
            "peer_median_description_length": 300, "rating_average": 4.5,
            "review_count": 10, "peer_count": 25, "mean_peer_similarity": 0.5,
            "insufficient_data": "False", "peer_quality_reason": "",
            "baseline_median_sales": 10, "baseline_sold_rate": 0.7,
        }
        self.prediction = {
            "product_id": "sample", "sale_probability": 0.7,
            "conditional_sales": 20, "reference_sales": 14,
            "prediction_lower": 5, "prediction_upper": 30,
            "model_version": "test-model-a",
        }

    def score(self, product=None, prediction=None):
        return score_products(
            pd.DataFrame([{**self.product, **(product or {})}]),
            pd.DataFrame([{**self.prediction, **(prediction or {})}]),
            self.config,
        ).iloc[0]

    def test_all_six_statuses_and_boundary(self) -> None:
        cases = [
            ({}, {}, "positive_feedback_low_sales"),
            ({"rating_average": 3.0}, {}, "low_rating_low_sales"),
            ({"quantity_sold": 5}, {}, "performing_well"),
            ({"quantity_sold": 0}, {"sale_probability": 0.5}, "untapped_potential"),
            ({"quantity_sold": 0}, {"sale_probability": 0.49}, "difficult_to_sell"),
            ({"review_count": 9}, {}, "insufficient_data"),
        ]
        for product, prediction, expected in cases:
            with self.subTest(expected=expected):
                row = self.score(product, prediction)
                self.assertEqual(row["status"], expected)
                self.assertTrue(row["analysis_is_hypothesis"])
                self.assertTrue(row["status_explanation_vi"])

    def test_missing_prediction_does_not_use_baseline(self) -> None:
        row = self.score(prediction={"reference_sales": np.nan})
        self.assertEqual(row["status_reason"], "missing_reference_prediction")
        self.assertTrue(pd.isna(row["reference_sales"]))
        self.assertEqual(json.loads(row["recommendations"]), [])

    def test_unmatched_prediction_returns_insufficient_data(self) -> None:
        row = self.score(prediction={"product_id": "different-product"})
        self.assertEqual(row["status"], "insufficient_data")
        self.assertTrue(pd.isna(row["prediction_lower"]))

    def test_missing_observed_sales_is_not_zero_sales(self) -> None:
        row = self.score(product={"quantity_sold": np.nan})
        self.assertEqual(row["status_reason"], "missing_observed_sales")

    def test_insufficient_peers_clear_reference_and_actions(self) -> None:
        for updates in [{"peer_count": 14}, {"mean_peer_similarity": 0.09},
                        {"insufficient_data": "True"}]:
            with self.subTest(updates=updates):
                row = self.score(product=updates)
                self.assertEqual(row["status"], "insufficient_data")
                self.assertTrue(pd.isna(row["reference_sales"]))
                self.assertTrue(pd.isna(row["opportunity_score"]))
                self.assertEqual(json.loads(row["recommendations"]), [])

    def test_sparse_feedback_preserves_valid_reference(self) -> None:
        row = self.score(product={"review_count": 0})
        self.assertEqual(row["status_reason"], "insufficient_feedback_for_low_sales_interpretation")
        self.assertEqual(row["reference_sales"], 14)
        self.assertTrue(json.loads(row["recommendations"]))

    def test_action_rules_have_evidence_and_validation(self) -> None:
        row = self.score(product={"rating_average": 3.0})
        actions = json.loads(row["recommendations"])
        self.assertEqual(len(actions), 5)
        for action in actions:
            self.assertEqual(set(action), {"rule_id", "evidence", "hypothesis", "action", "validation_needed"})
            self.assertTrue(all(action.values()))
        evidence = json.loads(row["evidence"])
        video = next(item for item in evidence if item["metric"] == "has_video")
        self.assertIs(video["observed"], False)

    def test_recommendations_are_ranked_by_evidence_tier_then_gap(self) -> None:
        # Price is the only lever the what-if scenarios found the model responds
        # to, so it leads; the two the scenarios measured as inert come last,
        # whatever their gap. Within a tier, gap size decides: video 0.60 before
        # rating 0.25, description 0.76 before images 0.50.
        row = self.score(product={"rating_average": 3.0})
        order = [item["rule_id"] for item in json.loads(row["recommendations"])]
        self.assertEqual(order, [
            "review_price_positioning",
            "consider_product_video",
            "review_quality_feedback",
            "improve_product_description",
            "add_product_images",
        ])

    def test_an_unsupported_rule_never_leads_however_wide_its_gap(self) -> None:
        # No description at all is the widest gap the rules can report. It still
        # must not outrank a lever the data supports.
        row = self.score(product={"rating_average": 3.0, "description_length": 3})
        order = [item["rule_id"] for item in json.loads(row["recommendations"])]
        self.assertEqual(order[0], "review_price_positioning")
        self.assertEqual(order[-2:], ["improve_product_description", "add_product_images"])

    def test_unsupported_rules_say_so_in_validation_needed(self) -> None:
        row = self.score(product={"rating_average": 3.0})
        actions = {item["rule_id"]: item for item in json.loads(row["recommendations"])}
        for rule_id in ("add_product_images", "improve_product_description"):
            with self.subTest(rule=rule_id):
                self.assertIn("ch\u01b0a cho th\u1ea5y m\u1ed1i li\u00ean h\u1ec7",
                              actions[rule_id]["validation_needed"])
        # A supported or unmeasured rule carries no such caveat.
        self.assertNotIn("ch\u01b0a cho th\u1ea5y m\u1ed1i li\u00ean h\u1ec7",
                         actions["review_price_positioning"]["validation_needed"])

    def test_ranking_follows_the_gap_inside_a_tier(self) -> None:
        # Close the description gap: images then leads its own tier.
        row = self.score(product={"rating_average": 3.0, "description_length": 205})
        order = [item["rule_id"] for item in json.loads(row["recommendations"])]
        self.assertEqual(order[0], "review_price_positioning")
        self.assertLess(order.index("consider_product_video"),
                        order.index("add_product_images"))

    def test_untapped_potential_ranks_its_own_finding_first(self) -> None:
        row = self.score(product={"quantity_sold": 0, "rating_average": 3.0},
                         prediction={"sale_probability": 0.95})
        actions = json.loads(row["recommendations"])
        self.assertEqual(actions[0]["rule_id"], "review_visibility_and_stock")
        self.assertIn("95%", actions[0]["evidence"])
        self.assertIn("95%", actions[0]["action"])

    # improve_product_description is deliberately exempt: the snapshot's
    # description field is a preview capped near 200 characters, so the only
    # number available for it (a character shortfall against a peer median that
    # is capped the same way) would be misleading advice, not evidence.
    NUMBERLESS_ACTIONS = {"improve_product_description"}

    def test_every_action_carries_a_number_from_this_product(self) -> None:
        row = self.score(product={"rating_average": 3.0, "quantity_sold": 0},
                         prediction={"sale_probability": 0.7})
        actions = json.loads(row["recommendations"])
        self.assertEqual(len(actions), 6)
        for item in actions:
            if item["rule_id"] in self.NUMBERLESS_ACTIONS:
                continue
            with self.subTest(rule=item["rule_id"]):
                self.assertRegex(item["action"], r"\d",
                                 "a generic action string carries no product evidence")

    def test_description_action_quotes_no_character_target(self) -> None:
        # A character target derived from a capped field is advice the data
        # cannot support: reaching it would still leave a thin description.
        row = self.score(product={"description_length": 50})
        item = next(action for action in json.loads(row["recommendations"])
                    if action["rule_id"] == "improve_product_description")
        self.assertNotRegex(item["action"], r"\d")
        self.assertIn("ch\u1ea5t li\u1ec7u", item["action"])
        self.assertIn("ch\u01b0a \u0111o \u0111\u01b0\u1ee3c \u0111\u1ed9 d\u00e0i th\u1eadt", item["evidence"])
        self.assertIn("Thu l\u1ea1i m\u00f4 t\u1ea3 \u0111\u1ea7y \u0111\u1ee7", item["validation_needed"])

    def test_absent_description_is_named_as_absent(self) -> None:
        # The source writes a bare ellipsis where a product has no description,
        # so a length of 3 means "none", not "short".
        row = self.score(product={"description_length": 3})
        item = next(action for action in json.loads(row["recommendations"])
                    if action["rule_id"] == "improve_product_description")
        self.assertIn("ch\u01b0a c\u00f3 m\u00f4 t\u1ea3", item["evidence"])
        self.assertIn("Vi\u1ebft m\u00f4 t\u1ea3", item["action"])

    def test_description_rule_still_ranks_by_the_measured_gap(self) -> None:
        # Dropping the number from the text must not drop it from the ranking:
        # a product with no description still outranks one merely below it.
        empty = self.score(product={"description_length": 3})
        thin = self.score(product={"description_length": 120})
        position = lambda row: [item["rule_id"] for item in
                                json.loads(row["recommendations"])].index(
                                    "improve_product_description")
        self.assertLessEqual(position(empty), position(thin))

    def test_action_fits_the_improvement_action_title_column(self) -> None:
        # improvement_actions.title is varchar(255) and the backend schema caps
        # action at 255 characters, so an over-long string fails the import.
        row = self.score(
            product={"rating_average": 1.2, "review_count": 123_456,
                     "price": 999_999_999, "peer_median_price": 100_000_000,
                     "image_count": 0, "peer_median_image_count": 987,
                     "description_length": 0, "peer_median_description_length": 654_321,
                     "quantity_sold": 0, "good_peer_video_known_count": 1_234},
            prediction={"sale_probability": 0.999},
        )
        actions = json.loads(row["recommendations"])
        self.assertEqual(len(actions), 6)
        for item in actions:
            with self.subTest(rule=item["rule_id"]):
                self.assertLessEqual(len(item["action"]), 255)

    def test_ranking_is_deterministic_for_equal_gaps(self) -> None:
        # Image and video gaps are both 0.5 here; repeated scoring must not
        # reorder them, because consumers read the list order as the ranking.
        updates = {"image_count": 2, "peer_median_image_count": 4,
                   "good_peer_video_share": 0.5}
        first = [item["rule_id"] for item in json.loads(self.score(product=updates)["recommendations"])]
        for _ in range(3):
            repeat = [item["rule_id"] for item in json.loads(self.score(product=updates)["recommendations"])]
            self.assertEqual(first, repeat)

    def test_no_fabricated_video_or_nonfinite_evidence(self) -> None:
        row = self.score(product={"has_video": None, "peer_median_price": np.inf})
        actions = json.loads(row["recommendations"])
        self.assertFalse(any("video" in item["action"] for item in actions))
        self.assertNotIn("Infinity", row["evidence"])
        self.assertNotIn("NaN", row["evidence"])

    def test_performing_product_can_receive_quality_action(self) -> None:
        row = self.score(product={"quantity_sold": 20, "rating_average": 3.0})
        self.assertEqual(row["status"], "performing_well")
        self.assertTrue(any("Đọc đánh giá" in item["action"]
                            for item in json.loads(row["recommendations"])))

    def test_explicit_baseline_mode(self) -> None:
        row = score_products(pd.DataFrame([self.product]), None, self.config).iloc[0]
        self.assertEqual(row["model_version"], "peer-baseline-v1")
        self.assertEqual(row["reference_sales"], 10)

    def test_invalid_product_and_model_b_guardrail(self) -> None:
        row = self.score(product={"valid_for_model": "False"})
        self.assertEqual(row["status_reason"], "invalid_essential_data")
        row = self.score(prediction={"reference_sales_model_b": 1000,
                                     "prediction_lower_model_b": 900})
        self.assertEqual(row["reference_sales"], 14)
        self.assertEqual(row["status"], "positive_feedback_low_sales")

    def test_video_requires_good_peer_support_not_all_peer_share(self) -> None:
        for updates in [
            {"peer_video_share": 1.0, "good_peer_video_share": 0.1},
            {"good_peer_video_share": 1.0, "good_peer_video_known_count": 4},
            {"good_peer_video_share": np.nan},
        ]:
            with self.subTest(updates=updates):
                row = self.score(product=updates)
                actions = json.loads(row["recommendations"])
                self.assertFalse(any(item["rule_id"] == "consider_product_video" for item in actions))

    def test_out_of_scope_and_unresolved_have_no_sales_actions(self) -> None:
        for label in ["out_of_scope", "ambiguous", "unknown"]:
            with self.subTest(label=label):
                row = self.score(product={"product_type": label})
                self.assertEqual(row["status"], "insufficient_data")
                self.assertTrue(pd.isna(row["reference_sales"]))
                self.assertEqual(json.loads(row["recommendations"]), [])


class PeerP25LowSalesTest(unittest.TestCase):
    """Decision 0014: `low_sales_rule: peer_p25`."""

    def setUp(self) -> None:
        self.config = PipelineConfig(minimum_mean_peer_similarity=0.10, low_sales_rule="peer_p25")
        # Sells 2 against a peer median of 10 and a selling-peer P25 of 8:
        # below the median, below half of P25 (4), peer median >= 5, same price.
        self.product = {
            "product_id": "sample", "product_type": "balo", "quantity_sold": 2, "price": 100,
            "peer_median_price": 100, "peer_median_quantity_sold": 10,
            "selling_peer_sales_p25": 8, "selling_peer_count": 20,
            "rating_average": 4.5, "review_count": 50, "peer_count": 25,
            "mean_peer_similarity": 0.5, "insufficient_data": "False", "peer_quality_reason": "",
            "baseline_median_sales": 10, "baseline_sold_rate": 0.7,
        }
        self.prediction = {
            "product_id": "sample", "sale_probability": 0.7, "conditional_sales": 20,
            "reference_sales": 14, "prediction_lower": 5, "prediction_upper": 30,
            "model_version": "test-model-a",
        }

    def score(self, product=None, prediction=None, config=None):
        return score_products(
            pd.DataFrame([{**self.product, **(product or {})}]),
            pd.DataFrame([{**self.prediction, **(prediction or {})}]),
            config or self.config,
        ).iloc[0]

    def test_flags_a_product_well_below_its_selling_peers(self) -> None:
        row = self.score()
        self.assertEqual(row["status"], "below_peer_sales")
        self.assertEqual(row["status_reason"], "sales_below_selling_peer_reference")
        self.assertEqual(row["status_label_vi"], "Bán thấp hơn sản phẩm tương tự")
        self.assertTrue(row["status_explanation_vi"])
        self.assertEqual(row["scoring_rules_version"], "rule-based-v3-peer-p25")

    def test_each_condition_withholds_the_flag(self) -> None:
        cases = {
            "at half of P25": {"quantity_sold": 4},
            "at the peer median": {"quantity_sold": 3, "peer_median_quantity_sold": 3},
            "peer median below five": {"quantity_sold": 1, "peer_median_quantity_sold": 4},
            "selling-peer P25 below five": {"quantity_sold": 1, "selling_peer_sales_p25": 4.9},
            "no selling peers": {"selling_peer_sales_p25": None, "selling_peer_count": 0},
            "no peer median": {"peer_median_quantity_sold": None},
        }
        for name, product in cases.items():
            with self.subTest(name):
                row = self.score(product)
                self.assertEqual(row["status"], "performing_well")
                self.assertEqual(row["status_reason"], "sales_not_below_peer_reference")

    def test_other_price_segment_gets_no_verdict(self) -> None:
        # Peer median price 100 and a band of 3: comparable from 33.33 to 300.
        for price in (33, 301, None):
            with self.subTest(price=price):
                row = self.score({"price": price})
                self.assertEqual(row["status"], "insufficient_data")
                self.assertEqual(row["status_reason"], "peer_price_segment_mismatch")
        for price in (34, 300):
            with self.subTest(price=price):
                self.assertEqual(self.score({"price": price})["status"], "below_peer_sales")

    def test_reviews_do_not_split_the_status(self) -> None:
        for reviews, rating in ((50, 4.8), (50, 2.0), (0, None)):
            with self.subTest(reviews=reviews, rating=rating):
                row = self.score({"review_count": reviews, "rating_average": rating})
                self.assertEqual(row["status"], "below_peer_sales")

    def test_zero_sales_and_peer_quality_paths_are_unchanged(self) -> None:
        self.assertEqual(self.score({"quantity_sold": 0}, {"sale_probability": 0.5})["status"],
                         "untapped_potential")
        self.assertEqual(self.score({"quantity_sold": 0}, {"sale_probability": 0.49})["status"],
                         "difficult_to_sell")
        row = self.score({"peer_count": 3})
        self.assertEqual((row["status"], row["status_reason"]),
                         ("insufficient_data", "peer_count_below_minimum"))

    def test_the_lower_bound_is_not_read(self) -> None:
        # Sales above the lower bound, still flagged; far below it, still not.
        self.assertEqual(self.score(prediction={"prediction_lower": 1})["status"], "below_peer_sales")
        self.assertEqual(self.score({"quantity_sold": 9}, {"prediction_lower": 12})["status"],
                         "performing_well")

    def test_evidence_carries_peer_sales_only_under_this_rule(self) -> None:
        evidence = json.loads(self.score()["evidence"])
        peer_sales = [item for item in evidence if item["metric"] == "peer_sales"]
        self.assertEqual(peer_sales, [{
            "metric": "peer_sales", "observed": 2.0, "peer_median": 10.0,
            "selling_peer_sales_p25": 8.0, "selling_peer_count": 20.0,
        }])
        default = self.score(config=PipelineConfig(minimum_mean_peer_similarity=0.10))
        self.assertNotIn("peer_sales", [item["metric"] for item in json.loads(default["evidence"])])
        self.assertEqual(default["scoring_rules_version"], "rule-based-v2-good-peer-video")

    def test_status_labels_follow_the_rule(self) -> None:
        self.assertEqual(set(status_labels(self.config)), {
            "below_peer_sales", "performing_well", "untapped_potential",
            "difficult_to_sell", "insufficient_data",
        })
        self.assertEqual(len(status_labels(PipelineConfig())), 6)

    def test_unknown_rule_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            self.score(config=PipelineConfig(low_sales_rule="p25"))


if __name__ == "__main__":
    unittest.main()
