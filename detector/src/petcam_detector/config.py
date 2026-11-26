"""Reads config/detector.json. Strict, like the API's rules: a typo stops the detector with a clear
message instead of being ignored."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from petcam_detector.sound_events import EventSettings, EventType


class ConfigError(Exception):
    pass


@dataclass(frozen=True)
class Config:
    api_url: str
    stream_url: str
    events: dict[EventType, EventSettings]


EVENT_FIELDS = {"startScore", "keepScore", "quietSeconds"}


def _number(value, where: str, low: float, high: float | None = None) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ConfigError(f"detector config: {where} must be a number, not {json.dumps(value)}")
    if value < low or (high is not None and value > high):
        limit = f"between {low} and {high}" if high is not None else f"at least {low}"
        raise ConfigError(f"detector config: {where} must be {limit}, not {value}")
    return float(value)


def _event(raw, name: str, extra: set[str]) -> EventSettings:
    if not isinstance(raw, dict):
        raise ConfigError(f"detector config: {name} must be an object")
    allowed = EVENT_FIELDS | extra
    unknown = set(raw) - allowed
    if unknown:
        raise ConfigError(f"detector config: unknown field {name}.{sorted(unknown)[0]}")
    missing = allowed - set(raw)
    if missing:
        raise ConfigError(f"detector config: {name}.{sorted(missing)[0]} is missing")
    return EventSettings(
        start_score=_number(raw["startScore"], f"{name}.startScore", 0, 1),
        keep_score=_number(raw["keepScore"], f"{name}.keepScore", 0, 1),
        quiet_seconds=_number(raw["quietSeconds"], f"{name}.quietSeconds", 0),
        jump_db=_number(raw["jumpDb"], f"{name}.jumpDb", 0) if "jumpDb" in raw else None,
    )


def parse_config(text: str) -> Config:
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as error:
        raise ConfigError(f"detector config: not valid JSON ({error})") from error
    if not isinstance(raw, dict):
        raise ConfigError("detector config: must be a JSON object")
    known = {"apiUrl", "streamUrl", "barking", "crash"}
    unknown = set(raw) - known
    if unknown:
        raise ConfigError(f"detector config: unknown field {sorted(unknown)[0]}")
    missing = known - set(raw)
    if missing:
        raise ConfigError(f"detector config: {sorted(missing)[0]} is missing")
    for field in ("apiUrl", "streamUrl"):
        if not isinstance(raw[field], str) or not raw[field]:
            raise ConfigError(f"detector config: {field} must be a non-empty string")
    return Config(
        api_url=raw["apiUrl"],
        stream_url=raw["streamUrl"],
        events={
            "barking": _event(raw["barking"], "barking", set()),
            "crash": _event(raw["crash"], "crash", {"jumpDb"}),
        },
    )


def load_config(path: Path) -> Config:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        raise ConfigError(f"detector config: cannot read {path} ({error.strerror})") from error
    return parse_config(text)
