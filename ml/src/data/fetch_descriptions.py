"""Re-collect full product descriptions from the Tiki product detail endpoint.

The snapshot in `data/raw/` stores a **preview**, not the description: measured
over all 41,603 rows, every value ends in an ellipsis, 70.8% sit pinned at the
196-203 character ceiling, and 906 are the bare ellipsis, meaning the product
had no description at all. `description_length` is therefore near-constant over
most of the corpus, which is why Model A barely responds to it and why the
recommendation rule cannot quote a character target
(`docs/verification/ws3-ws4-findings.md`).

The list endpoint the snapshot came from cannot fix this; only the per-product
detail endpoint carries the whole description. This module fetches it.

Two properties matter for a run of this size:

* **Resumable.** Results append to a JSONL checkpoint as they arrive, and a
  restart skips every product already recorded. A long run can be interrupted,
  rate-limited or killed without losing work.
* **Polite and sequential.** One request at a time with a fixed delay, plus
  backoff on 429 and 5xx. The point is to re-collect a field, not to extract the
  catalogue as fast as possible.

**Products delist.** The snapshot is historical, so many ids now return 404.
That is recorded as a status rather than treated as an error, and it biases what
can be recovered: a product still listed is a surviving product, which is not a
random sample. Any analysis built on the refetched field has to say so.
"""

from __future__ import annotations

import html
import json
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Iterator

import pandas as pd


DETAIL_URL = "https://tiki.vn/api/v2/products/{product_id}?platform=web&version=3"

# A generic desktop browser string. The project's own identity, the user's name
# and their email address are deliberately absent: see the privacy rule in
# AGENTS.md and the session guidance on contacting outside services.
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
)

_SCRIPT_OR_STYLE = re.compile(r"<(script|style)[^>]*>.*?</\1>", re.S | re.I)
_BLOCK_END = re.compile(r"<br\s*/?>|</p>|</div>|</li>|</tr>|</h[1-6]>", re.I)
_TAG = re.compile(r"<[^>]+>")
_HORIZONTAL_SPACE = re.compile(r"[ \t ]+")
_BLANK_LINES = re.compile(r"\n{3,}")


def plain_text(raw: str | None) -> str:
    """Readable text from the endpoint's HTML description.

    Block ends become newlines before tags are dropped, so sentences do not run
    together and the resulting length reflects what a buyer would read.
    """
    text = _SCRIPT_OR_STYLE.sub(" ", raw or "")
    text = _BLOCK_END.sub("\n", text)
    text = _TAG.sub(" ", text)
    text = html.unescape(text)
    text = _HORIZONTAL_SPACE.sub(" ", text)
    text = "\n".join(line.strip() for line in text.split("\n"))
    return _BLANK_LINES.sub("\n\n", text).strip()


@dataclass
class FetchOutcome:
    product_id: str
    status: str
    description: str = ""
    description_length: int = 0
    short_description_length: int = 0
    fetched_at: str = ""

    def as_record(self) -> dict:
        return {
            "product_id": self.product_id,
            "status": self.status,
            "description": self.description,
            "description_length": self.description_length,
            "short_description_length": self.short_description_length,
            "fetched_at": self.fetched_at,
        }


