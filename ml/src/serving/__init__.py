"""Load a frozen model version and score one product on demand."""

from ml.src.serving.bundle import (
    SERVING_BUNDLE_FILE,
    ServingBundle,
    build_serving_bundle,
    load_serving_bundle,
    save_serving_bundle,
)
from ml.src.serving.scorer import ProductScorer

__all__ = [
    "SERVING_BUNDLE_FILE",
    "ServingBundle",
    "ProductScorer",
    "build_serving_bundle",
    "load_serving_bundle",
    "save_serving_bundle",
]
