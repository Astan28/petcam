"""Reports events to the API as they happen: when one starts, every 2 s while it goes on (the API
decides on alerts from these updates), and when it ends. What cannot be sent is logged and dropped.
Shared by the sound loop and the video loop."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import UTC, datetime

from petcam_detector.api import ApiClient, ApiError

UPDATE_SECONDS = 2.0

log = logging.getLogger("petcam.detector")


def iso(t: float) -> str:
    """Seconds since the epoch as the API's timestamps: UTC, milliseconds."""
    return datetime.fromtimestamp(round(t, 3), UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class EventReporter:
    """Keeps track of the API's id for each open event, under a key of the caller's choosing (the
    event type for sounds, the zone's name for the forbidden zone)."""

    def __init__(self, api: ApiClient, clock: Callable[[], float]):
        self._api = api
        self._clock = clock
        self._ids: dict[str, str | None] = {}  # None: the report failed, so no updates
        self._last_sent: dict[str, float] = {}

    def started(self, key: str, type: str, start: float, peak: float, zone: str | None = None) -> None:
        self._last_sent[key] = self._clock()
        try:
            self._ids[key] = self._api.report(type, iso(start), round(peak, 3), zone=zone)
        except ApiError as error:
            self._ids[key] = None
            log.warning("could not report %s, dropping it: %s", key, error)

    def still_going(self, key: str, peak: float) -> None:
        """Sends the confidence so far, at most every 2 s."""
        now = self._clock()
        if now - self._last_sent.get(key, now) >= UPDATE_SECONDS:
            self._last_sent[key] = now
            self._update(key, {"confidence": round(peak, 3)})

    def ended(self, key: str, end: float, peak: float) -> None:
        self._update(key, {"endedAt": iso(end), "confidence": round(peak, 3)})
        self._ids.pop(key, None)
        self._last_sent.pop(key, None)

    def _update(self, key: str, body: dict) -> None:
        event_id = self._ids.get(key)
        if event_id is None:
            return
        try:
            self._api.update(event_id, body)
        except ApiError as error:
            log.warning("could not update %s: %s", key, error)
