from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.src.config import PipelineConfig
from ml.src.models.reference import train_reference_models
from ml.src.peers.build import build_peer_features
from ml.src.scoring.status import score_products
from ml.src.serving.bundle import (
    SERVING_BUNDLE_FILE,
    ServingBundle,
    assign_quartile,
    build_serving_bundle,
    load_serving_bundle,
    save_serving_bundle,
)
from ml.src.serving.scorer import ProductScorer, derive_fields
from ml.src.taxonomy.classifier import TaxonomyClassifier


def source_products(count: int = 90) -> pd.DataFrame:
    """A corpus with two product types, several sellers, and mixed sales."""
    rows = []
    for index in range(count):
        is_bag = index % 2 == 0
        sales = 0 if index % 3 == 0 else (index % 11) + 1
        rows.append({
            "product_id": f"p{index:03d}",
            "product_name": (f"Balo du lich chong nuoc mau {index}" if is_bag
                             else f"Giay the thao nu nhe mau {index}"),
            "description": (("Balo nhieu ngan chat lieu polyester di hoc di lam " * 3)
                            if is_bag else
                            ("Giay the thao nu de em thoang khi di bo hang ngay " * 3)),
            "seller_id": f"s{index % 9}",
            "brand": "OEM",
            "category_raw": "Balo" if is_bag else "Giay nu",
            "fulfillment_type": "dropship" if index % 4 else "tiki_delivery",
            "price": 150_000 + index * 2_000,
            "original_price": 250_000 + index * 2_000,
            "discount_rate": 0.2,
            "rating_average": 4.5,
            "review_count": 12 if sales else 0,
            "quantity_sold": sales,
            "has_video": bool(index % 2),
            "image_count": (index % 3) + 1,
            "name_length": 30,
            "description_length": 150,
            "data_quality_issue": "none",
            "valid_for_model": True,
            "product_type": "balo" if is_bag else "giày nữ",
            "taxonomy_match": "name_rule",
            "taxonomy_source": "name_rule",
            "source_file": "test.csv",
            "date_created_raw": "738076",
        })
    frame = pd.DataFrame(rows)
    frame["name_length"] = frame["product_name"].str.len()
    frame["description_length"] = frame["description"].str.len()
    return frame


def new_product() -> dict:
    return {
        "product_id": "candidate-1",
        "product_name": "Balo du lich chong nuoc ngan laptop",
        "description": "Balo nhieu ngan chat lieu polyester di hoc di lam " * 3,
        "seller_id": "s-new",
        "category_raw": "Balo",
        "fulfillment_type": "dropship",
        "price": 200_000,
        "original_price": 260_000,
        "rating_average": 4.4,
        "review_count": 8,
        "quantity_sold": 2,
        "has_video": False,
        "image_count": 2,
    }


