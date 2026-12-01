"""Check the serving path against the batch pipeline, on the real snapshot.

Three questions, each measured rather than asserted:

1. Does the serving path retrieve the *same* peers for a product the pipeline
   already scored? It should: the retrieval index is fit on the same corpus
   with the same configuration, and the product excludes itself.
2. Given the pipeline's own stored prediction, does the serving path reach the
   same status and the same recommendations? This isolates the rules and the
   assembled row from the models.
3. How far apart are the pipeline's out-of-fold prediction and the final
   models' prediction for the same product? This is the one difference the
   serving path cannot remove, so it should be reported, not hidden.

    export AISC_DATA_ROOT="$HOME/Desktop/COMPETITION/AISC 2026"
    python ml/experiments/serving/verify_serving.py --processed-dir <run>/processed
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from ml.src.serving.bundle import load_serving_bundle  # noqa: E402
from ml.src.serving.scorer import INPUT_FIELDS, ProductScorer  # noqa: E402

COMPARED_COLUMNS = [
    "peer_count", "mean_peer_similarity", "peer_video_share",
    "peer_median_quantity_sold", "peer_median_price", "peer_median_image_count",
    "peer_median_description_length", "baseline_median_sales", "baseline_sold_rate",
    "good_peer_video_share", "good_peer_count", "insufficient_data",
]


def product_input(row: pd.Series) -> dict:
    """A request body equivalent to a corpus row, as an API caller would send."""
    return {field: row.get(field) for field in INPUT_FIELDS}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--processed-dir", type=Path, required=True)
    parser.add_argument("--artifact-dir", type=Path, default=Path("ml/artifacts"))
    parser.add_argument("--sample", type=int, default=200)
    parser.add_argument("--random-state", type=int, default=42)
    args = parser.parse_args()

    peer_features = pd.read_csv(args.processed_dir / "peer_features.csv", low_memory=False)
    predictions = pd.read_csv(args.processed_dir / "model_predictions.csv", low_memory=False)
    scores = pd.read_csv(args.processed_dir / "product_scores.csv", low_memory=False)
    for frame in (peer_features, predictions, scores):
        frame["product_id"] = frame["product_id"].astype(str)
    scores = scores.set_index("product_id")
    predictions = predictions.set_index("product_id")

    bundle = load_serving_bundle(args.artifact_dir)
    scorer = ProductScorer(bundle, "model_a")
    print(f"bundle {bundle.model_version} | {len(bundle.corpus)} san pham tham chieu "
          f"| {len(bundle.indexes)} product_type co chi muc")

    sample = peer_features.sample(
        min(args.sample, len(peer_features)), random_state=args.random_state
    )

    peer_identical = 0
    status_match = 0
    reason_match = 0
    recommendation_match = 0
    compared = 0
    differences: dict[str, list[float]] = {column: [] for column in COMPARED_COLUMNS}
    oof_vs_final: list[tuple[float, float]] = []
    status_changes: dict[str, int] = {}

    for _, row in sample.iterrows():
        product_id = str(row["product_id"])
        if product_id not in scores.index or product_id not in predictions.index:
            continue
        served = scorer.peer_features_row(product_input(row))

        # 1. peer identity
        if json.loads(served["peer_ids"].iloc[0]) == json.loads(row["peer_ids"]):
            peer_identical += 1

        # 3. out-of-fold against the final models
        stored = predictions.loc[product_id]
        final = scorer.predict(served).iloc[0]
        oof_vs_final.append((float(stored["reference_sales"]), float(final["reference_sales"])))

        # column-by-column drift in the assembled row
        for column in COMPARED_COLUMNS:
            if column not in served or column not in row:
                continue
            left = pd.to_numeric(pd.Series([served[column].iloc[0]]), errors="coerce").iloc[0]
            right = pd.to_numeric(pd.Series([row[column]]), errors="coerce").iloc[0]
            if np.isfinite(left) and np.isfinite(right):
                differences[column].append(abs(float(left) - float(right)))
            elif not (pd.isna(left) and pd.isna(right)):
                differences[column].append(float("inf"))

        # 2. the rules, given the pipeline's own prediction
        stored_prediction = pd.DataFrame([{
            "product_id": product_id,
            "sale_probability": stored["sale_probability"],
            "conditional_sales": stored["conditional_sales"],
            "reference_sales": stored["reference_sales"],
            "prediction_lower": stored["prediction_lower"],
            "prediction_upper": stored["prediction_upper"],
            "model_version": stored["model_version"],
        }])
        result = scorer.score(product_input(row), prediction=stored_prediction)
        expected = scores.loc[product_id]
        compared += 1
        if result["status"] == expected["status"]:
            status_match += 1
        else:
            key = f"{expected['status']} -> {result['status']}"
            status_changes[key] = status_changes.get(key, 0) + 1
        if result["status_reason"] == expected["status_reason"]:
            reason_match += 1
        if result["recommendations"] == json.loads(expected["recommendations"]):
            recommendation_match += 1

    print(f"\nso sanh {compared} san pham co trong ca hai phia")
    print(f"  peer_ids giong het        : {peer_identical}/{compared} "
          f"({100 * peer_identical / max(compared, 1):.1f}%)")
    print(f"  status giong              : {status_match}/{compared} "
          f"({100 * status_match / max(compared, 1):.1f}%)")
    print(f"  status_reason giong       : {reason_match}/{compared} "
          f"({100 * reason_match / max(compared, 1):.1f}%)")
    print(f"  de xuat giong het         : {recommendation_match}/{compared} "
          f"({100 * recommendation_match / max(compared, 1):.1f}%)")
    if status_changes:
        print("  status khac nhau:")
        for key, count in sorted(status_changes.items(), key=lambda item: -item[1]):
            print(f"     {count:4}  {key}")

    print("\nchenh lech tung cot cua dong duoc dung lai (|serving - pipeline|):")
    print(f"{'cot':34} {'n':>5} {'=0':>7} {'trung vi':>10} {'lon nhat':>12}")
    for column, values in differences.items():
        if not values:
            continue
        array = np.asarray(values, dtype=float)
        finite = array[np.isfinite(array)]
        exact = int((array == 0).sum())
        print(f"{column:34} {len(array):5} {100 * exact / len(array):6.1f}% "
              f"{np.median(finite) if finite.size else float('nan'):10.4f} "
              f"{finite.max() if finite.size else float('nan'):12.4f}")

    pairs = np.asarray(oof_vs_final, dtype=float)
    print(f"\nout-of-fold so voi model cuoi ({len(pairs)} san pham):")
    print(f"  trung vi out-of-fold : {np.median(pairs[:, 0]):.3f}")
    print(f"  trung vi model cuoi  : {np.median(pairs[:, 1]):.3f}")
    print(f"  trung vi |chenh lech|: {np.median(np.abs(pairs[:, 1] - pairs[:, 0])):.3f}")
    print(f"  model cuoi cao hon   : {100 * (pairs[:, 1] > pairs[:, 0]).mean():.1f}% san pham")
    print("  (model cuoi fit tren toan bo du lieu nen lac quan hon mot chut; "
          "voi san pham moi thi khong co lua chon out-of-fold nao)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
