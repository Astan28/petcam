"""Measures the detector on labelled clips from ESC-50: does it find barking in dog clips, a crash in
glass breaking, and stay quiet on everyday sounds? `uv run petcam-measure`

ESC-50 (Karol J. Piczak, https://github.com/karolpiczak/ESC-50) is 2000 five-second clips in 50
classes, licensed CC BY-NC 3.0. It is downloaded once into detector/samples/ (ignored by git).

Each clip gets 8 s of quiet room noise before it, so the crash rule has a background to jump from,
and 4 s after it, so events can end. YAMNet's scores are cached, so trying other thresholds
(--bark-start and the like) takes seconds. ESC-50 clips are 5 s long, so this checks whether events
are found, not the 20 s barking threshold: that is the API's rule, tested there.
"""

from __future__ import annotations

import argparse
import csv
import shutil
import urllib.request
import zipfile
from collections import defaultdict
from dataclasses import replace
from pathlib import Path

import av
import numpy as np

from petcam_detector.audio import HOP, RATE, WINDOW
from petcam_detector.config import load_config
from petcam_detector.detector import level_db
from petcam_detector.main import CONFIG_DEFAULTS, DEFAULT_CONFIG, DETECTOR_DIR, MODEL_PATH
from petcam_detector.sound_events import EventSettings, SoundEvents

SAMPLES = DETECTOR_DIR / "samples"
ESC50_URL = "https://github.com/karolpiczak/ESC-50/archive/refs/heads/master.zip"
ESC50_DIR = SAMPLES / "ESC-50-master"
CACHE = SAMPLES / "esc50-scores.npz"

SHOULD_BARK = ["dog"]
SHOULD_CRASH = ["glass_breaking"]
SHOULD_STAY_QUIET = [
    "cat", "crying_baby", "sneezing", "clapping", "coughing", "footsteps", "laughing", "snoring",
    "keyboard_typing", "mouse_click", "vacuum_cleaner", "washing_machine", "toilet_flush",
    "pouring_water", "clock_tick", "clock_alarm", "door_wood_creaks", "brushing_teeth",
    "drinking_sipping", "breathing", "rain", "chirping_birds",
]
EITHER_WAY = ["door_wood_knock", "can_opening", "fireworks", "thunderstorm"]  # reported, not scored

PAD_BEFORE_S, PAD_AFTER_S = 8.0, 4.0
ROOM_NOISE_DB = -55.0


def fetch_esc50() -> Path:
    if (ESC50_DIR / "meta" / "esc50.csv").exists():
        return ESC50_DIR
    SAMPLES.mkdir(parents=True, exist_ok=True)
    archive = SAMPLES / "esc50.zip"
    if not archive.exists():
        print("downloading ESC-50 (about 600 MB) into", SAMPLES)
        partial = archive.with_suffix(".zip.part")
        with urllib.request.urlopen(ESC50_URL, timeout=120) as response, open(partial, "wb") as out:
            shutil.copyfileobj(response, out, 1 << 20)
        partial.replace(archive)
    print("unpacking", archive.name)
    with zipfile.ZipFile(archive) as z:
        z.extractall(SAMPLES)
    return ESC50_DIR


def read_clip(path: Path) -> np.ndarray:
    """The whole clip as float32 mono 16 kHz."""
    with av.open(str(path)) as container:
        resampler = av.AudioResampler(format="flt", layout="mono", rate=RATE)
        parts = [out.to_ndarray().reshape(-1) for frame in container.decode(audio=0) for out in resampler.resample(frame)]
        parts += [out.to_ndarray().reshape(-1) for out in resampler.resample(None)]
    return np.concatenate(parts).astype(np.float32)


def padded(clip: np.ndarray) -> np.ndarray:
    rng = np.random.default_rng(0)  # the same room noise for every clip
    noise = lambda seconds: (rng.standard_normal(int(seconds * RATE)) * 10 ** (ROOM_NOISE_DB / 20)).astype(np.float32)
    return np.concatenate([noise(PAD_BEFORE_S), clip, noise(PAD_AFTER_S)])


def score_clips(clips: list[dict]) -> dict[str, np.ndarray]:
    """Per clip, per window: barking score, crash score, loudness in dB. Cached."""
    cache = dict(np.load(CACHE)) if CACHE.exists() else {}
    missing = [c for c in clips if c["filename"] not in cache]
    if missing:
        from petcam_detector.model import Yamnet

        classify = Yamnet(MODEL_PATH)
        print(f"scoring {len(missing)} clips with YAMNet (cached for next time)...")
        for i, clip in enumerate(missing, 1):
            samples = padded(read_clip(ESC50_DIR / "audio" / clip["filename"]))
            rows = []
            for start in range(0, len(samples) - WINDOW + 1, HOP):
                window = samples[start : start + WINDOW]
                rows.append((*classify(window), level_db(window)))
            cache[clip["filename"]] = np.array(rows, dtype=np.float32)
            if i % 100 == 0:
                print(f"  {i}/{len(missing)}")
        np.savez_compressed(CACHE, **cache)
    return cache


