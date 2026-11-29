"""Seam (b) for the forbidden zone: the video loop. Scripted frames and a fake dog detector, talking to
the fake API over HTTP.

The fake clock starts at 2026-12-25 12:00:00 UTC; the video source hands over a frame every 0.5 s
(the loop looks at 2 frames a second), so frame n arrives at 0.5 * n seconds.
"""

from __future__ import annotations

from collections import deque
from datetime import UTC, datetime

import numpy as np

from petcam_detector.api import ApiClient
from petcam_detector.video_watcher import VideoWatcher
from petcam_detector.zone_events import Detection, Zone, ZoneSettings

T0 = datetime(2026, 12, 25, 12, 0, 0, tzinfo=UTC).timestamp()
SETTINGS = ZoneSettings(min_score=0.4, enter_frames=2, leave_seconds=5.0)
SOFA = Zone("sofa", [(0.5, 0.5), (1.0, 0.5), (1.0, 1.0), (0.5, 1.0)])

ON_SOFA = [Detection(box=(0.65, 0.6, 0.85, 0.9), score=0.8)]  # feet at (0.75, 0.9)
ON_FLOOR = [Detection(box=(0.1, 0.6, 0.3, 0.9), score=0.8)]  # feet at (0.2, 0.9)
NO_DOG: list[Detection] = []


class Script:
    """The video source: a list of connections, each a list of frames given as the detections the
    fake model will return for them, optionally ending with an exception (the stream failing)."""

    def __init__(self, connections):
        self.connections = deque(connections)
        self.now = T0
        self.detections: deque[list[Detection]] = deque()
        self.sleeps: list[float] = []

    def clock(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds

    def has_more(self) -> bool:
        return bool(self.connections)

    def open_stream(self):
        connection = self.connections.popleft()
        if isinstance(connection, Exception):
            raise connection
        return self._frames(connection)

    def _frames(self, connection):
        for item in connection:
            if isinstance(item, Exception):
                raise item
            self.now += 0.5
            self.detections.append(item)
            yield np.zeros((448, 448, 3), dtype=np.uint8)

    def detect(self, frame):
        return self.detections.popleft()


def run(script: Script, api_url: str) -> None:
    watcher = VideoWatcher(
        zones=[SOFA],
        settings=SETTINGS,
        open_stream=script.open_stream,
        detect=script.detect,
        api=ApiClient(api_url),
        clock=script.clock,
        sleep=script.sleep,
    )
    watcher.run(keep_going=script.has_more)


def test_the_dog_on_the_sofa_is_reported_with_the_zones_name_updated_and_ended_after_5_s_away(api):
    script = Script([[ON_FLOOR] + [ON_SOFA] * 6 + [NO_DOG] * 11])

    run(script, api.url)

    assert api.requests == [
        # frames 2 and 3 have the dog on the sofa: the event starts at frame 2
        ("POST", "/events", {"type": "forbidden-zone", "startedAt": "2026-12-25T12:00:01.000Z",
                             "confidence": 0.8, "zone": "sofa"}),
        ("PATCH", "/events/e1", {"confidence": 0.8}),  # 12:00:03.5, 2 s after the report
        ("PATCH", "/events/e1", {"confidence": 0.8}),  # 12:00:05.5
        ("PATCH", "/events/e1", {"confidence": 0.8}),  # 12:00:07.5
        # frame 18 (12:00:09) is more than 5 s after the dog was last on the sofa (frame 7, 12:00:03.5)
        ("PATCH", "/events/e1", {"endedAt": "2026-12-25T12:00:03.500Z", "confidence": 0.8}),
    ]
    # the stream ends after frame 18: the video loop waits 5 s before reconnecting
    assert script.sleeps == [5.0]


def test_a_lost_video_ends_the_open_event_where_the_dog_was_last_seen_and_reconnects_every_5_s(api):
    script = Script([
        [ON_SOFA] * 3 + [ConnectionError("connection reset")],
        ConnectionError("connection refused"),
        [NO_DOG] * 2,
    ])

    run(script, api.url)

    assert api.requests == [
        ("POST", "/events", {"type": "forbidden-zone", "startedAt": "2026-12-25T12:00:00.500Z",
                             "confidence": 0.8, "zone": "sofa"}),
        # the video fails after frame 3 (12:00:01.5), the last time the dog was seen on the sofa
        ("PATCH", "/events/e1", {"endedAt": "2026-12-25T12:00:01.500Z", "confidence": 0.8}),
    ]
    assert script.sleeps == [5.0, 5.0, 5.0]
