from __future__ import annotations

import unittest

import pandas as pd

from ml.src.taxonomy.classifier import (
    CLASSIFIER_SOURCE,
    RECLASSIFIED_SOURCES,
    UNRESOLVED_LABEL,
    WEAK_SUPERVISION_SOURCES,
    TaxonomyClassifier,
    model_text,
    reclassification_summary,
)


def products(count_per_label: int = 12) -> pd.DataFrame:
    """Rule-labelled products whose names carry the label, plus weak-source rows.

    The two weak sources hold products whose *name* clearly says "balo" or
    "ví" while their rule label is wrong, so a classifier that reads the text
    must correct them and one that trusts the label cannot.
    """
    rows = []
    identifier = 0
    for label, word in [("balo", "balo du lich chong nuoc"),
                        ("ví", "vi da nam gap gon"),
                        ("giày nam", "giay the thao nam chay bo")]:
        for index in range(count_per_label):
            identifier += 1
            rows.append({
                "product_id": str(identifier),
                "product_name": f"{word} mau {index}",
                "category_raw": label,
                "description": f"san pham {label} chat luong",
                "product_type": label,
                "taxonomy_source": "name_rule",
            })
    # Weak sources: the name says balo, the rule label says something else.
    for source in RECLASSIFIED_SOURCES:
        for index in range(4):
            identifier += 1
            rows.append({
                "product_id": str(identifier),
                "product_name": f"balo du lich chong nuoc loai {index}",
                "category_raw": "phu kien",
                "description": "san pham balo chat luong",
                "product_type": "phu kien sai",
                "taxonomy_source": source,
            })
    return pd.DataFrame(rows)


class ModelTextTest(unittest.TestCase):
    def test_joins_the_three_fields_and_lowers(self) -> None:
        frame = pd.DataFrame([{"product_name": "Balo ABC", "category_raw": "Tui",
                               "description": "Da THAT"}])
        self.assertEqual(model_text(frame).iloc[0], "balo abc || tui || da that")

    def test_tolerates_missing_columns(self) -> None:
        frame = pd.DataFrame([{"product_name": "Balo"}])
        self.assertEqual(model_text(frame).iloc[0], "balo ||  || ")

    def test_truncates_the_description(self) -> None:
        frame = pd.DataFrame([{"product_name": "a", "category_raw": "b",
                               "description": "x" * 900}])
        self.assertEqual(model_text(frame).iloc[0].count("x"), 400)


class SupervisionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.frame = products()

    def test_trains_only_on_the_strong_rule_sources(self) -> None:
        selected = TaxonomyClassifier().training_frame(self.frame)
        self.assertTrue(set(selected["taxonomy_source"]) <= set(WEAK_SUPERVISION_SOURCES))
        # The weak sources are exactly what the classifier exists to replace, so
        # training on their labels would teach it the error it must correct.
        self.assertFalse(selected["taxonomy_source"].isin(RECLASSIFIED_SOURCES).any())

    def test_excludes_unresolved_labels_from_supervision(self) -> None:
        frame = self.frame.copy()
        frame.loc[0, "product_type"] = UNRESOLVED_LABEL
        selected = TaxonomyClassifier().training_frame(frame)
        self.assertNotIn(UNRESOLVED_LABEL, set(selected["product_type"]))

    def test_the_holdout_can_be_kept_out_of_training(self) -> None:
        held = {"1", "2", "3"}
        classifier = TaxonomyClassifier().fit(self.frame, exclude_product_ids=held)
        self.assertEqual(classifier.excluded_rows_, 3)
        kept = classifier.training_frame(self.frame, held)
        self.assertFalse(kept["product_id"].isin(held).any())

    def test_requires_taxonomy_source(self) -> None:
        with self.assertRaises(ValueError):
            TaxonomyClassifier().training_frame(self.frame.drop(columns=["taxonomy_source"]))

    def test_drops_labels_with_too_few_examples_and_records_them(self) -> None:
        frame = self.frame.copy()
        frame.loc[len(frame)] = {
            "product_id": "999", "product_name": "mon la", "category_raw": "la",
            "description": "la", "product_type": "nhan qua it", "taxonomy_source": "name_rule",
        }
        classifier = TaxonomyClassifier(minimum_examples=3).fit(frame)
        self.assertIn("nhan qua it", classifier.dropped_labels_)
        self.assertNotIn("nhan qua it", set(classifier.labels_))

    def test_refuses_to_fit_without_usable_supervision(self) -> None:
        frame = self.frame.copy()
        frame["taxonomy_source"] = "source_fallback"
        with self.assertRaises(ValueError):
            TaxonomyClassifier().fit(frame)

    def test_refuses_to_fit_on_a_single_label(self) -> None:
        frame = self.frame[self.frame["product_type"].eq("balo")]
        with self.assertRaises(ValueError):
            TaxonomyClassifier().fit(frame)


class ApplyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.frame = products()
        cls.classifier = TaxonomyClassifier().fit(cls.frame)

    def test_corrects_the_weak_sources_from_the_product_text(self) -> None:
        result = self.classifier.apply(self.frame)
        weak = self.frame["taxonomy_source"].isin(RECLASSIFIED_SOURCES)
        self.assertTrue((result.loc[weak, "product_type"] == "balo").all())
        self.assertTrue((result.loc[weak, "taxonomy_source"] == CLASSIFIER_SOURCE).all())

    def test_leaves_every_other_source_untouched(self) -> None:
        result = self.classifier.apply(self.frame)
        strong = ~self.frame["taxonomy_source"].isin(RECLASSIFIED_SOURCES)
        pd.testing.assert_series_equal(
            result.loc[strong, "product_type"], self.frame.loc[strong, "product_type"])
        pd.testing.assert_series_equal(
            result.loc[strong, "taxonomy_source"], self.frame.loc[strong, "taxonomy_source"])

    def test_keeps_the_previous_source_for_audit(self) -> None:
        result = self.classifier.apply(self.frame)
        weak = self.frame["taxonomy_source"].isin(RECLASSIFIED_SOURCES)
        matches = set(result.loc[weak, "taxonomy_match"])
        self.assertIn("category_rule->classifier", matches)
        self.assertIn("source_fallback->classifier", matches)

    def test_a_margin_gate_sends_low_confidence_rows_to_unresolved(self) -> None:
        # An impossibly high margin requirement must leave nothing classified,
        # which is how the pipeline already signals an unresolved type.
        result = self.classifier.apply(self.frame, minimum_margin=10_000.0)
        weak = self.frame["taxonomy_source"].isin(RECLASSIFIED_SOURCES)
        self.assertTrue((result.loc[weak, "product_type"] == UNRESOLVED_LABEL).all())

    def test_no_gate_by_default(self) -> None:
        result = self.classifier.apply(self.frame)
        weak = self.frame["taxonomy_source"].isin(RECLASSIFIED_SOURCES)
        self.assertFalse((result.loc[weak, "product_type"] == UNRESOLVED_LABEL).any())

    def test_a_frame_with_no_weak_source_is_returned_unchanged(self) -> None:
        strong_only = self.frame[~self.frame["taxonomy_source"].isin(RECLASSIFIED_SOURCES)]
        result = self.classifier.apply(strong_only)
        pd.testing.assert_frame_equal(result, strong_only)

    def test_predict_before_fit_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            TaxonomyClassifier().predict(self.frame)
        with self.assertRaises(ValueError):
            TaxonomyClassifier().apply(self.frame)

    def test_margin_is_non_negative(self) -> None:
        _, margin = self.classifier.predict(self.frame)
        self.assertTrue((margin >= 0).all())

    def test_manifest_records_the_design_choices(self) -> None:
        manifest = self.classifier.manifest()
        self.assertEqual(manifest["reclassified_sources"], list(RECLASSIFIED_SOURCES))
        self.assertEqual(manifest["supervision_sources"], list(WEAK_SUPERVISION_SOURCES))
        self.assertEqual(manifest["training_rows"], self.classifier.training_rows_)
        self.assertGreater(manifest["labels"], 1)


class SummaryTest(unittest.TestCase):
    def test_counts_what_changed(self) -> None:
        frame = products()
        classifier = TaxonomyClassifier().fit(frame)
        summary = reclassification_summary(frame, classifier.apply(frame))
        self.assertEqual(summary["products"], len(frame))
        self.assertEqual(summary["reclassified"], 8)
        self.assertEqual(summary["label_changed"], 8)
        self.assertEqual(summary["left_unresolved"], 0)
        self.assertEqual(summary["by_previous_source"],
                         {"category_rule": 4, "source_fallback": 4})

    def test_counts_unresolved_rows_when_a_gate_is_used(self) -> None:
        frame = products()
        classifier = TaxonomyClassifier().fit(frame)
        gated = classifier.apply(frame, minimum_margin=10_000.0)
        summary = reclassification_summary(frame, gated)
        self.assertEqual(summary["left_unresolved"], 8)


if __name__ == "__main__":
    unittest.main()