class DeriveFieldsTest(unittest.TestCase):
    def test_lengths_come_from_the_text(self) -> None:
        result = derive_fields({"product_name": "abc", "description": "xyzw"})
        self.assertEqual(result["name_length"], 3)
        self.assertEqual(result["description_length"], 4)

    def test_discount_is_inferred_from_the_two_prices(self) -> None:
        result = derive_fields({"price": 80, "original_price": 100})
        self.assertAlmostEqual(result["discount_rate"], 0.2)

    def test_a_percentage_discount_is_divided_by_a_hundred(self) -> None:
        # The cleaner accepts "20" meaning 20%; serving must read it the same
        # way or the model receives a feature on a different scale.
        self.assertAlmostEqual(derive_fields({"discount_rate": 20})["discount_rate"], 0.2)

    def test_a_given_discount_wins_over_the_inferred_one(self) -> None:
        result = derive_fields({"discount_rate": 0.5, "price": 80, "original_price": 100})
        self.assertAlmostEqual(result["discount_rate"], 0.5)

    def test_discount_is_clipped_to_the_unit_interval(self) -> None:
        self.assertEqual(derive_fields({"discount_rate": -3})["discount_rate"], 0.0)

    def test_any_discount_above_one_is_read_as_a_percentage(self) -> None:
        # Matching ml/src/data/clean.py exactly, including the case where that
        # reading is arguably wrong: 350 becomes 3.5 and then clips to 1.0, and
        # 3.5 becomes 0.035 rather than clipping to 1.0. Serving must not
        # "improve" on the cleaner, or the model would see a different scale
        # from the one it was trained on.
        self.assertAlmostEqual(derive_fields({"discount_rate": 3.5})["discount_rate"], 0.035)
        self.assertAlmostEqual(derive_fields({"discount_rate": 350})["discount_rate"], 1.0)

    def test_rating_is_clipped_to_five(self) -> None:
        self.assertEqual(derive_fields({"rating_average": 9})["rating_average"], 5.0)

    def test_counts_are_non_negative_integers(self) -> None:
        result = derive_fields({"review_count": -4, "quantity_sold": 2.6, "image_count": None})
        self.assertEqual(result["review_count"], 0)
        self.assertEqual(result["quantity_sold"], 3)
        self.assertEqual(result["image_count"], 0)

    def test_video_accepts_text_and_stays_unknown_when_absent(self) -> None:
        self.assertIs(derive_fields({"has_video": "True"})["has_video"], True)
        self.assertIs(derive_fields({"has_video": "no"})["has_video"], False)
        self.assertIsNone(derive_fields({})["has_video"])

    def test_missing_identity_fields_get_explicit_defaults(self) -> None:
        result = derive_fields({})
        self.assertEqual(result["seller_id"], "unknown")
        self.assertEqual(result["fulfillment_type"], "unknown")
        self.assertEqual(result["product_id"], "query")

    def test_price_that_cannot_be_read_becomes_nan(self) -> None:
        self.assertTrue(np.isnan(derive_fields({"price": "khong phai so"})["price"]))


class QuartileTest(unittest.TestCase):
    def test_edges_split_at_the_three_interior_quantiles(self) -> None:
        edges = [100.0, 200.0, 300.0]
        self.assertEqual(assign_quartile(50, edges), 0)
        self.assertEqual(assign_quartile(150, edges), 1)
        self.assertEqual(assign_quartile(250, edges), 2)
        self.assertEqual(assign_quartile(400, edges), 3)

    def test_a_price_on_an_edge_falls_in_the_lower_quartile(self) -> None:
        # searchsorted with side="right" keeps the boundary deterministic; what
        # matters for serving is that the same price always lands in the same
        # quartile, not which side of the edge it lands on.
        self.assertEqual(assign_quartile(200, [100.0, 200.0, 300.0]), 2)

    def test_no_edges_or_no_price_means_the_first_quartile(self) -> None:
        self.assertEqual(assign_quartile(500, []), 0)
        self.assertEqual(assign_quartile(None, [1.0, 2.0, 3.0]), 0)
        self.assertEqual(assign_quartile(float("nan"), [1.0, 2.0, 3.0]), 0)


class _Fixture:
    """One trained corpus, built once and shared by every test in the module."""

    def __init__(self) -> None:
        self.config = PipelineConfig(
            peer_count=8, minimum_peer_count=3, model_folds=3,
            text_max_features=500, text_min_document_frequency=1,
        )
        self.products = source_products()
        self.peer_features = build_peer_features(self.products, self.config)
        self.temp = tempfile.TemporaryDirectory()
        self.predictions, _ = train_reference_models(
            self.peer_features, Path(self.temp.name), self.config
        )
        self.trained = joblib.load(Path(self.temp.name) / "reference_models.joblib")
        self.taxonomy = TaxonomyClassifier(minimum_examples=2).fit(self.products)


_FIXTURE: _Fixture | None = None


def setUpModule() -> None:
    global _FIXTURE
    _FIXTURE = _Fixture()


def tearDownModule() -> None:
    if _FIXTURE is not None:
        _FIXTURE.temp.cleanup()


