"""Audio from the stream as YAMNet windows: float32 mono 16 kHz, 15600 samples, every 7800 samples."""

from __future__ import annotations

from collections.abc import Iterator

import av
import numpy as np

RATE = 16_000
WINDOW = 15_600  # 0.975 s, what the TFLite model takes per call
HOP = 7_800  # half a window, like the model's own framing

TIMEOUT_SECONDS = 5.0  # no audio for this long means the stream is lost


def open_stream(url: str) -> Iterator[np.ndarray]:
    """Connects now (raising if it cannot) and returns the windows as they arrive.

    Asks MediaMTX for the audio track only. Reading fails after 5 s without data, which the
    detector reports as a lost stream.
    """
    options = {"rtsp_transport": "tcp", "allowed_media_types": "audio"} if url.startswith("rtsp://") else {}
    container = av.open(url, options=options, timeout=(TIMEOUT_SECONDS, TIMEOUT_SECONDS))
    return _windows(container)


def _windows(container) -> Iterator[np.ndarray]:
    try:
        resampler = av.AudioResampler(format="flt", layout="mono", rate=RATE)
        buffer = np.zeros(0, dtype=np.float32)
        for frame in container.decode(audio=0):
            for out in resampler.resample(frame):
                buffer = np.concatenate([buffer, out.to_ndarray().reshape(-1)])
            while len(buffer) >= WINDOW:
                yield buffer[:WINDOW]
                buffer = buffer[HOP:]
    finally:
        container.close()
