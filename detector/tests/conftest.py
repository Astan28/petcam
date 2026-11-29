"""Shared test helpers: a fake events API over real HTTP."""

from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest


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