class FixtureMixin:
    """Exposes the shared fixture; holds no tests of its own."""

    @property
    def config(self):
        return _FIXTURE.config

    @property
    def products(self):
        return _FIXTURE.products

    @property
    def peer_features(self):
        return _FIXTURE.peer_features

    @property
    def predictions(self):
        return _FIXTURE.predictions

    @property
    def trained(self):
        return _FIXTURE.trained

    def models(self) -> dict:
        return {k: v for k, v in self.trained.items() if k.startswith("model_")}

    def build(self, **kwargs) -> ServingBundle:
        return build_serving_bundle(
            self.peer_features, self.config, self.models(),
            model_version=str(self.trained["model_version"]), **kwargs
        )


class BundleTest(FixtureMixin, unittest.TestCase):
    def test_training_saves_the_calibrated_bound_with_the_models(self) -> None:
        # Without this the loaded model can predict a reference figure but
        # cannot judge an observed one against it, which is the product.
        for name in ("model_a", "model_b"):
            self.assertIn("lower_bound", self.trained[name])
            bound = self.trained[name]["lower_bound"]
            self.assertTrue(hasattr(bound, "lower_bound"))

    def test_missing_columns_are_refused_by_name(self) -> None:
        with self.assertRaises(ValueError) as error:
            build_serving_bundle(
                self.peer_features.drop(columns=["price"]), self.config,
                self.models(), model_version="v",
            )
        self.assertIn("price", str(error.exception))

    def test_duplicate_product_ids_are_refused(self) -> None:
        doubled = pd.concat([self.peer_features, self.peer_features.iloc[[0]]])
        with self.assertRaises(ValueError):
            build_serving_bundle(doubled, self.config, self.models(), model_version="v")

    def test_every_resolved_type_is_indexed(self) -> None:
        bundle = self.build()
        self.assertEqual(set(bundle.indexes), {"balo", "giày nữ"})
        self.assertEqual(
            sum(len(index.positions) for index in bundle.indexes.values()),
            len(self.peer_features),
        )

    def test_an_unresolved_type_is_recorded_as_not_indexed(self) -> None:
        frame = self.peer_features.copy()
        frame.loc[frame.index[:4], "product_type"] = "unknown"
        bundle = build_serving_bundle(frame, self.config, self.models(), model_version="v")
        self.assertNotIn("unknown", bundle.indexes)
        self.assertIn("unknown", bundle.notes["product_types_not_indexed"])

    def test_baselines_cover_every_type_and_quartile_present(self) -> None:
        bundle = self.build()
        self.assertFalse(bundle.baselines.empty)
        self.assertTrue(set(bundle.baselines["product_type"]) <= {"balo", "giày nữ"})
        rates = bundle.baselines["baseline_sold_rate"].dropna()
        self.assertTrue(((rates >= 0) & (rates <= 1)).all())

    def test_baselines_are_group_statistics_not_leave_one_out(self) -> None:
        # The pipeline removes a product from its own baseline because it is a
        # member of the group; a served product is not a member, so nothing is
        # removed and the counts are full group sizes.
        bundle = self.build()
        self.assertEqual(int(bundle.baselines["baseline_peer_count"].sum()),
                         len(self.peer_features))

    def test_only_fitted_configurations_are_offered(self) -> None:
        # model_version also starts with "model_", and the feature lists are
        # dicts too; neither may appear as something a caller can score with.
        bundle = self.build()
        self.assertEqual(sorted(bundle.configurations()), ["model_a", "model_b"])
        self.assertEqual(sorted(bundle.manifest()["configurations"]),
                         ["model_a", "model_b"])

    def test_manifest_states_the_version_and_the_guardrail(self) -> None:
        manifest = self.build().manifest()
        self.assertEqual(manifest["model_version"], str(self.trained["model_version"]))
        self.assertEqual(manifest["reference_products"], len(self.peer_features))
        self.assertTrue(manifest["scoring_is_hypothesis"])
        self.assertTrue(manifest["has_lower_bound"]["model_a"])

    def test_round_trip_through_disk(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = save_serving_bundle(self.build(), Path(directory))
            self.assertTrue(path.exists())
            self.assertTrue((Path(directory) / "serving_bundle.json").exists())
            loaded = load_serving_bundle(Path(directory))
            self.assertEqual(loaded.model_version, str(self.trained["model_version"]))
            self.assertEqual(set(loaded.indexes), {"balo", "giày nữ"})

    def test_a_bundle_from_another_version_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            bundle = self.build()
            bundle.bundle_version = 999
            save_serving_bundle(bundle, Path(directory))
            with self.assertRaises(ValueError) as error:
                load_serving_bundle(Path(directory))
            self.assertIn("999", str(error.exception))

    def test_a_missing_bundle_says_which_command_builds_it(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(FileNotFoundError) as error:
                load_serving_bundle(Path(directory))
            self.assertIn("build-serving-bundle", str(error.exception))

    def test_a_file_that_is_not_a_bundle_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            joblib.dump({"not": "a bundle"}, Path(directory) / SERVING_BUNDLE_FILE)
            with self.assertRaises(ValueError):
                load_serving_bundle(Path(directory))


class ScorerTest(FixtureMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bundle = build_serving_bundle(
            _FIXTURE.peer_features, _FIXTURE.config,
            {k: v for k, v in _FIXTURE.trained.items() if k.startswith("model_")},
            model_version=str(_FIXTURE.trained["model_version"]),
            taxonomy=_FIXTURE.taxonomy,
        )
        cls.scorer = ProductScorer(cls.bundle)

    def test_an_unknown_configuration_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            ProductScorer(self.bundle, "model_z")

    def test_a_configuration_without_a_bound_is_refused(self) -> None:
        stripped = build_serving_bundle(
            self.peer_features, self.config,
            {"model_a": {"classifier": object(), "regressor": object()},
             "model_a_features": self.trained["model_a_features"]},
            model_version="v",
        )
        with self.assertRaises(ValueError) as error:
            ProductScorer(stripped)
        self.assertIn("lower_bound", str(error.exception))

    def test_a_given_product_type_is_used_as_given(self) -> None:
        resolved = self.scorer.resolve_product_type({"product_type": "Balo"})
        self.assertEqual(resolved["product_type"], "balo")
        self.assertEqual(resolved["taxonomy_source"], "caller")

    def test_a_missing_product_type_is_classified_from_the_text(self) -> None:
        resolved = self.scorer.resolve_product_type(new_product())
        self.assertEqual(resolved["product_type"], "balo")
        self.assertEqual(resolved["taxonomy_source"], "text_classifier")
        self.assertIsNotNone(resolved["taxonomy_margin"])

    def test_without_a_classifier_the_type_stays_unresolved(self) -> None:
        scorer = ProductScorer(build_serving_bundle(
            self.peer_features, self.config, self.models(), model_version="v",
        ))
        resolved = scorer.resolve_product_type(new_product())
        self.assertEqual(resolved["product_type"], "unknown")
        self.assertEqual(resolved["taxonomy_source"], "unresolved_no_classifier")

    def test_peers_come_from_the_same_type_and_respect_the_cap(self) -> None:
        peers = self.scorer.retrieve_peers(new_product(), "balo")
        self.assertEqual(peers["peer_count"], self.config.peer_count)
        types = self.bundle.corpus.iloc[peers["peer_positions"]]["product_type"]
        self.assertTrue(types.eq("balo").all())

    def test_the_same_seller_is_excluded_from_the_peers(self) -> None:
        product = {**new_product(), "seller_id": "s0"}
        peers = self.scorer.retrieve_peers(product, "balo")
        sellers = self.bundle.corpus.iloc[peers["peer_positions"]]["seller_id"]
        self.assertFalse(sellers.eq("s0").any())

    def test_a_corpus_product_is_not_returned_as_its_own_peer(self) -> None:
        row = self.peer_features.iloc[0]
        product = {"product_id": row["product_id"], "product_name": row["product_name"],
                   "description": row["description"], "seller_id": "a-different-seller"}
        peers = self.scorer.retrieve_peers(product, str(row["product_type"]))
        self.assertNotIn(str(row["product_id"]),
                         json.loads(peers["peer_ids"]))

    def test_an_unindexed_type_yields_no_peers(self) -> None:
        peers = self.scorer.retrieve_peers(new_product(), "khong ton tai")
        self.assertEqual(peers["peer_count"], 0)
        self.assertEqual(peers["peer_positions"], [])

    def test_the_baseline_lookup_falls_back_cleanly(self) -> None:
        baseline = self.scorer.baseline("khong ton tai", 100_000)
        self.assertEqual(baseline["baseline_peer_count"], 0)
        self.assertTrue(np.isnan(baseline["baseline_median_sales"]))

    def test_the_assembled_row_has_the_pipeline_columns(self) -> None:
        row = self.scorer.peer_features_row(new_product())
        self.assertEqual(len(row), 1)
        for column in ("peer_count", "mean_peer_similarity", "baseline_median_sales",
                       "good_peer_video_share", "insufficient_data", "peer_quality_reason"):
            self.assertIn(column, row.columns)

    def test_scoring_returns_a_status_and_ranked_recommendations(self) -> None:
        result = self.scorer.score(new_product())
        self.assertIn("status", result)
        self.assertIsInstance(result["recommendations"], list)
        self.assertEqual(result["model_version"], str(self.trained["model_version"]))
        self.assertTrue(result["analysis_is_hypothesis"])
        self.assertIn("không phải dự báo", result["disclaimer_vi"])

    def test_the_interval_is_present_and_ordered(self) -> None:
        result = self.scorer.score(new_product())
        self.assertLessEqual(float(result["prediction_lower"]),
                             float(result["prediction_upper"]))
        self.assertGreaterEqual(float(result["prediction_lower"]), 0.0)

    def test_an_invalid_price_is_reported_rather_than_scored(self) -> None:
        result = self.scorer.score({**new_product(), "price": 0})
        self.assertEqual(result["peer_quality_reason"], "invalid_essential_data")
        self.assertTrue(result["peer_insufficient_data"])

    def test_scoring_fits_nothing(self) -> None:
        # Two identical requests must give identical answers; that is the whole
        # reason the bundle is frozen instead of retrained per request.
        first = self.scorer.score(new_product())
        second = self.scorer.score(new_product())
        self.assertEqual(first["status"], second["status"])
        self.assertAlmostEqual(float(first["reference_sales"]),
                               float(second["reference_sales"]))
        self.assertEqual(first["recommendations"], second["recommendations"])


class RuleEquivalenceTest(FixtureMixin, unittest.TestCase):
    """The claim the serving path rests on: the rules are row-wise."""

    def test_one_row_scores_the_same_as_that_row_in_the_batch(self) -> None:
        batch = score_products(self.peer_features, self.predictions, self.config)
        for position in (0, 7, 23, len(self.peer_features) - 1):
            single = score_products(
                self.peer_features.iloc[[position]].reset_index(drop=True),
                self.predictions.iloc[[position]].reset_index(drop=True),
                self.config,
            )
            self.assertEqual(single["status"].iloc[0], batch["status"].iloc[position])
            self.assertEqual(single["status_reason"].iloc[0],
                             batch["status_reason"].iloc[position])
            self.assertEqual(json.loads(single["recommendations"].iloc[0]),
                             json.loads(batch["recommendations"].iloc[position]))


class TaxonomyRefitTest(unittest.TestCase):
    """Why build-serving-bundle may refit the classifier instead of loading it."""

    def test_refitting_after_apply_reproduces_the_same_classifier(self) -> None:
        products = source_products()
        products.loc[products.index[:10], "taxonomy_source"] = "source_fallback"
        first = TaxonomyClassifier(minimum_examples=2).fit(products)
        # `apply` only rewrites the weak sources, never the name-rule rows the
        # classifier trains on, so a refit from the applied frame sees the same
        # supervision and must produce the same model.
        applied = first.apply(products)
        second = TaxonomyClassifier(minimum_examples=2).fit(applied)
        self.assertEqual(second.training_rows_, first.training_rows_)
        self.assertEqual(list(second.labels_), list(first.labels_))
        np.testing.assert_array_equal(
            first.predict(products)[0], second.predict(products)[0]
        )


if __name__ == "__main__":
    unittest.main()
