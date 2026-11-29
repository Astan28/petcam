"""The video loop: frames in, forbidden-zone events out to the API.

It runs beside the sound loop, in its own thread with its own video-only stream connection. The
sound loop sends the heartbeats; this loop only reports events, through the same EventReporter.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable, Iterable, Iterator

import numpy as np

from petcam_detector.api import ApiClient
from petcam_detector.reporter import EventReporter
from petcam_detector.zone_events import Detection, Zone, ZoneChange, ZoneEvents, ZoneSettings

RECONNECT_SECONDS = 5.0

log = logging.getLogger("petcam.detector")


class VideoWatcher:
    def __init__(
        self,
        *,
        zones: list[Zone],
        settings: ZoneSettings,
        open_stream: Callable[[], Iterable[np.ndarray]],
        detect: Callable[[np.ndarray], list[Detection]],
        api: ApiClient,
        clock: Callable[[], float],
        sleep: Callable[[float], None],
    ):
        self._events = ZoneEvents(zones, settings)
        self._open_stream = open_stream
        self._detect = detect
        self._reporter = EventReporter(api, clock)
        self._clock = clock
        self._sleep = sleep
        self._connected = False
        self._stopping = threading.Event()

    def run(self, keep_going: Callable[[], bool] = lambda: True) -> None:
        while keep_going() and not self._stopping.is_set():
            try:
                stream: Iterator[np.ndarray] = iter(self._open_stream())
            except Exception as error:  # PyAV raises many kinds; all mean "no video now"
                self._lost(f"cannot open the video: {error}")
                continue
            while not self._stopping.is_set():
                try:
                    frame = next(stream)
                except StopIteration:
                    self._lost("the video ended")
                    break
                except Exception as error:
                    self._lost(f"the video failed: {error}")
                    break
                self._on_frame(frame)

    def stop(self) -> None:
        """Stops the loop (it ends after the frame it is on) and ends any open event, so nothing stays
        ongoing in the API after the detector stops."""
        self._stopping.set()
        self._send(self._events.finish())

    def _on_frame(self, frame: np.ndarray) -> None:
        if not self._connected:
            self._connected = True
            log.info("watching the video for the forbidden zone")
        self._send(self._events.feed(self._clock(), self._detect(frame)))
        for event in self._events.ongoing():
            self._reporter.still_going(event.zone, event.peak)

    def _lost(self, reason: str) -> None:
        if self._connected:
            log.warning("%s; retrying every %.0f s", reason, RECONNECT_SECONDS)
        self._connected = False
        self._send(self._events.finish())
        self._sleep(RECONNECT_SECONDS)

    def _send(self, changes: list[ZoneChange]) -> None:
        for change in changes:
            event = change.event
            if change.kind == "opened":
                log.info("dog in zone %r (score %.2f)", event.zone, event.peak)
                self._reporter.started(event.zone, "forbidden-zone", event.start, event.peak, zone=event.zone)
            else:
                log.info("dog left zone %r after %.1f s", event.zone, event.end - event.start)
                self._reporter.ended(event.zone, event.end, event.peak)
