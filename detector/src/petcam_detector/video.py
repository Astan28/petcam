"""Frames from the stream for the dog detector: 448x448 RGB, about 2 a second."""

from __future__ import annotations

from collections.abc import Iterator

import av
import numpy as np

from petcam_detector.dog_model import INPUT_SIZE

EVERY_SECONDS = 0.5
TIMEOUT_SECONDS = 5.0


def open_stream(url: str, every: float = EVERY_SECONDS, size: int = INPUT_SIZE) -> Iterator[np.ndarray]:
    """Connects now (raising if it cannot) and returns a frame every `every` seconds of video.

    Asks MediaMTX for the video track only. Every frame must still be decoded (each depends on the
    ones before it), but only the ones handed over are scaled and converted. The whole picture is
    squeezed to a square, so the detector's 0-to-1 coordinates are the picture's own.
    """
    options = {"rtsp_transport": "tcp", "allowed_media_types": "video"} if url.startswith("rtsp://") else {}
    container = av.open(url, options=options, timeout=(TIMEOUT_SECONDS, TIMEOUT_SECONDS))
    return _frames(container, every, size)


def _frames(container, every: float, size: int) -> Iterator[np.ndarray]:
    try:
        stream = container.streams.video[0]
        stream.thread_type = "AUTO"
        last = None
        for frame in container.decode(stream):
            t = frame.time
            if t is None or last is None or t - last >= every or t < last:
                last = t
                yield frame.to_ndarray(width=size, height=size, format="rgb24")
    finally:
        container.close()
