"""Finds dogs in a frame with EfficientDet-Lite2 (Google, Apache 2.0, trained on COCO), run with LiteRT.

This is the TensorFlow Hub version with post-processing built in: it takes 448x448 RGB pixels and
returns up to 25 boxes with classes and scores. The model file is downloaded on first use and
checked against a known checksum, like YAMNet.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

from petcam_detector.model import ensure_model
from petcam_detector.zone_events import Detection

MODEL_URL = "https://tfhub.dev/tensorflow/lite-model/efficientdet/lite2/detection/metadata/1?lite-format=tflite"
MODEL_SHA256 = "6fd32c84ab1eb0f7e7f3a7a20a20d7df1530daa8378728f7c79571096286bd52"
INPUT_SIZE = 448
DOG_CLASS = 17  # COCO label map, counted from 0


class DogDetector:
    """Takes a 448x448 RGB frame (the whole picture, squeezed, so coordinates map straight back) and
    returns every dog it sees, with boxes from 0 to 1."""

    def __init__(self, model_path: Path, min_score: float = 0.2):
        from ai_edge_litert.interpreter import Interpreter  # heavy import, only when really used

        self._interpreter = Interpreter(model_path=str(ensure_model(model_path, MODEL_URL, MODEL_SHA256)), num_threads=4)
        self._interpreter.allocate_tensors()
        self._input = self._interpreter.get_input_details()[0]["index"]
        outputs = {d["name"]: d["index"] for d in self._interpreter.get_output_details()}
        # boxes (top, left, bottom, right), classes, scores, count
        self._boxes, self._classes, self._scores = (outputs[f"StatefulPartitionedCall:{i}"] for i in (3, 2, 1))
        self._min_score = min_score

    def __call__(self, frame: np.ndarray) -> list[Detection]:
        self._interpreter.set_tensor(self._input, frame[np.newaxis].astype(np.uint8))
        self._interpreter.invoke()
        boxes = self._interpreter.get_tensor(self._boxes)[0]
        classes = self._interpreter.get_tensor(self._classes)[0]
        scores = self._interpreter.get_tensor(self._scores)[0]
        found = []
        for (top, left, bottom, right), cls, score in zip(boxes, classes, scores):
            if int(cls) == DOG_CLASS and score >= self._min_score:
                box = tuple(float(np.clip(v, 0.0, 1.0)) for v in (left, top, right, bottom))
                found.append(Detection(box=box, score=float(score)))
        return found
