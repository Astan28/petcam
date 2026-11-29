"""Entry point: `uv run petcam-detector` (start-session.ps1 runs it)."""

from __future__ import annotations

import logging
import os
import signal
import sys
import threading
import time
from pathlib import Path

from petcam_detector import audio, video
from petcam_detector.api import ApiClient
from petcam_detector.config import ConfigError, load_config, load_zones
from petcam_detector.detector import Detector
from petcam_detector.model import Yamnet
from petcam_detector.video_watcher import VideoWatcher

DETECTOR_DIR = Path(__file__).resolve().parents[2]
CONFIG_DIR = DETECTOR_DIR.parent / "config"
DEFAULT_CONFIG = CONFIG_DIR / "detector.json"
DEFAULT_ZONES = CONFIG_DIR / "zones.json"
CONFIG_DEFAULTS = CONFIG_DIR / "defaults" / "detector.json"
ZONES_DEFAULTS = CONFIG_DIR / "defaults" / "zones.json"
MODEL_PATH = DETECTOR_DIR / "models" / "yamnet.tflite"
DOG_MODEL_PATH = DETECTOR_DIR / "models" / "efficientdet_lite2.tflite"

log = logging.getLogger("petcam.detector")


def _stop_on(signum, frame):
    raise KeyboardInterrupt


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s detector %(levelname)s %(message)s")
    try:
        config = load_config(Path(os.environ.get("PETCAM_DETECTOR_CONFIG", DEFAULT_CONFIG)), CONFIG_DEFAULTS)
        zones = load_zones(Path(os.environ.get("PETCAM_ZONES", DEFAULT_ZONES)), ZONES_DEFAULTS)
        classify = Yamnet(MODEL_PATH)
        detect_dogs = None
        if zones:
            from petcam_detector.dog_model import DogDetector

            detect_dogs = DogDetector(DOG_MODEL_PATH)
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
    watcher = None
    if detect_dogs is not None:
        watcher = VideoWatcher(
            zones=zones,
            settings=config.zone_settings,
            open_stream=lambda: video.open_stream(config.stream_url),
            detect=detect_dogs,
            api=ApiClient(config.api_url),
            clock=time.time,
            sleep=time.sleep,
        )
        threading.Thread(target=watcher.run, name="video", daemon=True).start()
        log.info("watching for the dog in: %s", ", ".join(zone.name for zone in zones))
    else:
        log.info("no forbidden zones in config/zones.json, so the video is not watched")

    log.info("started: listening to %s, reporting to %s", config.stream_url, config.api_url)
    try:
        detector.run()
    except KeyboardInterrupt:
        log.info("stopping")
        detector.stop()
        if watcher is not None:
            watcher.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
