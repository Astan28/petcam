"""The detector loop: audio windows in, events and heartbeats out to the API.

It only detects (docs/adr/0002): whether an event becomes an alert is the API's decision, made from
the updates sent here every 2 s.
"""

from __future__ import annotations

import logging
import math
from collections.abc import Callable, Iterable, Iterator
from datetime import UTC, datetime

import numpy as np

from petcam_detector.api import ApiClient, ApiError
from petcam_detector.sound_events import WINDOW_SECONDS, Change, Event, EventSettings, EventType, SoundEvents

HEARTBEAT_SECONDS = 2.0  # also how often an ongoing event is updated
RECONNECT_SECONDS = 5.0

log = logging.getLogger("petcam.detector")


def iso(t: float) -> str:
    """Seconds since the epoch as the API's timestamps: UTC, milliseconds."""
    return datetime.fromtimestamp(round(t, 3), UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def level_db(samples: np.ndarray) -> float:
    rms = float(np.sqrt(np.mean(np.square(samples, dtype=np.float64))))
    return 20 * math.log10(rms + 1e-9)


class Detector:
    def __init__(
        self,
        *,
        settings: dict[EventType, EventSettings],
        open_stream: Callable[[], Iterable[np.ndarray]],
        classify: Callable[[np.ndarray], tuple[float, float]],
        api: ApiClient,
        clock: Callable[[], float],
        sleep: Callable[[float], None],
    ):
        self._events = SoundEvents(settings)
        self._open_stream = open_stream
        self._classify = classify
        self._api = api
        self._clock = clock
        self._sleep = sleep
        self._ids: dict[EventType, str | None] = {}  # None: the report failed, so no updates
        self._last_sent: dict[EventType, float] = {}
        self._last_heartbeat: float | None = None
        self._connected = False

    def run(self, keep_going: Callable[[], bool] = lambda: True) -> None:
        while keep_going():
            try:
                stream: Iterator[np.ndarray] = iter(self._open_stream())
            except Exception as error:  # PyAV raises many kinds; all mean "no stream now"
                self._stream_lost(f"cannot open the stream: {error}")
                continue
            while True:
                try:
                    samples = next(stream)
                except StopIteration:
                    self._stream_lost("the stream ended")
                    break
                except Exception as error:
                    self._stream_lost(f"the stream failed: {error}")
                    break
                self._on_window(samples)

    def stop(self) -> None:
        """Ends any open event, so nothing stays ongoing in the API after the detector stops."""
        self._send_changes(self._events.finish())

    def _on_window(self, samples: np.ndarray) -> None:
        now = self._clock()
        if not self._connected:
            self._connected = True
            log.info("listening to the stream")
        bark, crash = self._classify(samples)
        self._send_changes(self._events.feed(now - WINDOW_SECONDS, bark, crash, level_db(samples)))
        for event in self._events.ongoing():
            if now - self._last_sent[event.type] >= HEARTBEAT_SECONDS:
                self._last_sent[event.type] = now
                self._update(event, {"confidence": round(event.peak, 3)})
        if self._last_heartbeat is None or now - self._last_heartbeat >= HEARTBEAT_SECONDS:
            self._heartbeat(True)

    def _stream_lost(self, reason: str) -> None:
        if self._connected or self._last_heartbeat is None:
            log.warning("%s; retrying every %.0f s", reason, RECONNECT_SECONDS)
        self._connected = False
        self._send_changes(self._events.finish())
        self._heartbeat(False)
        self._sleep(RECONNECT_SECONDS)

    def _send_changes(self, changes: list[Change]) -> None:
        for change in changes:
            event = change.event
            if change.kind == "opened":
                log.info("%s started (score %.2f)", event.type, event.peak)
                self._last_sent[event.type] = self._clock()
                try:
                    self._ids[event.type] = self._api.report(event.type, iso(event.start), round(event.peak, 3))
                except ApiError as error:
                    self._ids[event.type] = None
                    log.warning("could not report %s, dropping it: %s", event.type, error)
            else:
                log.info("%s ended after %.1f s (peak %.2f)", event.type, event.end - event.start, event.peak)
                self._update(event, {"endedAt": iso(event.end), "confidence": round(event.peak, 3)})
                self._ids.pop(event.type, None)

    def _update(self, event: Event, body: dict) -> None:
        event_id = self._ids.get(event.type)
        if event_id is None:
            return
        try:
            self._api.update(event_id, body)
        except ApiError as error:
            log.warning("could not update %s: %s", event.type, error)

    def _heartbeat(self, stream_ok: bool) -> None:
        self._last_heartbeat = self._clock()
        try:
            self._api.heartbeat(stream_ok)
        except ApiError as error:
            log.warning("heartbeat failed: %s", error)
