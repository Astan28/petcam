"""YAMNet, Google's audio event classifier (521 AudioSet classes), run with LiteRT.

The model file is not in git: it is downloaded from the official address on first use and checked
against a known checksum.
"""

from __future__ import annotations

import hashlib
import logging
import urllib.request
from pathlib import Path

import numpy as np

MODEL_URL = "https://tfhub.dev/google/lite-model/yamnet/classification/tflite/1?lite-format=tflite"
MODEL_SHA256 = "10c95ea3eb9a7bb4cb8bddf6feb023250381008177ac162ce169694d05c317de"

# Class indices in yamnet_class_map.csv
BARK_CLASSES = [69, 70, 71, 72, 73, 74]  # Dog, Bark, Yip, Howl, Bow-wow, Growling
CRASH_CLASSES = [352, 430, 434, 435, 437, 454, 455, 460, 463, 464]
# Slam, Boom, Crack, Glass, Shatter, Thump/thud, Thunk, Bang, Smash/crash, Breaking

log = logging.getLogger("petcam.detector")


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def ensure_model(path: Path, url: str = MODEL_URL, sha256: str = MODEL_SHA256) -> Path:
    """Returns the path of a verified model file, downloading it first if needed."""
    if path.exists() and _sha256(path) == sha256:
        return path
    log.info("downloading the model %s to %s", path.name, path)
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=120) as response:
        partial.write_bytes(response.read())
    if _sha256(partial) != sha256:
        partial.unlink()
        raise RuntimeError(f"the downloaded model {path.name} does not match its checksum; not using it")
    partial.replace(path)
    return path


class Yamnet:
    """Scores one 0.975 s window: the strongest barking class and the strongest crash class."""

    def __init__(self, model_path: Path):
        from ai_edge_litert.interpreter import Interpreter  # heavy import, only when really used

        self._interpreter = Interpreter(model_path=str(ensure_model(model_path)))
        self._interpreter.allocate_tensors()
        self._input = self._interpreter.get_input_details()[0]
        self._output = self._interpreter.get_output_details()[0]

    def __call__(self, samples: np.ndarray) -> tuple[float, float]:
        self._interpreter.set_tensor(self._input["index"], samples.reshape(self._input["shape"]).astype(np.float32))
        self._interpreter.invoke()
        scores = self._interpreter.get_tensor(self._output["index"]).reshape(-1)
        return float(scores[BARK_CLASSES].max()), float(scores[CRASH_CLASSES].max())
