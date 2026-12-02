from __future__ import annotations

import io
import json
import tempfile
import unittest
import urllib.error
from pathlib import Path

import pandas as pd

from ml.src.data.fetch_descriptions import (
    DescriptionFetcher,
    completed_ids,
    coverage_report,
    plain_text,
    read_checkpoint,
)


class FakeResponse(io.StringIO):
    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *args) -> None:
        self.close()


def responder(script: dict[str, object]):
    """Opener that answers per product id, so each test states its own case."""
    calls: list[str] = []

    def opener(url: str):
        calls.append(url)
        product_id = url.split("/products/")[1].split("?")[0]
        answer = script[product_id]
        if isinstance(answer, Exception):
            raise answer
        if callable(answer):
            answer = answer(len([one for one in calls if product_id in one]))
            if isinstance(answer, Exception):
                raise answer
        return FakeResponse(json.dumps(answer))

    opener.calls = calls  # type: ignore[attr-defined]
    return opener


class PlainTextTest(unittest.TestCase):
    def test_block_ends_become_newlines_so_sentences_do_not_merge(self) -> None:
        text = plain_text("<p>Chất liệu: da</p><p>Kích thước: 20cm</p>")
        self.assertIn("Chất liệu: da", text)
        self.assertIn("Kích thước: 20cm", text)
        self.assertNotIn("daKích", text)

    def test_drops_scripts_and_styles_entirely(self) -> None:
        text = plain_text("<style>p{color:red}</style>Mô tả<script>x=1</script>")
        self.assertEqual(text, "Mô tả")

    def test_unescapes_entities(self) -> None:
        self.assertEqual(plain_text("Da&nbsp;b&#242;"), "Da bò")

    def test_handles_none_and_empty(self) -> None:
        self.assertEqual(plain_text(None), "")
        self.assertEqual(plain_text(""), "")

    def test_collapses_runs_of_blank_lines(self) -> None:
        self.assertEqual(plain_text("<p>a</p><br><br><br><p>b</p>"), "a\n\nb")


class FetchOneTest(unittest.TestCase):
    def fetcher(self, script: dict[str, object], **kwargs) -> DescriptionFetcher:
        self.opener = responder(script)
        return DescriptionFetcher(opener=self.opener, sleep=lambda _: None,
                                  delay_seconds=0, backoff_seconds=0, **kwargs)

    def test_reads_the_full_description_and_its_length(self) -> None:
        body = {"description": "<p>" + "a" * 900 + "</p>", "short_description": "ngắn"}
        outcome = self.fetcher({"1": body}).fetch_one("1")
        self.assertEqual(outcome.status, "ok")
        self.assertEqual(outcome.description_length, 900)
        self.assertEqual(outcome.short_description_length, 4)

    def test_a_delisted_product_is_a_status_not_an_error(self) -> None:
        gone = urllib.error.HTTPError("u", 404, "Not Found", {}, None)  # type: ignore[arg-type]
        outcome = self.fetcher({"1": gone}).fetch_one("1")
        self.assertEqual(outcome.status, "gone")
        # Retrying a 404 cannot help, so it must be attempted exactly once.
        self.assertEqual(len(self.opener.calls), 1)

    def test_rate_limiting_is_retried_then_succeeds(self) -> None:
        attempts: list[int] = []

        def answer(_: int):
            attempts.append(1)
            if len(attempts) < 3:
                return urllib.error.HTTPError("u", 429, "Too Many", {}, None)  # type: ignore[arg-type]
            return {"description": "<p>xong</p>"}

        outcome = self.fetcher({"1": answer}).fetch_one("1")
        self.assertEqual(outcome.status, "ok")
        self.assertEqual(outcome.description, "xong")

    def test_a_persistent_server_error_is_recorded_not_raised(self) -> None:
        error = urllib.error.HTTPError("u", 503, "Unavailable", {}, None)  # type: ignore[arg-type]
        outcome = self.fetcher({"1": error}).fetch_one("1")
        self.assertEqual(outcome.status, "http_503")

    def test_a_transport_failure_is_recorded_not_raised(self) -> None:
        outcome = self.fetcher({"1": TimeoutError("slow")}).fetch_one("1")
        self.assertEqual(outcome.status, "error_TimeoutError")

    def test_a_product_with_no_description_is_marked_empty(self) -> None:
        outcome = self.fetcher({"1": {"description": "", "short_description": ""}}).fetch_one("1")
        self.assertEqual(outcome.status, "empty")
        self.assertEqual(outcome.description_length, 0)


class ResumeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.checkpoint = Path(self.temp.name) / "desc.jsonl"

    def tearDown(self) -> None:
        self.temp.cleanup()

    def script(self) -> dict[str, object]:
        return {str(index): {"description": f"<p>mo ta {index}</p>"} for index in range(1, 6)}

    def test_a_restart_skips_what_is_already_recorded(self) -> None:
        opener = responder(self.script())
        fetcher = DescriptionFetcher(opener=opener, sleep=lambda _: None,
                                     delay_seconds=0, backoff_seconds=0)
        fetcher.run(["1", "2", "3"], self.checkpoint, progress_every=0)
        self.assertEqual(len(opener.calls), 3)

        opener_two = responder(self.script())
        resumed = DescriptionFetcher(opener=opener_two, sleep=lambda _: None,
                                     delay_seconds=0, backoff_seconds=0)
        counts = resumed.run(["1", "2", "3", "4", "5"], self.checkpoint, progress_every=0)
        # Only the two new ids are requested the second time.
        self.assertEqual(len(opener_two.calls), 2)
        self.assertEqual(counts, {"ok": 2})
        self.assertEqual(len(completed_ids(self.checkpoint)), 5)

    def test_a_half_written_final_line_does_not_break_the_resume(self) -> None:
        # A killed run can leave a truncated line; it must be ignored, not fatal.
        self.checkpoint.write_text(
            json.dumps({"product_id": "1", "status": "ok"}) + "\n{\"product_id\": \"2\"",
            encoding="utf-8")
        self.assertEqual(completed_ids(self.checkpoint), {"1"})
        self.assertEqual(len(read_checkpoint(self.checkpoint)), 1)

    def test_read_checkpoint_keeps_the_last_record_per_product(self) -> None:
        lines = [json.dumps({"product_id": "1", "status": "http_503",
                             "description_length": 0}),
                 json.dumps({"product_id": "1", "status": "ok",
                             "description_length": 700})]
        self.checkpoint.write_text("\n".join(lines) + "\n", encoding="utf-8")
        frame = read_checkpoint(self.checkpoint)
        self.assertEqual(len(frame), 1)
        self.assertEqual(frame.iloc[0]["status"], "ok")

    def test_missing_checkpoint_reads_as_empty(self) -> None:
        self.assertEqual(completed_ids(self.checkpoint), set())
        self.assertTrue(read_checkpoint(self.checkpoint).empty)


class CoverageReportTest(unittest.TestCase):
    def setUp(self) -> None:
        self.snapshot = pd.DataFrame({
            "product_id": ["1", "2", "3", "4"],
            "description_length": [200, 198, 50, 203],
            "quantity_sold": [40, 0, 0, 12],
        })
        self.refetched = pd.DataFrame({
            "product_id": ["1", "2", "3", "4"],
            "status": ["ok", "gone", "gone", "ok"],
            "description_length": [1500, 0, 0, 900],
        })

    def test_counts_what_was_recovered(self) -> None:
        report = coverage_report(self.snapshot, self.refetched)
        self.assertEqual(report["products_in_snapshot"], 4)
        self.assertEqual(report["recovered"], 2)
        self.assertEqual(report["status_counts"]["gone"], 2)

    def test_measures_how_much_the_snapshot_understated_the_length(self) -> None:
        report = coverage_report(self.snapshot, self.refetched)
        self.assertEqual(report["median_length_snapshot"], 201.5)
        self.assertEqual(report["median_length_refetched"], 1200.0)
        self.assertEqual(report["share_longer_than_snapshot"], 1.0)

    def test_reports_the_survivorship_skew(self) -> None:
        # Both recovered products sold; neither lost one did. A report that hid
        # this would invite training on a biased subset.
        report = coverage_report(self.snapshot, self.refetched)
        self.assertEqual(report["survivorship"]["share_with_sales_recovered"], 1.0)
        self.assertEqual(report["survivorship"]["share_with_sales_lost"], 0.0)
        self.assertIn("surviving product", report["survivorship"]["note"])

    def test_handles_a_run_that_recovered_nothing(self) -> None:
        nothing = self.refetched.assign(status="gone")
        report = coverage_report(self.snapshot, nothing)
        self.assertEqual(report["recovered"], 0)
        self.assertNotIn("median_length_refetched", report)
        self.assertIsNone(report["survivorship"]["share_with_sales_recovered"])


if __name__ == "__main__":
    unittest.main()
