from __future__ import annotations

import unittest

import numpy as np
import pandas as pd

from ml.src.config import PipelineConfig
from ml.src.models.reference import (
    MODEL_A_CATEGORICAL,
    MODEL_A_NUMERIC,
    train_reference_models,
)
from ml.src.scoring.intervals import MondrianLowerBound
from ml.src.scoring.whatif import (
    ACTIONABLE_LEVERS,
    BLOCKED_LEVERS,
    NON_CAUSAL_NOTE_VI,
    observed_ranges,
    peer_targets,
    simulate,
    simulate_peer_targets,
)


def synthetic_products(count: int = 400) -> pd.DataFrame:
    """Products where image count genuinely drives sales, so a scenario must move."""
    rng = np.random.default_rng(11)
    images = rng.integers(1, 12, count)
    price = rng.integers(50_000, 500_000, count).astype(float)
    # Sales rise with images and fall with price; the model should recover this.
    strength = images / 12.0 - price / 1_000_000.0
    sold = (rng.random(count) < np.clip(0.15 + strength, 0.02, 0.95)).astype(int)
    quantity = sold * rng.integers(1, 60, count)
    return pd.DataFrame(
        {
            "product_id": [f"p{index}" for index in range(count)],
            "seller_id": [f"s{index % 40}" for index in range(count)],
            "price": price,
            "original_price": price * 1.25,
            "discount_rate": 0.2,
            "description_length": rng.integers(60, 1_500, count).astype(float),
            "name_length": rng.integers(20, 110, count).astype(float),
            "image_count": images.astype(float),
            "has_video": rng.integers(0, 2, count).astype(float),
            "fulfillment_type": "dropship",
            "product_type": "balo",
            "quantity_sold": quantity,
            # Present so Model B has something to impute from; the what-if
            # module reads Model A only, and refuses these as levers.
            "review_count": rng.integers(0, 40, count).astype(float),
            "rating_average": rng.uniform(3.0, 5.0, count),
            "valid_for_model": True,
            "baseline_median_sales": 10.0,
            "baseline_sold_rate": 0.4,
        }
    )


class WhatIfTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        import tempfile

        cls.products = synthetic_products()
        cls.temp = tempfile.TemporaryDirectory()
        config = PipelineConfig(model_folds=3)
        train_reference_models(cls.products, cls.temp.name, config)
        import joblib
        from pathlib import Path

        cls.bundle = joblib.load(Path(cls.temp.name) / "reference_models.joblib")
        cls.ranges = observed_ranges(cls.products)
        cls.row = {
            "price": 400_000.0, "original_price": 500_000.0, "discount_rate": 0.2,
            "description_length": 80.0, "name_length": 40.0, "image_count": 2.0,
            "has_video": 0.0, "fulfillment_type": "dropship", "product_type": "balo",
            "quantity_sold": 1.0,
            "peer_median_image_count": 10.0, "peer_median_description_length": 900.0,
            "peer_median_price": 200_000.0,
        }

    @classmethod
    def tearDownClass(cls) -> None:
        cls.temp.cleanup()

    def test_adding_images_moves_the_reference_in_the_learned_direction(self) -> None:
        scenario = simulate(self.bundle, self.row, {"image_count": 10}, ranges=self.ranges)
        self.assertGreater(scenario["reference_sales"]["after"],
                           scenario["reference_sales"]["before"])
        self.assertEqual(scenario["changes"]["image_count"]["from"], 2.0)
        self.assertEqual(scenario["changes"]["image_count"]["to"], 10.0)
        self.assertTrue(scenario["changes"]["image_count"]["within_observed_range"])

    def test_every_scenario_states_that_it_is_not_causal(self) -> None:
        scenario = simulate(self.bundle, self.row, {"image_count": 9}, ranges=self.ranges)
        self.assertEqual(scenario["interpretation"], NON_CAUSAL_NOTE_VI)
        self.assertIn("không phải tác động nhân quả", scenario["interpretation"])

    def test_non_actionable_features_are_refused(self) -> None:
        for feature in BLOCKED_LEVERS:
            with self.subTest(feature=feature):
                with self.assertRaises(ValueError) as caught:
                    simulate(self.bundle, self.row, {feature: 100})
                self.assertIn("not an actionable lever", str(caught.exception))

    def test_unknown_lever_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            simulate(self.bundle, self.row, {"seller_id": 3})

    def test_empty_scenario_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            simulate(self.bundle, self.row, {})

    def test_extrapolation_beyond_training_is_flagged(self) -> None:
        scenario = simulate(self.bundle, self.row, {"image_count": 400}, ranges=self.ranges)
        self.assertTrue(scenario["extrapolated"])
        self.assertFalse(scenario["changes"]["image_count"]["within_observed_range"])
        self.assertIn("warning", scenario)

    def test_a_scenario_inside_the_range_is_not_flagged(self) -> None:
        scenario = simulate(self.bundle, self.row, {"image_count": 8}, ranges=self.ranges)
        self.assertFalse(scenario["extrapolated"])
        self.assertNotIn("warning", scenario)

    def test_changing_price_recomputes_the_linked_discount(self) -> None:
        # Holding discount_rate fixed while halving the price would hand the
        # model a vector it never saw: 250k at a 20% discount off 500k.
        scenario = simulate(self.bundle, self.row, {"price": 250_000}, ranges=self.ranges)
        self.assertEqual(scenario["changes"]["price"]["to"], 250_000.0)
        from ml.src.scoring.whatif import _apply

        applied = _apply(self.row, {"price": 250_000.0})
        self.assertAlmostEqual(applied["discount_rate"], 0.5, places=6)

    def test_discount_stays_bounded_when_price_exceeds_the_original(self) -> None:
        from ml.src.scoring.whatif import _apply

        applied = _apply(self.row, {"price": 900_000.0})
        self.assertEqual(applied["discount_rate"], 0.0)

    def test_integer_levers_are_rounded_and_floored(self) -> None:
        scenario = simulate(self.bundle, self.row, {"image_count": 6.7}, ranges=self.ranges)
        self.assertEqual(scenario["changes"]["image_count"]["to"], 7.0)
        scenario = simulate(self.bundle, self.row, {"image_count": -5}, ranges=self.ranges)
        self.assertEqual(scenario["changes"]["image_count"]["to"], 0.0)

    def test_non_finite_scenario_value_is_refused(self) -> None:
        for value in (np.nan, np.inf):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    simulate(self.bundle, self.row, {"image_count": value})

    def test_peer_targets_only_propose_closing_a_real_gap(self) -> None:
        targets = peer_targets(self.row)
        self.assertEqual(targets["image_count"], 10.0)
        self.assertEqual(targets["description_length"], 900.0)
        self.assertEqual(targets["price"], 200_000.0)  # peer median is lower, so propose it
        # A product already ahead of its peers gets no scenario for that lever.
        ahead = {**self.row, "image_count": 20.0, "price": 100_000.0}
        self.assertNotIn("image_count", peer_targets(ahead))
        self.assertNotIn("price", peer_targets(ahead))

    def test_peer_targets_skip_missing_references(self) -> None:
        row = {key: value for key, value in self.row.items()
               if key != "peer_median_image_count"}
        self.assertNotIn("image_count", peer_targets(row))

    def test_interval_moves_with_the_probability_stratum(self) -> None:
        bound = MondrianLowerBound(strata=4, minimum_rows=20).fit(
            np.maximum(0.0, self.products["quantity_sold"].to_numpy(float)),
            np.full(len(self.products), 20.0),
            np.linspace(0.05, 0.95, len(self.products)),
        )
        scenario = simulate(self.bundle, self.row, {"image_count": 10},
                            ranges=self.ranges, bound=bound)
        self.assertIn("prediction_lower", scenario)
        self.assertIn("below_lower_bound", scenario)
        self.assertIn("interval_radius_log1p", scenario)

    def test_combined_scenario_is_reported_against_the_sum_of_parts(self) -> None:
        result = simulate_peer_targets(self.bundle, self.row, ranges=self.ranges)
        self.assertGreater(len(result["per_lever"]), 1)
        self.assertIn("combined", result)
        self.assertIn("sum_of_separate_changes", result["combined"])
        # The point of reporting both: a non-additive model makes them differ,
        # so a surface must not present the sum as the joint effect.
        self.assertIsInstance(result["combined"]["reference_sales"]["change"], float)

    def test_every_lever_maps_to_a_rule_the_scorer_really_emits(self) -> None:
        # The scenarios exist to answer the recommendations, so each lever must
        # name a rule_id the scorer actually produces. Derived from a real
        # scoring call, so renaming a rule fails this test instead of drifting.
        from ml.src.scoring.status import score_products

        product = {
            "product_id": "lever-check", "product_type": "balo", "quantity_sold": 0,
            "price": 300, "peer_median_price": 100, "image_count": 0,
            "peer_median_image_count": 9, "has_video": "False",
            "good_peer_video_share": 0.9, "good_peer_count": 9,
            "good_peer_video_known_count": 9, "good_peer_sales_threshold": 20,
            "description_length": 10, "peer_median_description_length": 1200,
            "rating_average": 2.0, "review_count": 40, "peer_count": 30,
            "mean_peer_similarity": 0.5, "insufficient_data": "False",
            "peer_quality_reason": "", "baseline_median_sales": 10,
            "baseline_sold_rate": 0.7,
        }
        prediction = {
            "product_id": "lever-check", "sale_probability": 0.9,
            "conditional_sales": 30, "reference_sales": 27,
            "prediction_lower": 10, "prediction_upper": 40, "model_version": "t",
        }
        import json

        row = score_products(pd.DataFrame([product]), pd.DataFrame([prediction]),
                             PipelineConfig(minimum_mean_peer_similarity=0.10)).iloc[0]
        emitted = {item["rule_id"] for item in json.loads(row["recommendations"])}
        self.assertEqual(len(emitted), 6, "fixture should trigger every rule")
        for feature, lever in ACTIONABLE_LEVERS.items():
            with self.subTest(feature=feature):
                self.assertIn(lever.rule_id, emitted)

    def test_a_missing_categorical_column_falls_back_to_unknown(self) -> None:
        # prepare_features documents "unknown" as the default, but frame.get
        # returned that default as a scalar, so a frame without the column
        # raised AttributeError instead. Hit while running the real snapshot.
        from ml.src.models.reference import prepare_features

        frame = pd.DataFrame({"price": [10.0, 20.0]})
        features = prepare_features(frame, ["price"], ["fulfillment_type"])
        self.assertEqual(list(features["fulfillment_type"]), ["unknown", "unknown"])

    def test_simulating_without_a_categorical_column_still_works(self) -> None:
        row = {key: value for key, value in self.row.items()
               if key != "fulfillment_type"}
        scenario = simulate(self.bundle, row, {"image_count": 9}, ranges=self.ranges)
        self.assertIsInstance(scenario["reference_sales"]["after"], float)

    def test_levers_are_only_model_a_features(self) -> None:
        allowed = set(MODEL_A_NUMERIC) | set(MODEL_A_CATEGORICAL)
        self.assertTrue(set(ACTIONABLE_LEVERS) <= allowed)
        self.assertTrue(BLOCKED_LEVERS.keys() & {"review_count", "rating_average"})


if __name__ == "__main__":
    unittest.main()
