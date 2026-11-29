"""Turns dog detections per frame into forbidden-zone events, one per zone. Pure: numbers in, events out.

The dog is where its feet are: the bottom-centre of its box. Coordinates go from 0 to 1 across and
down the picture, so they do not depend on the camera's resolution.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Point = tuple[float, float]


@dataclass(frozen=True)
class Zone:
    name: str
    points: list[Point]  # a polygon, in order around its edge

    def contains(self, point: Point) -> bool:
        """Ray casting: a point is inside if a ray from it crosses the edge an odd number of times."""
        x, y = point
        inside = False
        for (x1, y1), (x2, y2) in zip(self.points, self.points[1:] + self.points[:1]):
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                inside = not inside
        return inside


@dataclass(frozen=True)
class Detection:
    box: tuple[float, float, float, float]  # left, top, right, bottom
    score: float

    @property
    def feet(self) -> Point:
        left, _, right, bottom = self.box
        return ((left + right) / 2, bottom)


@dataclass(frozen=True)
class ZoneSettings:
    min_score: float  # weaker detections are ignored
    enter_frames: int  # frames in a row with the dog inside before an event opens
    leave_seconds: float  # this long without seeing the dog inside ends it


@dataclass
class ZoneEvent:
    zone: str
    start: float
    last_inside: float
    peak: float
    end: float | None = None


@dataclass(frozen=True)
class ZoneChange:
    kind: Literal["opened", "closed"]
    event: ZoneEvent


class ZoneEvents:
    def __init__(self, zones: list[Zone], settings: ZoneSettings):
        self._zones = zones
        self._settings = settings
        self._streaks: dict[str, list[tuple[float, float]]] = {zone.name: [] for zone in zones}
        self._open: dict[str, ZoneEvent] = {}

    def feed(self, t: float, detections: list[Detection]) -> list[ZoneChange]:
        """One analysed frame: its time and the dogs detected in it."""
        changes: list[ZoneChange] = []
        for zone in self._zones:
            scores = [d.score for d in detections if d.score >= self._settings.min_score and zone.contains(d.feet)]
            event = self._open.get(zone.name)
            if event is not None:
                if scores:
                    event.last_inside = t
                    event.peak = max(event.peak, *scores)
                elif t - event.last_inside > self._settings.leave_seconds:
                    changes.append(self._close(zone.name))
                continue
            streak = self._streaks[zone.name]
            if scores:
                streak.append((t, max(scores)))
                if len(streak) >= self._settings.enter_frames:
                    event = ZoneEvent(zone.name, start=streak[0][0], last_inside=t, peak=max(s for _, s in streak))
                    self._open[zone.name] = event
                    streak.clear()
                    changes.append(ZoneChange("opened", event))
            else:
                streak.clear()
        return changes

    def finish(self) -> list[ZoneChange]:
        """Ends every open event, for when the video stops (stream lost, detector stopping)."""
        for streak in self._streaks.values():
            streak.clear()
        return [self._close(name) for name in list(self._open)]

    def ongoing(self) -> list[ZoneEvent]:
        return list(self._open.values())

    def _close(self, name: str) -> ZoneChange:
        event = self._open.pop(name)
        event.end = event.last_inside
        return ZoneChange("closed", event)
