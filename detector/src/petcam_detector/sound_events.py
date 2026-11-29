"""Turns per-window scores and loudness into barking and crash events. Pure: numbers in, events out.

Lifted from the YAMNet prototype (prototype/yamnet-events). The thresholds in config/detector.json
were measured on ESC-50 clips (`uv run petcam-measure`); recordings from the real room confirm them.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from statistics import median
from typing import Literal

WINDOW_SECONDS = 15_600 / 16_000  # one YAMNet window: 0.975 s
BACKGROUND_WINDOWS = 60  # the room's background level is the median of the last ~30 s
MIN_BACKGROUND_WINDOWS = 10  # until then there is no background to jump from

EventType = Literal["barking", "crash"]


@dataclass(frozen=True)
class EventSettings:
    start_score: float  # a window at least this strong opens an event
    keep_score: float  # windows at least this strong keep it going
    quiet_seconds: float  # this long without a keeping window ends it
    jump_db: float | None = None  # if set, opening also needs this many dB above the background


@dataclass
class Event:
    type: EventType
    start: float
    last_active: float
    peak: float
    end: float | None = None


@dataclass(frozen=True)
class Change:
    kind: Literal["opened", "closed"]
    event: Event


class SoundEvents:
    def __init__(self, settings: dict[EventType, EventSettings]):
        self._settings = settings
        self._open: dict[EventType, Event] = {}
        self._recent_db: deque[float] = deque(maxlen=BACKGROUND_WINDOWS)

    def feed(self, t: float, bark: float, crash: float, level_db: float) -> list[Change]:
        """One window: its start time, its barking and crash scores and its loudness in dB."""
        changes: list[Change] = []
        jump = self._jump(level_db)
        self._recent_db.append(level_db)
        for type, score in (("barking", bark), ("crash", crash)):
            settings = self._settings[type]
            event = self._open.get(type)
            if event is None:
                loud_enough = settings.jump_db is None or (jump is not None and jump >= settings.jump_db)
                if score >= settings.start_score and loud_enough:
                    event = Event(type, start=t, last_active=t, peak=score)
                    self._open[type] = event
                    changes.append(Change("opened", event))
            elif score >= settings.keep_score:
                event.last_active = t
                event.peak = max(event.peak, score)
            elif t - event.last_active > settings.quiet_seconds:
                changes.append(self._close(type))
        return changes

    def finish(self) -> list[Change]:
        """Ends every open event, for when the audio stops (stream lost, detector stopping)."""
        return [self._close(type) for type in list(self._open)]

    def ongoing(self) -> list[Event]:
        return list(self._open.values())

    def _jump(self, level_db: float) -> float | None:
        """How many dB this window is above the room's background, or None while it is unknown."""
        if len(self._recent_db) < MIN_BACKGROUND_WINDOWS:
            return None
        return level_db - median(self._recent_db)

    def _close(self, type: EventType) -> Change:
        event = self._open.pop(type)
        # it ends where its last active window ends; milliseconds are as precise as the API keeps
        event.end = round(event.last_active + WINDOW_SECONDS, 3)
        return Change("closed", event)
