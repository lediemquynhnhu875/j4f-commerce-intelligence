from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import pandas as pd

from ml.src.config import PipelineConfig, load_config
from ml.src.data.clean import clean_products
from ml.src.evaluation.development import (
    create_development_queue, merge_development_annotations, validate_development_review,
)
from ml.src.evaluation.review_queues import create_review_queues, evaluate_review_queues
from ml.src.models.reference import train_reference_models
from ml.src.peers.build import build_peer_features
from ml.src.peers.build import PEER_ACTION_COLUMNS, add_peer_action_features
from ml.src.scoring.status import score_products, status_labels
from ml.src.serving.bundle import (
    build_serving_bundle,
    load_serving_bundle,
    save_serving_bundle,
)
from ml.src.serving.scorer import ProductScorer
from ml.src.taxonomy.classifier import (
    TaxonomyClassifier,
    reclassification_summary,
)
from ml.src.taxonomy.rules import (
    assign_product_types,
    create_review_sample,
    evaluate_review_sample,
    evaluate_taxonomy_predictions,
)


DEFAULT_RAW_DIR = Path("data/raw")
DEFAULT_PROCESSED_DIR = Path("data/processed")
DEFAULT_ARTIFACT_DIR = Path("ml/artifacts")
DEFAULT_CONFIG = Path("ml/config/pipeline.yml")
DEFAULT_TAXONOMY = Path("ml/config/taxonomy.yml")


def _read_csv(path: Path) -> pd.DataFrame:
    if not path.exists():
        raise FileNotFoundError(f"Required input does not exist: {path}")
    return pd.read_csv(path, low_memory=False)


def _holdout_product_ids(config: PipelineConfig) -> set[str]:
    """Product ids to keep out of classifier training.

    The holdout's human labels are never read here. Training on a holdout
    product's *rule* label would still make the holdout dependent on the model
    and spoil it as an independent measure, which `AGENTS.md` section 3 exists
    to prevent.
    """
    if not config.taxonomy_holdout_file:
        return set()
    path = Path(config.taxonomy_holdout_file)
    if not path.exists():
        raise FileNotFoundError(f"taxonomy_holdout_file does not exist: {path}")
    frame = pd.read_csv(path, encoding="utf-8-sig", usecols=["product_id"])
    return set(frame["product_id"].astype(str))


def _apply_taxonomy_classifier(
    products: pd.DataFrame, processed_dir: Path, config: PipelineConfig
) -> dict:
    """Reclassify the weak taxonomy sources, or return {} when disabled."""
    if not config.taxonomy_classifier_enabled:
        return {}
    classifier = TaxonomyClassifier(
        minimum_examples=config.taxonomy_classifier_minimum_examples,
        random_state=config.random_state,
    )
    try:
        classifier.fit(products, exclude_product_ids=_holdout_product_ids(config))
    except ValueError as error:
        # Too little supervision to fit. The rule labels stand, which is the
        # honest fallback: a half-trained classifier would be worse than rules.
        return {"skipped": str(error)}
    reclassified = classifier.apply(
        products, minimum_margin=config.taxonomy_classifier_minimum_margin
    )
    summary = reclassification_summary(products, reclassified)
    summary["manifest"] = classifier.manifest()
    if not config.taxonomy_holdout_file:
        # Loud rather than silent: with no holdout file configured, holdout
        # products trained the model, so the holdout no longer measures it
        # independently. The run report has to say so.
        summary["holdout_protection"] = (
            "NONE - taxonomy_holdout_file is unset, so holdout products were "
            "used as training supervision and the holdout is no longer an "
            "independent measure of this classifier"
        )
    else:
        summary["holdout_protection"] = config.taxonomy_holdout_file
    summary["_products"] = reclassified
    with (processed_dir / "taxonomy_classifier.json").open("w", encoding="utf-8") as stream:
        json.dump({key: value for key, value in summary.items() if key != "_products"},
                  stream, ensure_ascii=False, indent=2)
    return summary