@dataclass
class DescriptionFetcher:
    """Sequential, resumable fetcher for the product detail endpoint."""

    delay_seconds: float = 0.8
    timeout_seconds: float = 20.0
    max_attempts: int = 3
    backoff_seconds: float = 5.0
    opener: object | None = None  # injected in tests
    sleep: object = time.sleep
    now: object = field(default=lambda: datetime.now(timezone.utc))

    def _open(self, url: str):
        if self.opener is not None:
            return self.opener(url)
        request = urllib.request.Request(
            url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
        )
        return urllib.request.urlopen(request, timeout=self.timeout_seconds)

    def fetch_one(self, product_id: str) -> FetchOutcome:
        """Fetch one product. Never raises: every ending is a recorded status."""
        url = DETAIL_URL.format(product_id=product_id)
        stamp = self.now().isoformat()
        for attempt in range(1, self.max_attempts + 1):
            try:
                with self._open(url) as response:
                    body = json.load(response)
            except urllib.error.HTTPError as error:
                if error.code in {404, 410}:
                    # Delisted, not a failure. Retrying cannot help.
                    return FetchOutcome(product_id, "gone", fetched_at=stamp)
                if error.code in {429, 500, 502, 503, 504} and attempt < self.max_attempts:
                    self.sleep(self.backoff_seconds * attempt)
                    continue
                return FetchOutcome(product_id, f"http_{error.code}", fetched_at=stamp)
            except Exception as error:  # noqa: BLE001 - a run must not die on one row
                if attempt < self.max_attempts:
                    self.sleep(self.backoff_seconds * attempt)
                    continue
                return FetchOutcome(product_id, f"error_{type(error).__name__}",
                                    fetched_at=stamp)
            description = plain_text(body.get("description"))
            short = (body.get("short_description") or "").strip()
            return FetchOutcome(
                product_id=product_id,
                status="ok" if description else "empty",
                description=description,
                description_length=len(description),
                short_description_length=len(short),
                fetched_at=stamp,
            )
        return FetchOutcome(product_id, "error_exhausted", fetched_at=stamp)

    def run(self, product_ids: Iterable[str], checkpoint: str | Path,
            *, progress_every: int = 250) -> dict[str, int]:
        """Fetch every id not already in ``checkpoint``, appending as it goes."""
        path = Path(checkpoint)
        path.parent.mkdir(parents=True, exist_ok=True)
        done = completed_ids(path)
        pending = [str(value) for value in product_ids if str(value) not in done]
        counts: dict[str, int] = {}
        with path.open("a", encoding="utf-8") as handle:
            for index, product_id in enumerate(pending, start=1):
                outcome = self.fetch_one(product_id)
                handle.write(json.dumps(outcome.as_record(), ensure_ascii=False) + "\n")
                handle.flush()
                counts[outcome.status] = counts.get(outcome.status, 0) + 1
                if progress_every and index % progress_every == 0:
                    print(f"  {index}/{len(pending)}  {counts}", flush=True)
                if index < len(pending):
                    self.sleep(self.delay_seconds)
        return counts


def completed_ids(checkpoint: str | Path) -> set[str]:
    """Ids already recorded, so a restart does not refetch them."""
    path = Path(checkpoint)
    if not path.exists():
        return set()
    done: set[str] = set()
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                done.add(str(json.loads(line)["product_id"]))
            except (json.JSONDecodeError, KeyError):
                # A half-written final line from a killed run; refetching that
                # one product is cheaper than discarding the checkpoint.
                continue
    return done


def read_checkpoint(checkpoint: str | Path) -> pd.DataFrame:
    """Checkpoint as a frame, one row per product, last record winning."""
    records = list(_iter_records(checkpoint))
    if not records:
        return pd.DataFrame(columns=["product_id", "status", "description",
                                     "description_length",
                                     "short_description_length", "fetched_at"])
    frame = pd.DataFrame(records)
    frame["product_id"] = frame["product_id"].astype(str)
    return frame.drop_duplicates("product_id", keep="last").reset_index(drop=True)


def _iter_records(checkpoint: str | Path) -> Iterator[dict]:
    path = Path(checkpoint)
    if not path.exists():
        return
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                continue


def coverage_report(snapshot: pd.DataFrame, refetched: pd.DataFrame) -> dict:
    """What the refetch recovered, and how the recovered set is skewed.

    ``snapshot`` needs `product_id` and `description_length`; `quantity_sold`
    enables the survivorship comparison, which is the number that decides
    whether the refetched field may be used for modelling.
    """
    snapshot = snapshot.copy()
    snapshot["product_id"] = snapshot["product_id"].astype(str)
    merged = snapshot.merge(refetched, on="product_id", how="left",
                            suffixes=("_snapshot", "_refetched"))
    recovered = merged["status"].eq("ok")
    report: dict = {
        "products_in_snapshot": int(len(snapshot)),
        "attempted": int(merged["status"].notna().sum()),
        "recovered": int(recovered.sum()),
        "status_counts": {str(key): int(value) for key, value
                          in merged["status"].value_counts(dropna=False).items()},
    }
    if recovered.any():
        old = pd.to_numeric(merged.loc[recovered, "description_length_snapshot"],
                            errors="coerce")
        new = pd.to_numeric(merged.loc[recovered, "description_length_refetched"],
                            errors="coerce")
        report["median_length_snapshot"] = float(old.median())
        report["median_length_refetched"] = float(new.median())
        report["share_longer_than_snapshot"] = float((new > old).mean())
        report["share_at_old_ceiling"] = float((old >= 196).mean())
    if "quantity_sold" in merged.columns:
        sold = pd.to_numeric(merged["quantity_sold"], errors="coerce").fillna(0)
        attempted = merged["status"].notna()
        report["survivorship"] = {
            "share_with_sales_recovered": float((sold[recovered] > 0).mean())
            if recovered.any() else None,
            "share_with_sales_lost": float((sold[attempted & ~recovered] > 0).mean())
            if (attempted & ~recovered).any() else None,
            "note": (
                "A product still listed is a surviving product. If these two "
                "shares differ, the recovered descriptions are not a random "
                "sample and any model trained on them inherits that skew."
            ),
        }
    return report
