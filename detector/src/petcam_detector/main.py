"""Entry point: `uv run petcam-detector` (start-session.ps1 runs it)."""

from __future__ import annotations

import logging
import os
import signal
import sys
import time
from pathlib import Path

from petcam_detector import audio
from petcam_detector.api import ApiClient
from petcam_detector.config import ConfigError, load_config
from petcam_detector.detector import Detector
from petcam_detector.model import Yamnet

DETECTOR_DIR = Path(__file__).resolve().parents[2]
DEFAULT_CONFIG = DETECTOR_DIR.parent / "config" / "detector.json"
MODEL_PATH = DETECTOR_DIR / "models" / "yamnet.tflite"

log = logging.getLogger("petcam.detector")


def _stop_on(signum, frame):
    raise KeyboardInterrupt


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s detector %(levelname)s %(message)s")
    try:
        config = load_config(Path(os.environ.get("PETCAM_DETECTOR_CONFIG", DEFAULT_CONFIG)))
        classify = Yamnet(MODEL_PATH)
    except (ConfigError, RuntimeError, OSError) as error:
        log.error("%s", error)
        return 1

    # Ctrl+C arrives as KeyboardInterrupt; closing the window or being stopped, as these signals.
    for name in ("SIGTERM", "SIGBREAK"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), _stop_on)

    detector = Detector(
        settings=config.events,
        open_stream=lambda: audio.open_stream(config.stream_url),
        classify=classify,
        api=ApiClient(config.api_url),
        clock=time.time,
        sleep=time.sleep,
    )
    log.info("started: listening to %s, reporting to %s", config.stream_url, config.api_url)
    try:
        detector.run()
    except KeyboardInterrupt:
        log.info("stopping")
        detector.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