def prepare(
    raw_dir: Path,
    processed_dir: Path,
    taxonomy_path: Path,
    config: PipelineConfig,
) -> pd.DataFrame:
    products, report = clean_products(raw_dir, processed_dir)
    products = assign_product_types(products, taxonomy_path)
    classifier_summary = _apply_taxonomy_classifier(products, processed_dir, config)
    if classifier_summary:
        products = classifier_summary.pop("_products")
    products.to_csv(processed_dir / "clean_products.csv", index=False)
    review_path = processed_dir / "taxonomy_review_sample.csv"
    review_sample = create_review_sample(
        products,
        review_path,
        config.taxonomy_review_size,
        config.random_state,
    )
    review_metrics_path = processed_dir / "taxonomy_review_metrics.json"
    valid_review_values = {"true", "false", "1", "0", "yes", "no", "đúng", "sai"}
    review_complete = review_sample["is_correct"].astype(str).str.lower().isin(valid_review_values).all()
    if review_complete and len(review_sample):
        evaluate_review_sample(review_path)
    elif review_metrics_path.exists():
        review_metrics_path.unlink()
    coverage = float(products["product_type"].ne("unknown").mean())
    fallback_rate = float(products["taxonomy_source"].eq("source_fallback").mean())
    taxonomy_summary = {
        "rows": int(len(products)),
        "assigned_rows": int(products["product_type"].ne("unknown").sum()),
        "coverage": coverage,
        "rule_coverage": float(products["taxonomy_source"].ne("source_fallback").mean()),
        "fallback_rate": fallback_rate,
        "source_counts": {
            str(key): int(value)
            for key, value in products["taxonomy_source"].value_counts().items()
        },
        "product_type_counts": {
            str(key): int(value) for key, value in products["product_type"].value_counts().items()
        },
    }
    if classifier_summary:
        taxonomy_summary["text_classifier"] = classifier_summary
    with (processed_dir / "taxonomy_summary.json").open("w", encoding="utf-8") as stream:
        json.dump(taxonomy_summary, stream, ensure_ascii=False, indent=2)
    print(
        json.dumps(
            {
                "clean_rows": report["clean_rows"],
                "exact_duplicates_removed": report["exact_duplicates_removed"],
                "duplicated_product_id_count": report["duplicated_product_id_count"],
                "taxonomy_coverage": coverage,
                "taxonomy_rule_coverage": taxonomy_summary["rule_coverage"],
                "taxonomy_fallback_rate": fallback_rate,
                "taxonomy_target": config.taxonomy_min_coverage,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return products


def peers(processed_dir: Path, config: PipelineConfig) -> pd.DataFrame:
    products = _read_csv(processed_dir / "clean_products.csv")
    coverage = float(products["product_type"].ne("unknown").mean())
    if coverage < config.taxonomy_min_coverage:
        raise ValueError(
            f"Taxonomy coverage {coverage:.2%} is below the required "
            f"{config.taxonomy_min_coverage:.2%}. Improve taxonomy rules before building peers."
        )
    review_metrics_path = processed_dir / "taxonomy_review_metrics.json"
    if not review_metrics_path.exists():
        raise ValueError(
            "Taxonomy review is incomplete. Fill every is_correct cell in "
            "taxonomy_review_sample.csv and run validate-taxonomy before building peers."
        )
    review_metrics = json.loads(review_metrics_path.read_text(encoding="utf-8"))
    if review_metrics.get("reviewed_rows") != review_metrics.get("sample_rows"):
        raise ValueError("Taxonomy review metrics are incomplete; review all sampled rows.")
    if review_metrics.get("accuracy", 0.0) < config.taxonomy_min_accuracy:
        raise ValueError(
            f"Reviewed taxonomy accuracy {review_metrics.get('accuracy', 0.0):.2%} is below "
            f"the required {config.taxonomy_min_accuracy:.2%}."
        )
    peer_features = build_peer_features(products, config)
    peer_features.to_csv(processed_dir / "peer_features.csv", index=False)
    print(
        json.dumps(
            {
                "rows": len(peer_features),
                "sufficient_peer_groups": int((~peer_features["insufficient_data"]).sum()),
                "minimum_peer_count": config.minimum_peer_count,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return peer_features


def train(processed_dir: Path, artifact_dir: Path, config: PipelineConfig) -> pd.DataFrame:
    peer_features = _read_csv(processed_dir / "peer_features.csv")
    predictions, metrics = train_reference_models(peer_features, artifact_dir, config)
    predictions.to_csv(processed_dir / "model_predictions.csv", index=False)
    print(json.dumps(metrics, ensure_ascii=False, indent=2))
    return predictions


def score(
    processed_dir: Path, config: PipelineConfig, baseline_only: bool = False,
    output_file: Path | None = None,
) -> pd.DataFrame:
    peer_features = _read_csv(processed_dir / "peer_features.csv")
    prediction_path = processed_dir / "model_predictions.csv"
    if not PEER_ACTION_COLUMNS.issubset(peer_features.columns):
        peer_features = add_peer_action_features(peer_features)
    predictions = None if baseline_only else _read_csv(prediction_path)
    scored = score_products(peer_features, predictions, config)
    output_path = output_file or processed_dir / "product_scores.csv"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    scored.to_csv(output_path, index=False)
    recommendations = scored["recommendations"].map(json.loads)
    summary = {
        "rows": len(scored),
        "scored_at": scored["scored_at"].iloc[0] if len(scored) else None,
        "model_versions": scored["model_version"].dropna().unique().tolist(),
        "scoring_rules_versions": scored["scoring_rules_version"].dropna().unique().tolist(),
        "status_counts": {status: int(scored["status"].eq(status).sum()) for status in status_labels(config)},
        "status_reason_counts": scored["status_reason"].value_counts().to_dict(),
        "products_with_recommendations": int(recommendations.map(bool).sum()),
        "recommendation_count": int(recommendations.map(len).sum()),
        "action_counts": pd.Series(
            [item["action"] for items in recommendations for item in items], dtype=str
        ).value_counts().to_dict(),
        "rule_id_counts": pd.Series(
            [item["rule_id"] for items in recommendations for item in items], dtype=str
        ).value_counts().to_dict(),
        "analysis_is_hypothesis": True,
        "output": str(output_path),
    }
    output_path.with_suffix(".summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8"
    )
    print(
        json.dumps(
            summary,
            ensure_ascii=False,
            indent=2,
        )
    )
    return scored


def _serving_models(trained: dict) -> dict:
    """The fitted configurations and their feature lists, nothing else.

    `model_version` also starts with "model_", so filtering by prefix would
    offer it to callers as a configuration they could ask to be scored with.
    """
    models = {
        key: value for key, value in trained.items()
        if isinstance(value, dict) and "classifier" in value
    }
    for key in list(models):
        feature_key = f"{key}_features"
        if feature_key in trained:
            models[feature_key] = trained[feature_key]
    return models


def build_serving(
    processed_dir: Path, artifact_dir: Path, config: PipelineConfig
) -> Path:
    """Freeze the corpus state that a loaded model needs to score one product.

    Run after `train`. The trained estimators are already in
    reference_models.joblib; what this adds is the retrieval index, the frozen
    baselines and the taxonomy classifier, so a service can score a product it
    has never seen without reading the raw snapshot.
    """
    peer_features = _read_csv(processed_dir / "peer_features.csv")
    if not PEER_ACTION_COLUMNS.issubset(peer_features.columns):
        peer_features = add_peer_action_features(peer_features)
    models_path = Path(artifact_dir) / "reference_models.joblib"
    if not models_path.exists():
        raise FileNotFoundError(f"Run `train` first; {models_path} does not exist")
    trained = joblib.load(models_path)

    taxonomy = None
    taxonomy_note = "disabled in config"
    if config.taxonomy_classifier_enabled:
        # Refit from clean_products. The supervision rows are the strong
        # name-rule sources, which `apply` never rewrites, so this reproduces
        # the classifier `prepare` fitted rather than approximating it.
        products = _read_csv(processed_dir / "clean_products.csv")
        candidate = TaxonomyClassifier(
            minimum_examples=config.taxonomy_classifier_minimum_examples,
            random_state=config.random_state,
        )
        try:
            candidate.fit(products, exclude_product_ids=_holdout_product_ids(config))
        except ValueError as error:
            taxonomy_note = f"not fitted: {error}"
        else:
            taxonomy = candidate
            taxonomy_note = (
                f"refit from clean_products.csv on {candidate.training_rows_} rows, "
                f"{candidate.labels_.size} labels"
            )

    bundle = build_serving_bundle(
        peer_features,
        config,
        _serving_models(trained),
        model_version=str(trained.get("model_version", "unknown")),
        taxonomy=taxonomy,
        notes={
            "taxonomy_classifier": taxonomy_note,
            "prediction_source": (
                "final estimators fitted on the whole training set; the pipeline's "
                "stored figures are out-of-fold, so a corpus product scored here "
                "differs from its stored row by a measured median of 0.376 units "
                "in either direction. An unseen product has no out-of-fold "
                "alternative. See ml/experiments/serving/verify_serving.py."
            ),
        },
    )
    path = save_serving_bundle(bundle, Path(artifact_dir))
    print(json.dumps({**bundle.manifest(), "output": str(path)},
                     ensure_ascii=False, indent=2, default=str))
    return path


def score_one(artifact_dir: Path, product_file: Path, configuration: str) -> dict:
    """Score a single product from a JSON file against the frozen bundle."""
    product = json.loads(Path(product_file).read_text(encoding="utf-8"))
    scorer = ProductScorer(load_serving_bundle(Path(artifact_dir)), configuration)
    result = scorer.score(product)
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    return result


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="J4F data and reference-sales pipeline")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    subparsers = parser.add_subparsers(dest="command", required=True)

    prepare_parser = subparsers.add_parser("prepare", help="Merge, clean, and assign taxonomy")
    prepare_parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    prepare_parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)
    prepare_parser.add_argument("--taxonomy", type=Path, default=DEFAULT_TAXONOMY)

    peer_parser = subparsers.add_parser("peers", help="Build baseline and TF-IDF peer groups")
    peer_parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)

    train_parser = subparsers.add_parser("train", help="Train and evaluate Model A and Model B")
    train_parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)
    train_parser.add_argument("--artifact-dir", type=Path, default=DEFAULT_ARTIFACT_DIR)

    score_parser = subparsers.add_parser("score", help="Assign status and recommendations")
    score_parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)
    score_parser.add_argument("--baseline-only", action="store_true")
    score_parser.add_argument("--output-file", type=Path, default=None)

    all_parser = subparsers.add_parser("run-all", help="Run the full data and model pipeline")
    all_parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    all_parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)
    all_parser.add_argument("--artifact-dir", type=Path, default=DEFAULT_ARTIFACT_DIR)
    all_parser.add_argument("--taxonomy", type=Path, default=DEFAULT_TAXONOMY)

    bundle_parser = subparsers.add_parser(
        "build-serving-bundle",
        help="Freeze peer index, baselines and taxonomy classifier beside the trained model",
    )
    bundle_parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)
    bundle_parser.add_argument("--artifact-dir", type=Path, default=DEFAULT_ARTIFACT_DIR)

    one_parser = subparsers.add_parser(
        "score-product", help="Score one product from a JSON file against the frozen bundle"
    )
    one_parser.add_argument("--artifact-dir", type=Path, default=DEFAULT_ARTIFACT_DIR)
    one_parser.add_argument("--product-file", type=Path, required=True)
    one_parser.add_argument("--configuration", default="model_a")

    review_parser = subparsers.add_parser(
        "validate-taxonomy", help="Calculate coverage and accuracy from the reviewed sample"
    )
    review_parser.add_argument(
        "--review-file",
        type=Path,
        default=DEFAULT_PROCESSED_DIR / "taxonomy_review_sample.csv",
    )
    review_parser.add_argument(
        "--products-file",
        type=Path,
        default=DEFAULT_PROCESSED_DIR / "clean_products.csv",
        help="Current taxonomy predictions to compare with the reviewed gold labels",
    )
    review_parser.add_argument(
        "--metrics-file",
        type=Path,
        default=DEFAULT_PROCESSED_DIR / "taxonomy_review_metrics.json",
    )

    queue_parser = subparsers.add_parser(
        "create-review-queues",
        help="Create independent taxonomy, fallback, and peer manual-review queues",
    )
    queue_parser.add_argument(
        "--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR
    )
    queue_parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_PROCESSED_DIR / "review_queues",
    )
    queue_parser.add_argument(
        "--reviewed-file",
        type=Path,
        action="append",
        default=[],
        help="Previously reviewed taxonomy CSV; may be passed more than once",
    )

    queue_metrics_parser = subparsers.add_parser(
        "evaluate-review-queues", help="Summarize completed taxonomy and peer reviews"
    )
    queue_metrics_parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_PROCESSED_DIR / "review_queues",
    )
    queue_metrics_parser.add_argument(
        "--products-file",
        type=Path,
        default=DEFAULT_PROCESSED_DIR / "clean_products.csv",
        help="Current taxonomy predictions for the locked holdout IDs",
    )
    development_parser = subparsers.add_parser(
        "create-taxonomy-development", help="Create an excluded-ID taxonomy development queue"
    )
    development_parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)
    development_parser.add_argument("--output-dir", type=Path, default=Path("data/local_reviews/taxonomy_round_3"))
    development_parser.add_argument("--taxonomy", type=Path, default=DEFAULT_TAXONOMY)
    development_parser.add_argument("--guide", type=Path, default=Path("ml/config/taxonomy_label_guide.yml"))
    development_parser.add_argument("--random-state", type=int, default=20261011)
    development_validator = subparsers.add_parser(
        "validate-taxonomy-development", help="Validate human development labels without changing rules"
    )
    development_validator.add_argument("--output-dir", type=Path, default=Path("data/local_reviews/taxonomy_round_3"))
    development_merge = subparsers.add_parser(
        "merge-taxonomy-development", help="Merge human annotations from a reviewed development subset"
    )
    development_merge.add_argument("--output-dir", type=Path, default=Path("data/local_reviews/taxonomy_round_3"))
    development_merge.add_argument("--review-file", type=Path, required=True)
    return parser


