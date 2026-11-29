"""A small client for the events API (events-api/src/app.ts). Standard library only."""

from __future__ import annotations

import json
import urllib.error
import urllib.request


class ApiError(Exception):
    """The API could not be reached or refused the request."""


class ApiClient:
    def __init__(self, base_url: str, timeout: float = 2.0):
        self._base = base_url.rstrip("/")
        self._timeout = timeout

    def report(self, type: str, started_at: str, confidence: float, zone: str | None = None) -> str:
        """Reports a new event; returns its id. Forbidden-zone events name their zone."""
        body = {"type": type, "startedAt": started_at, "confidence": confidence}
        if zone is not None:
            body["zone"] = zone
        return self._send("POST", "/events", body)["id"]

    def update(self, event_id: str, body: dict) -> None:
        """Updates an ongoing event: its confidence so far, or its end."""
        self._send("PATCH", f"/events/{event_id}", body)

    def heartbeat(self, stream_ok: bool) -> None:
        self._send("POST", "/heartbeat", {"streamOk": stream_ok})

    def _send(self, method: str, path: str, body: dict) -> dict | None:
        request = urllib.request.Request(
            self._base + path,
            data=json.dumps(body).encode(),
            method=method,
            headers={"content-type": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as response:
                data = response.read()
        except urllib.error.HTTPError as error:
            raise ApiError(f"{method} {path}: HTTP {error.code} {error.read()[:200]!r}") from error
        except (urllib.error.URLError, OSError) as error:
            raise ApiError(f"{method} {path}: {error}") from error
        return json.loads(data) if data else None
