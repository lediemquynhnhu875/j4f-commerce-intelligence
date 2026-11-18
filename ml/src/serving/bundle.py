"""The frozen state a loaded model needs in order to score one product.

A trained estimator on its own cannot answer the product's question. Asking
"is this product underperforming, and against whom" needs four things that are
all properties of the corpus, not of the product being asked about:

1. the fitted estimators, to predict a reference figure;
2. the calibrated conformal bound, because a reference figure with no lower
   bound cannot say whether an observed figure falls short of it;
3. the per-product-type peer index, because the comparison *is* the peer group;
4. the taxonomy classifier, because a product with no resolved type has no
   peer group to be compared against at all.

Only the first was being saved. This module freezes all four under one
``model_version`` so a service can load a known version and score without
touching the raw snapshot, and without fitting anything at request time.

Why nothing is fitted at request time: refitting on whatever arrives would make
two identical requests answerable differently, and a later collection of this
marketplace is the *surviving* subset of the catalogue rather than a refresh of
it - 37.3% of sampled products are already delisted and none of them had ever
sold. See docs/decisions/0005-model-automation.md.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from ml.src.config import PipelineConfig
from ml.src.peers.build import PEER_MEDIAN_COLUMNS, fit_type_index, peer_text
from ml.src.taxonomy.classifier import TaxonomyClassifier

SERVING_BUNDLE_FILE = "serving_bundle.joblib"
SERVING_BUNDLE_VERSION = 1

# What a frozen reference product must carry: enough to retrieve it as a peer,
# to take peer medians from it, and to describe it back to a user as evidence.
_IDENTITY_COLUMNS = (
    "product_id",
    "seller_id",
    "product_name",
    "description",
    "product_type",
    "has_video",
)
# PEER_MEDIAN_COLUMNS already contains price and quantity_sold, so the two
# tuples are merged with duplicates removed; a repeated label would make
# frame["price"] return a DataFrame instead of a Series.
CORPUS_COLUMNS = _IDENTITY_COLUMNS + tuple(
    column for column in PEER_MEDIAN_COLUMNS if column not in _IDENTITY_COLUMNS
)

UNRESOLVED_TYPES = frozenset({"unknown", "ambiguous", "unmatched"})


@dataclass
class TypeIndex:
    """One product type's retrieval index, frozen exactly as the pipeline fit it."""

    vectorizer: Any
    matrix: Any
    positions: np.ndarray


@dataclass
class ServingBundle:
    """Everything one frozen model version needs to score an unseen product."""

    model_version: str
    built_at: str
    config: PipelineConfig
    models: dict[str, Any]
    corpus: pd.DataFrame
    indexes: dict[str, TypeIndex]
    baselines: pd.DataFrame
    quartile_edges: dict[str, list[float]]
    peer_feature_columns: list[str] = field(default_factory=list)
    taxonomy: TaxonomyClassifier | None = None
    bundle_version: int = SERVING_BUNDLE_VERSION
    notes: dict[str, Any] = field(default_factory=dict)

    def configurations(self) -> list[str]:
        """Names a caller may ask to be scored with, e.g. ``model_a``."""
        return [
            name for name, value in self.models.items()
            if isinstance(value, dict) and "classifier" in value
        ]

    def manifest(self) -> dict[str, Any]:
        """A description of the frozen version, for the run report and the API."""
        return {
            "bundle_version": self.bundle_version,
            "model_version": self.model_version,
            "built_at": self.built_at,
            "reference_products": int(len(self.corpus)),
            "indexed_product_types": len(self.indexes),
            "indexed_products": int(
                sum(len(index.positions) for index in self.indexes.values())
            ),
            "baseline_groups": int(len(self.baselines)),
            "peer_feature_columns": len(self.peer_feature_columns),
            "configurations": sorted(self.configurations()),
            "has_lower_bound": {
                name: "lower_bound" in self.models[name]
                for name in sorted(self.configurations())
            },
            "has_taxonomy_classifier": self.taxonomy is not None,
            "peer_count": self.config.peer_count,
            "minimum_peer_count": self.config.minimum_peer_count,
            "minimum_mean_peer_similarity": self.config.minimum_mean_peer_similarity,
            "prediction_coverage": self.config.prediction_coverage,
            "scoring_is_hypothesis": True,
            **self.notes,
        }


def _price_quartile_edges(prices: pd.Series) -> list[float]:
    """The three interior cut points of a product type's price distribution.

    The pipeline assigns quartiles by ranking within the type, which depends on
    the whole group. A served product is scored against *frozen* edges instead,
    so the same product always lands in the same quartile no matter what else
    has been asked about. Edges, not ranks, are therefore what is stored.
    """
    valid = pd.to_numeric(prices, errors="coerce").dropna()
    if len(valid) < 4:
        return []
    return [float(value) for value in np.quantile(valid, [0.25, 0.50, 0.75])]


def assign_quartile(price: float | None, edges: list[float]) -> int:
    """Which frozen quartile a price falls in; 0 when the type has no edges."""
    if not edges or price is None or not np.isfinite(price):
        return 0
    return int(np.searchsorted(np.asarray(edges, dtype=float), float(price), side="right"))