def events_in(scores: np.ndarray, settings: dict[str, EventSettings]) -> dict[str, float]:
    """Which event types opened in this clip, with each one's peak score."""
    tracker = SoundEvents(settings)
    found: dict[str, float] = {}
    changes = []
    for i, (bark, crash, db) in enumerate(scores):
        changes += tracker.feed(i * HOP / RATE, float(bark), float(crash), float(db))
    changes += tracker.finish()
    for change in changes:
        found[change.event.type] = max(found.get(change.event.type, 0.0), change.event.peak)
    return found


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--bark-start", type=float, help="score that opens a barking event")
    p.add_argument("--bark-keep", type=float, help="score that keeps a barking event going")
    p.add_argument("--crash-start", type=float, help="score that opens a crash event")
    p.add_argument("--jump", type=float, help="dB above the background a crash needs")
    p.add_argument("--show", type=int, default=8, help="how many misses and false alarms to list")
    args = p.parse_args()

    settings = load_config(DEFAULT_CONFIG, CONFIG_DEFAULTS).events
    settings = {
        "barking": replace(
            settings["barking"],
            **{k: v for k, v in (("start_score", args.bark_start), ("keep_score", args.bark_keep)) if v is not None},
        ),
        "crash": replace(
            settings["crash"],
            **{k: v for k, v in (("start_score", args.crash_start), ("jump_db", args.jump)) if v is not None},
        ),
    }

    fetch_esc50()
    with open(ESC50_DIR / "meta" / "esc50.csv", newline="", encoding="utf-8") as f:
        wanted = set(SHOULD_BARK + SHOULD_CRASH + SHOULD_STAY_QUIET + EITHER_WAY)
        clips = [row for row in csv.DictReader(f) if row["category"] in wanted]
    scores = score_clips(clips)

    b, c = settings["barking"], settings["crash"]
    print(f"\nbarking: start {b.start_score}, keep {b.keep_score}, quiet {b.quiet_seconds} s | "
          f"crash: start {c.start_score}, keep {c.keep_score}, +{c.jump_db} dB")

    per_class: dict[str, list[tuple[str, dict[str, float]]]] = defaultdict(list)
    for clip in clips:
        per_class[clip["category"]].append((clip["filename"], events_in(scores[clip["filename"]], settings)))

    def rate(category: str, type: str) -> tuple[int, int]:
        results = per_class[category]
        return sum(type in found for _, found in results), len(results)

    print(f"\n{'class':<18} {'clips':>5}  {'barking':>8}  {'crash':>8}")
    for group, names in (("should bark", SHOULD_BARK), ("should crash", SHOULD_CRASH),
                         ("should stay quiet", SHOULD_STAY_QUIET), ("either way", EITHER_WAY)):
        print(f"-- {group}")
        for name in names:
            (nb, n), (nc, _) = rate(name, "barking"), rate(name, "crash")
            print(f"{name:<18} {n:>5}  {nb:>4} {nb / n:>3.0%}  {nc:>4} {nc / n:>3.0%}")

    def total(names, type):
        hits = sum(rate(name, type)[0] for name in names)
        return hits, sum(rate(name, type)[1] for name in names)

    found_barks, dogs = total(SHOULD_BARK, "barking")
    found_crashes, glass = total(SHOULD_CRASH, "crash")
    false_barks, quiet = total(SHOULD_STAY_QUIET, "barking")
    false_crashes, _ = total(SHOULD_STAY_QUIET, "crash")
    print("\nSUMMARY")
    print(f"  barking found in   {found_barks}/{dogs} dog clips ({found_barks / dogs:.0%})")
    print(f"  crash found in     {found_crashes}/{glass} glass-breaking clips ({found_crashes / glass:.0%})")
    print(f"  false barking in   {false_barks}/{quiet} everyday clips ({false_barks / quiet:.1%})")
    print(f"  false crash in     {false_crashes}/{quiet} everyday clips ({false_crashes / quiet:.1%})")

    def listing(title, rows):
        if rows and args.show:
            print(f"\n{title} (first {min(args.show, len(rows))} of {len(rows)}; files in {ESC50_DIR / 'audio'}):")
            for row in rows[: args.show]:
                print("  " + row)

    def peak(filename, column):
        return float(scores[filename][:, column].max())

    listing("missed barking", [f"{f}  best bark score {peak(f, 0):.2f}"
                               for name in SHOULD_BARK for f, found in per_class[name] if "barking" not in found])
    listing("missed crashes", [f"{f}  best crash score {peak(f, 1):.2f}"
                               for name in SHOULD_CRASH for f, found in per_class[name] if "crash" not in found])
    listing("false alarms", [f"{f}  {name}: {', '.join(f'{t} {s:.2f}' for t, s in found.items())}"
                             for name in SHOULD_STAY_QUIET for f, found in per_class[name] if found])


if __name__ == "__main__":
    main()
