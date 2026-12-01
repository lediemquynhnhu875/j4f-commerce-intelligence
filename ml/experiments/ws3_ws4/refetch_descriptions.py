"""Runner for the description refetch. See ml/src/data/fetch_descriptions.py.

    export AISC_DATA_ROOT="$HOME/Desktop/COMPETITION/AISC 2026"
    python ml/experiments/ws3_ws4/refetch_descriptions.py --limit 200   # probe
    python ml/experiments/ws3_ws4/refetch_descriptions.py               # full run

Resumable: stop it whenever and run it again. Results append to
`$WS_OUT/descriptions.jsonl`; `--report` prints the coverage summary from
whatever has been collected so far without fetching anything.

Nothing here writes to the snapshot. The refetched field lands beside it, so a
decision to adopt it stays a separate, reviewed step.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from ml.src.data.fetch_descriptions import (  # noqa: E402
    DescriptionFetcher,
    completed_ids,
    coverage_report,
    read_checkpoint,
)


def snapshot_frame(run_dir: Path) -> pd.DataFrame:
    frame = pd.read_csv(run_dir / "clean_products.csv", low_memory=False,
                        usecols=["product_id", "description_length", "quantity_sold"])
    frame["product_id"] = frame["product_id"].astype(str)
    return frame


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=0,
                        help="fetch at most this many new products (0 = all)")
    parser.add_argument("--delay", type=float, default=0.8,
                        help="seconds between requests (default 0.8)")
    parser.add_argument("--sample", type=int, default=0,
                        help="draw a random sample of this size instead of the "
                             "catalogue order, for an unbiased coverage estimate")
    parser.add_argument("--report", action="store_true",
                        help="print the coverage report and exit without fetching")
    parser.add_argument("--checkpoint", default="")
    args = parser.parse_args()

    data_root = os.environ.get("AISC_DATA_ROOT")
    if not data_root:
        print("Set AISC_DATA_ROOT to the AISC 2026 data checkout; see README.md")
        return 2
    run_dir = Path(data_root) / "j4f-commerce-intelligence 23.25.32" / "data" / "processed" / "taxonomy_v2_run"
    out_dir = Path(os.environ.get("WS_OUT", "tmp/ws/out"))
    checkpoint = Path(args.checkpoint) if args.checkpoint else out_dir / "descriptions.jsonl"

    snapshot = snapshot_frame(run_dir)

    if not args.report:
        ids = snapshot["product_id"]
        if args.sample:
            ids = snapshot.sample(min(args.sample, len(snapshot)),
                                  random_state=11)["product_id"]
        pending = [value for value in ids if value not in completed_ids(checkpoint)]
        if args.limit:
            pending = pending[: args.limit]
        print(f"san pham trong snapshot: {len(snapshot)} | da co: "
              f"{len(completed_ids(checkpoint))} | se lay: {len(pending)}")
        if pending:
            estimate = len(pending) * args.delay / 60.0
            print(f"uoc tinh: {estimate:.0f} phut o nhip {args.delay}s/request")
            counts = DescriptionFetcher(delay_seconds=args.delay).run(pending, checkpoint)
            print("ket qua:", counts)

    refetched = read_checkpoint(checkpoint)
    if refetched.empty:
        print("chua co du lieu nao trong checkpoint")
        return 0
    report = coverage_report(snapshot, refetched)
    print("\n--- bao cao do phu ---")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    report_path = checkpoint.with_suffix(".report.json")
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2),
                           encoding="utf-8")
    print(f"\n-> {report_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