def main() -> None:
    args = _parser().parse_args()
    config = load_config(args.config)
    if args.command == "create-taxonomy-development":
        metrics = create_development_queue(
            args.processed_dir, args.output_dir, args.taxonomy, args.guide, args.random_state
        )
        print(json.dumps(metrics, ensure_ascii=False, indent=2))
    elif args.command == "merge-taxonomy-development":
        metrics = merge_development_annotations(args.output_dir, args.review_file)
        print(json.dumps(metrics, ensure_ascii=False, indent=2))
    elif args.command == "validate-taxonomy-development":
        metrics = validate_development_review(args.output_dir)
        print(json.dumps(metrics, ensure_ascii=False, indent=2))
        if not metrics["complete"]:
            raise SystemExit(2)
    elif args.command == "prepare":
        prepare(args.raw_dir, args.processed_dir, args.taxonomy, config)
    elif args.command == "peers":
        peers(args.processed_dir, config)
    elif args.command == "train":
        train(args.processed_dir, args.artifact_dir, config)
    elif args.command == "score":
        score(args.processed_dir, config, args.baseline_only, args.output_file)
    elif args.command == "build-serving-bundle":
        build_serving(args.processed_dir, args.artifact_dir, config)
    elif args.command == "score-product":
        score_one(args.artifact_dir, args.product_file, args.configuration)
    elif args.command == "run-all":
        prepare(args.raw_dir, args.processed_dir, args.taxonomy, config)
        peers(args.processed_dir, config)
        train(args.processed_dir, args.artifact_dir, config)
        score(args.processed_dir, config)
        build_serving(args.processed_dir, args.artifact_dir, config)
    elif args.command == "validate-taxonomy":
        products = _read_csv(args.products_file)
        metrics, _ = evaluate_taxonomy_predictions(
            products, args.review_file, args.metrics_file
        )
        passed = (
            metrics["reviewed_rows"] == metrics["sample_rows"]
            and metrics["coverage"] >= config.taxonomy_min_coverage
            and metrics["accuracy"] >= config.taxonomy_min_accuracy
        )
        print(json.dumps({**metrics, "passed": passed}, ensure_ascii=False, indent=2))
        if not passed:
            raise SystemExit(2)
    elif args.command == "create-review-queues":
        reviewed_files = args.reviewed_file or [
            args.processed_dir / "taxonomy_sample_reviewed.csv",
            args.processed_dir / "taxonomy_review_sample.csv",
        ]
        metrics = create_review_queues(
            _read_csv(args.processed_dir / "clean_products.csv"),
            _read_csv(args.processed_dir / "peer_features.csv"),
            args.output_dir,
            reviewed_files,
        )
        print(json.dumps(metrics, ensure_ascii=False, indent=2))
    elif args.command == "evaluate-review-queues":
        print(
            json.dumps(
                evaluate_review_queues(
                    args.output_dir,
                    _read_csv(args.products_file),
                    config.minimum_mean_peer_similarity,
                ),
                ensure_ascii=False,
                indent=2,
            )
        )


if __name__ == "__main__":
    main()
