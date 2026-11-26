"""Seam (b): the detector loop. A scripted audio source and classifier, talking to a fake API over HTTP.

The fake clock starts at 2026-12-25 12:00:00 UTC and each window arrives 1 s after the previous one,
so window n arrives at 12:00:0n and starts 0.975 s earlier.
"""

from __future__ import annotations

import json
import threading
from collections import deque
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import pytest

from petcam_detector.api import ApiClient
from petcam_detector.detector import Detector
from petcam_detector.sound_events import EventSettings

SETTINGS = {
    "barking": EventSettings(start_score=0.30, keep_score=0.15, quiet_seconds=3.0),
    "crash": EventSettings(start_score=0.20, keep_score=0.15, quiet_seconds=1.0, jump_db=10.0),
}
T0 = datetime(2026, 12, 25, 12, 0, 0, tzinfo=UTC).timestamp()


class FakeApi:
    """Records every request; answers like the events API."""

    def __init__(self):
        self.requests: list[tuple[str, str, object]] = []
        self.failing = False  # answer 503 to everything, like an API that is down or restarting
        api = self

        class Handler(BaseHTTPRequestHandler):
            def _handle(self):
                length = int(self.headers.get("content-length") or 0)
                body = json.loads(self.rfile.read(length)) if length else None
                api.requests.append((self.command, self.path, body))
                if api.failing:
                    self._reply(503, {"error": "unavailable"})
                elif self.command == "POST" and self.path == "/events":
                    created = sum(1 for m, p, _ in api.requests if (m, p) == ("POST", "/events"))
                    self._reply(201, {"id": f"e{created}", "decision": "log-only"})
                elif self.command == "POST" and self.path == "/heartbeat":
                    self._reply(204, None)
                else:
                    self._reply(200, {"decision": "log-only"})

            def _reply(self, status, body):
                data = json.dumps(body).encode() if body is not None else b""
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_POST = do_PATCH = _handle

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def api():
    fake = FakeApi()
    yield fake
    fake.close()


class Script:
    """The audio source: a list of connections. Each is a list of windows, given as
    (bark score, crash score) or (bark score, crash score, volume), and may end with an exception: the stream failing there.
    A connection that is just an exception fails to open."""

    def __init__(self, connections):
        self.connections = deque(connections)
        self.now = T0
        self.scores: deque[tuple[float, float]] = deque()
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
        return self._windows(connection)

    def _windows(self, connection):
        for item in connection:
            if isinstance(item, Exception):
                raise item
            bark, crash, *volume = item
            self.now += 1.0
            self.scores.append((bark, crash))
            yield np.full(15_600, volume[0] if volume else 0.01, dtype=np.float32)

    def classify(self, samples):
        return self.scores.popleft()


def run(script: Script, api_url: str) -> None:
    detector = Detector(
        settings=SETTINGS,
        open_stream=script.open_stream,
        classify=script.classify,
        api=ApiClient(api_url),
        clock=script.clock,
        sleep=script.sleep,
    )
    detector.run(keep_going=script.has_more)


BARK = (0.6, 0.0)
QUIET = (0.0, 0.0)


def test_barking_is_reported_when_it_starts_updated_every_2_s_and_ended_after_3_quiet_seconds(api):
    script = Script([[BARK] * 5 + [QUIET] * 5])

    run(script, api.url)

    assert api.requests == [
        ("POST", "/events", {"type": "barking", "startedAt": "2026-12-25T12:00:00.025Z", "confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": True}),
        ("PATCH", "/events/e1", {"confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": True}),
        ("PATCH", "/events/e1", {"confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": True}),
        ("PATCH", "/events/e1", {"confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": True}),
        # window 9 starts 4 s after the last bark (window 5), so the event ends where window 5 ends
        ("PATCH", "/events/e1", {"endedAt": "2026-12-25T12:00:05.000Z", "confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": True}),
        # the stream ends after window 10: that is a lost stream, and the detector waits 5 s to reconnect
        ("POST", "/heartbeat", {"streamOk": False}),
    ]
    assert script.sleeps == [5.0]


def test_a_lost_stream_ends_the_open_event_reports_stream_lost_and_reconnects_every_5_s(api):
    script = Script([
        [BARK] * 3 + [ConnectionError("connection reset")],
        ConnectionError("connection refused"),
        [QUIET] * 2,
    ])

    run(script, api.url)

    assert api.requests == [
        ("POST", "/events", {"type": "barking", "startedAt": "2026-12-25T12:00:00.025Z", "confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": True}),
        ("PATCH", "/events/e1", {"confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": True}),
        # the stream fails after window 3: the event ends where window 3 ends
        ("PATCH", "/events/e1", {"endedAt": "2026-12-25T12:00:03.000Z", "confidence": 0.6}),
        ("POST", "/heartbeat", {"streamOk": False}),
        ("POST", "/heartbeat", {"streamOk": False}),  # the second connection fails to open
        ("POST", "/heartbeat", {"streamOk": True}),  # audio again: said at once, not 2 s later
        ("POST", "/heartbeat", {"streamOk": False}),  # the script ends
    ]
    assert script.sleeps == [5.0, 5.0, 5.0]


def test_when_the_api_is_down_the_detector_keeps_listening_and_drops_what_it_cannot_send(api, caplog):
    api.failing = True
    script = Script([[BARK] * 3 + [QUIET] * 5])

    with caplog.at_level("WARNING", logger="petcam.detector"):
        run(script, api.url)

    # the report failed, so there is no id to update or end: only the report and heartbeats were tried
    assert [(method, path) for method, path, _ in api.requests] == [
        ("POST", "/events"),
        ("POST", "/heartbeat"),
        ("POST", "/heartbeat"),
        ("POST", "/heartbeat"),
        ("POST", "/heartbeat"),
        ("POST", "/heartbeat"),  # streamOk false at the end of the script
    ]
    assert script.sleeps == [5.0]
    assert any("could not report barking, dropping it" in message for message in caplog.messages)


def test_a_loud_crash_is_reported_and_ended_a_second_later(api):
    room = (0.0, 0.0, 0.001)  # -60 dB
    smash = (0.0, 0.5, 0.1)  # -20 dB: 40 dB over the room
    script = Script([[room] * 12 + [smash] + [room] * 2])

    run(script, api.url)

    assert [(m, p, b) for m, p, b in api.requests if p != "/heartbeat"] == [
        ("POST", "/events", {"type": "crash", "startedAt": "2026-12-25T12:00:12.025Z", "confidence": 0.5}),
        ("PATCH", "/events/e1", {"endedAt": "2026-12-25T12:00:13.000Z", "confidence": 0.5}),
    ]
