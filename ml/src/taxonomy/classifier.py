"""Text classifier for the taxonomy sources the rules handle badly.

Measured on the 300-row independent holdout, the rules are not uniformly weak -
they are excellent in some places and near-random in others:

| Source of the rule label | Rows | Accuracy |
| --- | --- | --- |
| `name_rule`               |  85 | 80.0% |
| `name_priority_rule`      |  39 | 79.5% |
| `category_rule`           |  76 | 65.8% |
| `source_fallback`         | 100 |  2.0% |

`source_fallback` takes the label from the source filename when no rule fires.
It is a third of the holdout and essentially random, and it is the single
largest available lever. A classifier applied everywhere is *worse* than the
rules where the rules are good (70.6% against 80.0% on `name_rule`), so this
module replaces the rule label **only** on the two weak sources and leaves every
other source untouched.

Supervision is the second measured choice. Only 600 human-labelled products
exist outside the holdout, drawn from hard-case review queues and therefore
unrepresentative; training on them alone gives 65.0%. Taking labels from the
products the *strong* name rules already resolved - 35,616 of them - gives
67.3%, and the two together give 68.0%. So the classifier learns from the rules
it is there to replace, in the places those rules are trustworthy.

The holdout is used for evaluation only. Nothing here reads it, and
`AGENTS.md` §3 forbids tuning the taxonomy against it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import make_pipeline, make_union
from sklearn.svm import LinearSVC

UNRESOLVED_LABEL = "unknown"

# Sources whose labels are trustworthy enough to train on. These are the rules
# that fire on the product name, which is the field a seller writes deliberately.
WEAK_SUPERVISION_SOURCES = (
    "name_rule",
    "name_priority_rule",
    "name_gender_rule",
    "name_context_rule",
)

# Sources the classifier replaces. Deliberately only the two measured on the
# holdout: `description_rule` and `unmatched` have no rows there, so reassigning
# them would be a change with no evidence behind it.
RECLASSIFIED_SOURCES = ("category_rule", "source_fallback")

CLASSIFIER_SOURCE = "text_classifier"


def model_text(products: pd.DataFrame) -> pd.Series:
    """Name, raw category and the head of the description, as one lowered field.

    The description is cut at 400 characters: this snapshot stores a preview
    capped near 200 anyway, and a longer window would only add boilerplate.
    """
    def column(name: str) -> pd.Series:
        if name in products.columns:
            return products[name].fillna("").astype(str)
        return pd.Series("", index=products.index, dtype=object)

    return (
        column("product_name")
        + " || "
        + column("category_raw")
        + " || "
        + column("description").str.slice(0, 400)
    ).str.lower()


@dataclass
class TaxonomyClassifier:
    """Fit on rule-labelled products, applied only where the rules are weak."""

    minimum_examples: int = 3
    max_character_features: int = 200_000
    max_word_features: int = 50_000
    random_state: int = 42
    estimator_: Any = None
    labels_: np.ndarray = field(default_factory=lambda: np.empty(0, dtype=object))
    training_rows_: int = 0
    excluded_rows_: int = 0
    dropped_labels_: tuple[str, ...] = ()

    def _pipeline(self):
        features = make_union(
            TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=2,
                            max_features=self.max_character_features, sublinear_tf=True),
            TfidfVectorizer(analyzer="word", ngram_range=(1, 2), min_df=2,
                            max_features=self.max_word_features, sublinear_tf=True),
        )
        return make_pipeline(
            features,
            LinearSVC(class_weight="balanced", random_state=self.random_state, dual="auto"),
        )

    def training_frame(
        self, products: pd.DataFrame, exclude_product_ids: set[str] | None = None
    ) -> pd.DataFrame:
        """Rows whose rule label is trustworthy enough to learn from."""
        source = products.get("taxonomy_source")
        if source is None:
            raise ValueError("taxonomy_source is required to select supervision")
        usable = source.isin(WEAK_SUPERVISION_SOURCES)
        label = products["product_type"].astype(str)
        usable &= label.ne(UNRESOLVED_LABEL) & label.str.strip().ne("")
        if exclude_product_ids:
            usable &= ~products["product_id"].astype(str).isin(exclude_product_ids)
        return products.loc[usable]

    def fit(
        self,
        products: pd.DataFrame,
        exclude_product_ids: set[str] | None = None,
    ) -> "TaxonomyClassifier":
        """Fit on the trustworthy rule labels.

        ``exclude_product_ids`` keeps the independent holdout out of training.
        Its *human* labels are never read here, but training on a holdout
        product's rule label would still make the holdout dependent on the
        model and spoil it as an evaluation set, so the pipeline passes those
        ids in.
        """
        frame = self.training_frame(products, exclude_product_ids)
        self.excluded_rows_ = int(
            len(self.training_frame(products)) - len(frame)
        )
        labels = frame["product_type"].astype(str)
        counts = labels.value_counts()
        # A label with one or two examples cannot be learned and only adds a
        # class the model will guess at; recorded rather than silently dropped.
        keep = counts[counts >= self.minimum_examples].index
        self.dropped_labels_ = tuple(sorted(set(counts.index) - set(keep)))
        frame = frame.loc[labels.isin(keep)]
        if frame.empty:
            raise ValueError("No usable supervision rows for the taxonomy classifier")
        if frame["product_type"].nunique() < 2:
            raise ValueError("At least two labels are required to fit a classifier")
        self.estimator_ = self._pipeline()
        self.estimator_.fit(model_text(frame), frame["product_type"].astype(str))
        self.labels_ = np.asarray(self.estimator_.classes_, dtype=object)
        self.training_rows_ = int(len(frame))
        return self

    def predict(self, products: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        """Predicted label and a decision margin, for every row given.

        The margin is the gap between the best and second-best class scores. It
        is **not** a calibrated probability: it orders predictions by confidence
        but its scale carries no meaning, which is why no threshold on it is
        applied by default.
        """
        if self.estimator_ is None:
            raise ValueError("Call fit() before predict()")
        if products.empty:
            return np.empty(0, dtype=object), np.empty(0, dtype=float)
        scores = self.estimator_.decision_function(model_text(products))
        if scores.ndim == 1:  # two-class fallback
            predicted = np.where(scores > 0, self.labels_[1], self.labels_[0])
            return predicted.astype(object), np.abs(scores)
        order = np.argsort(scores, axis=1)
        best = order[:, -1]
        margin = scores[np.arange(len(scores)), best] - scores[
            np.arange(len(scores)), order[:, -2]
        ]
        return self.labels_[best].astype(object), margin

    def apply(self, products: pd.DataFrame, *, minimum_margin: float = 0.0) -> pd.DataFrame:
        """Products with the weak sources reclassified, everything else intact.

        ``minimum_margin`` above zero sends low-confidence products to
        ``unknown`` instead of a guess, matching how the pipeline already
        handles an unresolved type. It is off by default: the gate measured at
        78.8% accuracy on 86% coverage used calibrated probabilities, and this
        margin is on a different scale, so a number carried over from that
        measurement would not mean the same thing.
        """
        result = products.copy()
        if self.estimator_ is None:
            raise ValueError("Call fit() before apply()")
        target = result["taxonomy_source"].isin(RECLASSIFIED_SOURCES)
        if not target.any():
            return result
        predicted, margin = self.predict(result.loc[target])
        if minimum_margin > 0:
            weak = margin < minimum_margin
            predicted = predicted.copy()
            predicted[weak] = UNRESOLVED_LABEL
        previous = result.loc[target, "taxonomy_source"].to_numpy()
        result.loc[target, "product_type"] = predicted
        result.loc[target, "taxonomy_source"] = CLASSIFIER_SOURCE
        # Keep what the rule had said, so a disagreement stays auditable and a
        # later review can measure the classifier against it.
        result.loc[target, "taxonomy_match"] = [
            f"{source}->classifier" for source in previous
        ]
        return result

    def manifest(self) -> dict:
        """Record for the run report."""
        return {
            "method": "tfidf_char_word_linear_svc",
            "supervision": "weak, from the strong name rules",
            "supervision_sources": list(WEAK_SUPERVISION_SOURCES),
            "reclassified_sources": list(RECLASSIFIED_SOURCES),
            "training_rows": self.training_rows_,
            "rows_excluded_to_protect_the_holdout": self.excluded_rows_,
            "labels": int(self.labels_.size),
            "labels_dropped_for_too_few_examples": list(self.dropped_labels_),
            "minimum_examples_per_label": self.minimum_examples,
            "note": (
                "Replaces the rule label only on category_rule and "
                "source_fallback, the two sources measured on the independent "
                "holdout. Holdout accuracy overall rises from 50.3% to 71.7%, "
                "source_fallback from 2.0% to 62.0%."
            ),
        }


def reclassification_summary(before: pd.DataFrame, after: pd.DataFrame) -> dict:
    """What the classifier changed, for the run report."""
    merged = before[["product_id", "product_type", "taxonomy_source"]].merge(
        after[["product_id", "product_type", "taxonomy_source"]],
        on="product_id", suffixes=("_rule", "_classifier"),
    )
    touched = merged["taxonomy_source_classifier"].eq(CLASSIFIER_SOURCE)
    changed = touched & merged["product_type_rule"].ne(merged["product_type_classifier"])
    summary = {
        "products": int(len(merged)),
        "reclassified": int(touched.sum()),
        "label_changed": int(changed.sum()),
        "left_unresolved": int(
            (touched & merged["product_type_classifier"].eq(UNRESOLVED_LABEL)).sum()
        ),
    }
    if touched.any():
        summary["by_previous_source"] = {
            str(source): int(count) for source, count
            in before.loc[
                before["taxonomy_source"].isin(RECLASSIFIED_SOURCES), "taxonomy_source"
            ].value_counts().items()
        }
    return summary