def _baseline_table(products: pd.DataFrame) -> pd.DataFrame:
    """Sales median and sold rate per (product type, frozen price quartile).

    These are plain group statistics, deliberately not the pipeline's
    leave-one-out versions: the pipeline removes the product from its own
    baseline because it is a member of the group, while a served product is not
    a member and so nothing is removed.
    """
    frame = products.copy()
    sales = pd.to_numeric(frame["quantity_sold"], errors="coerce")
    frame["_sales"] = sales
    frame["_sold"] = sales.gt(0).astype(float)
    grouped = frame.groupby(["product_type", "price_quartile"], dropna=False)
    table = grouped.agg(
        baseline_median_sales=("_sales", "median"),
        baseline_sold_rate=("_sold", "mean"),
        baseline_peer_count=("_sales", "size"),
    ).reset_index()
    table["product_type"] = table["product_type"].astype(str)
    table["price_quartile"] = pd.to_numeric(table["price_quartile"], errors="coerce").fillna(0).astype(int)
    return table


def build_serving_bundle(
    peer_features: pd.DataFrame,
    config: PipelineConfig,
    models: dict[str, Any],
    model_version: str,
    taxonomy: TaxonomyClassifier | None = None,
    notes: dict[str, Any] | None = None,
) -> ServingBundle:
    """Freeze the corpus-level state that goes with a trained model version.

    ``peer_features`` is the table the pipeline trained on, so the retrieval
    index is fit on the same text, with the same configuration, through the
    same ``fit_type_index`` the pipeline itself calls.
    """
    missing = sorted(set(CORPUS_COLUMNS) - set(peer_features.columns))
    if missing:
        raise ValueError(f"Cannot build a serving bundle; missing columns: {missing}")

    corpus = peer_features.loc[:, list(CORPUS_COLUMNS)].reset_index(drop=True).copy()
    corpus["product_id"] = corpus["product_id"].astype(str)
    if corpus["product_id"].duplicated().any():
        raise ValueError("Reference corpus requires unique product_id values")
    corpus["product_type"] = corpus["product_type"].fillna("unknown").astype(str)
    corpus["seller_id"] = corpus["seller_id"].fillna("unknown").astype(str)

    valid = peer_features.get("valid_for_model", pd.Series(True, index=peer_features.index))
    if valid.dtype == object:
        valid = valid.astype(str).str.strip().str.lower().isin({"true", "1", "yes"})
    valid = valid.fillna(False).astype(bool).to_numpy()

    text = peer_text(corpus)
    indexes: dict[str, TypeIndex] = {}
    skipped: dict[str, str] = {}
    for product_type, group in corpus.loc[valid].groupby("product_type", sort=False):
        positions = np.asarray(group.index, dtype=int)
        if product_type in UNRESOLVED_TYPES or len(positions) < 2:
            skipped[str(product_type)] = "unresolved_type_or_too_few_products"
            continue
        index = fit_type_index(text.iloc[positions], config)
        if index is None:
            skipped[str(product_type)] = "no_usable_text"
            continue
        vectorizer, matrix = index
        indexes[str(product_type)] = TypeIndex(vectorizer, matrix, positions)

    quartile_edges = {
        str(product_type): _price_quartile_edges(group["price"])
        for product_type, group in corpus.groupby("product_type", sort=False)
    }
    quartiles = [
        assign_quartile(value, quartile_edges.get(product_type, []))
        for value, product_type in zip(
            pd.to_numeric(corpus["price"], errors="coerce").to_numpy(float),
            corpus["product_type"],
        )
    ]
    baseline_source = corpus.assign(price_quartile=quartiles)
    baselines = _baseline_table(baseline_source)

    return ServingBundle(
        model_version=model_version,
        built_at=datetime.now(timezone.utc).isoformat(),
        config=config,
        models=models,
        corpus=corpus,
        indexes=indexes,
        baselines=baselines,
        quartile_edges=quartile_edges,
        peer_feature_columns=[str(column) for column in peer_features.columns],
        taxonomy=taxonomy,
        notes={
            "product_types_not_indexed": skipped,
            **(notes or {}),
        },
    )


def save_serving_bundle(bundle: ServingBundle, artifact_dir: Path) -> Path:
    """Write the bundle and a readable manifest beside it."""
    artifact_dir = Path(artifact_dir)
    artifact_dir.mkdir(parents=True, exist_ok=True)
    path = artifact_dir / SERVING_BUNDLE_FILE
    joblib.dump(bundle, path, compress=3)
    (artifact_dir / "serving_bundle.json").write_text(
        json.dumps(bundle.manifest(), ensure_ascii=False, indent=2, default=str),
        encoding="utf-8",
    )
    return path


def load_serving_bundle(artifact_dir: Path) -> ServingBundle:
    """Load a frozen version, refusing one this code cannot read."""
    path = Path(artifact_dir) / SERVING_BUNDLE_FILE
    if not path.exists():
        raise FileNotFoundError(
            f"No serving bundle at {path}. Run `python -m ml.src.cli build-serving-bundle` "
            "after `train`."
        )
    bundle = joblib.load(path)
    if not isinstance(bundle, ServingBundle):
        raise ValueError(f"{path} does not contain a ServingBundle")
    if bundle.bundle_version != SERVING_BUNDLE_VERSION:
        raise ValueError(
            f"Serving bundle version {bundle.bundle_version} cannot be read by this "
            f"code, which expects {SERVING_BUNDLE_VERSION}. Rebuild it from a run."
        )
    return bundle
