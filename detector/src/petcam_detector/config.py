"""Reads config/detector.json and config/zones.json. Strict, like the API's rules: a typo stops the
detector with a clear message instead of being ignored.

Those files are her own (not in git, so updates never touch them); config/defaults/ holds the ones
that come with PetCam. A setting her detector.json leaves out takes its default; her zones.json
replaces the default zones as a whole."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from petcam_detector.sound_events import EventSettings, EventType
from petcam_detector.zone_events import Zone, ZoneSettings


class ConfigError(Exception):
    pass


@dataclass(frozen=True)
class Config:
    api_url: str
    stream_url: str
    events: dict[EventType, EventSettings]
    zone_settings: ZoneSettings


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
    known = {"apiUrl", "streamUrl", "barking", "crash", "forbiddenZone"}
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
        zone_settings=_zone_settings(raw["forbiddenZone"]),
    )


def _zone_settings(raw) -> ZoneSettings:
    fields = {"minScore", "enterFrames", "leaveSeconds"}
    if not isinstance(raw, dict):
        raise ConfigError("detector config: forbiddenZone must be an object")
    if set(raw) - fields:
        raise ConfigError(f"detector config: unknown field forbiddenZone.{sorted(set(raw) - fields)[0]}")
    if fields - set(raw):
        raise ConfigError(f"detector config: forbiddenZone.{sorted(fields - set(raw))[0]} is missing")
    frames = raw["enterFrames"]
    if isinstance(frames, bool) or not isinstance(frames, int) or frames < 1:
        raise ConfigError(f"detector config: forbiddenZone.enterFrames must be a whole number of at least 1, not {json.dumps(frames)}")
    return ZoneSettings(
        min_score=_number(raw["minScore"], "forbiddenZone.minScore", 0, 1),
        enter_frames=frames,
        leave_seconds=_number(raw["leaveSeconds"], "forbiddenZone.leaveSeconds", 0),
    )


def parse_zones(text: str) -> list[Zone]:
    """config/zones.json: {"zones": [{"name": "sofa", "points": [[x, y], ...]}]}, points from 0 to 1
    across and down the picture, in order around the zone's edge."""
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as error:
        raise ConfigError(f"zones: not valid JSON ({error})") from error
    if not isinstance(raw, dict) or set(raw) != {"zones"} or not isinstance(raw["zones"], list):
        raise ConfigError('zones: must be an object with just a "zones" list')
    zones, names = [], set()
    for i, zone in enumerate(raw["zones"]):
        where = f"zones[{i}]"
        if not isinstance(zone, dict) or set(zone) != {"name", "points"}:
            raise ConfigError(f'zones: {where} must have exactly "name" and "points"')
        name = zone["name"]
        if not isinstance(name, str) or not name.strip() or len(name) > 40:
            raise ConfigError(f"zones: {where}.name must be a name of 1 to 40 characters")
        if name in names:
            raise ConfigError(f"zones: two zones are called {name!r}")
        names.add(name)
        points = zone["points"]
        if not isinstance(points, list) or len(points) < 3:
            raise ConfigError(f"zones: {name!r} needs at least 3 points")
        parsed = []
        for point in points:
            if not (isinstance(point, list) and len(point) == 2):
                raise ConfigError(f"zones: {name!r} has a point that is not [x, y]: {json.dumps(point)}")
            parsed.append((_number(point[0], f"zone {name!r} x", 0, 1), _number(point[1], f"zone {name!r} y", 0, 1)))
        zones.append(Zone(name, parsed))
    return zones


def _read(path: Path, what: str) -> str | None:
    try:
        return path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None
    except OSError as error:
        raise ConfigError(f"{what}: cannot read {path} ({error.strerror})") from error


def _merge(defaults, own):
    if not (isinstance(defaults, dict) and isinstance(own, dict)):
        return own
    return {**defaults, **{key: _merge(defaults.get(key), value) for key, value in own.items()}}


def _json(text: str, what: str):
    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        raise ConfigError(f"{what}: not valid JSON ({error})") from error


def load_zones(path: Path, defaults: Path | None = None) -> list[Zone]:
    text = _read(path, "zones")
    if text is None and defaults is not None:
        text = _read(defaults, "zones")
    return parse_zones(text) if text is not None else []


def load_config(path: Path, defaults: Path | None = None) -> Config:
    own = _read(path, "detector config")
    if defaults is None:
        if own is None:
            raise ConfigError(f"detector config: cannot read {path} (no such file)")
        return parse_config(own)
    base = _read(defaults, "detector config")
    if base is None:
        raise ConfigError(f"detector config: cannot read {defaults} (no such file)")
    if own is None:
        return parse_config(base)
    merged = _merge(_json(base, "detector config"), _json(own, "detector config"))
    return parse_config(json.dumps(merged))
