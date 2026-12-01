from __future__ import annotations

import unittest

import numpy as np

from ml.src.scoring.intervals import (
    MondrianLowerBound,
    conformal_quantile,
    coverage_by_stratum,
    empirical_coverage,
)


class ConformalQuantileTest(unittest.TestCase):
    def test_uses_the_finite_sample_order_statistic(self) -> None:
        # n = 9, alpha = 0.1 -> ceil(10 * 0.9) = 9 -> the largest value.
        values = np.arange(1.0, 10.0)
        self.assertEqual(conformal_quantile(values, 0.1), 9.0)

    def test_falls_back_to_the_maximum_when_the_sample_is_too_small(self) -> None:
        # n = 4 cannot support 90% coverage, so the widest gap is the honest answer.
        self.assertEqual(conformal_quantile(np.array([1.0, 2.0, 3.0, 4.0]), 0.1), 4.0)

    def test_ignores_non_finite_values(self) -> None:
        values = np.array([1.0, np.nan, 2.0, np.inf, 3.0])
        self.assertEqual(conformal_quantile(values, 0.5), 2.0)

    def test_returns_none_without_usable_values(self) -> None:
        self.assertIsNone(conformal_quantile(np.array([np.nan, np.inf]), 0.1))


class MondrianLowerBoundTest(unittest.TestCase):
    def setUp(self) -> None:
        # Two populations: low-probability products are predictable (small error),
        # high-probability ones are not. A single global radius cannot serve both.
        rng = np.random.default_rng(7)
        quiet = 600
        loud = 600
        self.probability = np.concatenate([np.full(quiet, 0.2), np.full(loud, 0.8)])
        self.reference = np.concatenate([np.full(quiet, 40.0), np.full(loud, 40.0)])
        self.observed = np.concatenate(
            [
                np.expm1(np.log1p(40.0) - np.abs(rng.normal(0, 0.1, quiet))),
                np.expm1(np.log1p(40.0) - np.abs(rng.normal(0, 1.5, loud))),
            ]
        )

    def _fitted(self, **kwargs) -> MondrianLowerBound:
        return MondrianLowerBound(strata=2, minimum_rows=50, **kwargs).fit(
            self.observed, self.reference, self.probability
        )

    def test_gives_the_unpredictable_stratum_a_wider_radius(self) -> None:
        bound = self._fitted()
        quiet_radius = bound.radius_for(np.array([0.2]))[0]
        loud_radius = bound.radius_for(np.array([0.8]))[0]
        self.assertLess(quiet_radius, loud_radius)

    def test_reaches_the_target_coverage_in_every_stratum(self) -> None:
        bound = self._fitted()
        lower = bound.lower_bound(self.reference, self.probability)
        for stratum in coverage_by_stratum(self.observed, lower, self.probability, bound):
            self.assertGreaterEqual(stratum["coverage"], 0.85, stratum)

    def test_a_global_radius_misses_conditional_coverage(self) -> None:
        # The regression this module exists to fix: one radius over-covers the
        # predictable stratum and under-covers the unpredictable one.
        shortfall = np.log1p(self.reference) - np.log1p(self.observed)
        radius = conformal_quantile(shortfall, 0.1)
        lower = np.maximum(0.0, np.expm1(np.log1p(self.reference) - radius))
        quiet = self.probability < 0.5
        self.assertGreater(empirical_coverage(self.observed[quiet], lower[quiet]), 0.98)
        self.assertLess(empirical_coverage(self.observed[~quiet], lower[~quiet]), 0.90)

    def test_lower_bound_never_goes_negative(self) -> None:
        bound = self._fitted()
        lower = bound.lower_bound(np.zeros(4), np.array([0.2, 0.2, 0.8, 0.8]))
        self.assertTrue(np.all(lower >= 0.0))

    def test_small_strata_fall_back_to_the_global_radius(self) -> None:
        bound = MondrianLowerBound(strata=2, minimum_rows=10_000).fit(
            self.observed, self.reference, self.probability
        )
        self.assertEqual(bound.fallback_strata_, 2)
        self.assertTrue(np.allclose(bound.radius_, bound.global_radius_))

    def test_requires_calibration_before_use(self) -> None:
        with self.assertRaises(ValueError):
            MondrianLowerBound().lower_bound(np.array([1.0]), np.array([0.5]))

    def test_rejects_empty_calibration_data(self) -> None:
        with self.assertRaises(ValueError):
            MondrianLowerBound().fit(np.array([np.nan]), np.array([np.nan]), np.array([np.nan]))

    def test_manifest_records_what_was_calibrated(self) -> None:
        manifest = self._fitted().manifest()
        self.assertEqual(manifest["method"], "one_sided_mondrian_conformal")
        self.assertEqual(manifest["target_coverage"], 0.90)
        self.assertEqual(len(manifest["radius_log1p_by_stratum"]), 2)


if __name__ == "__main__":
    unittest.main()
