"""Builds the fake camera's sound: a looping scenario of ESC-50 clips that exercises the whole chain.
`uv run petcam-scenario` writes detector/samples/scenario.wav (ignored by git), then runs it through
the detector's own event logic and prints what it finds, as a check.

    0:00  quiet room
    0:30  about 25 s of barking: one event, long enough for the API's 20 s rule to alert
    then  45 s quiet, glass breaking (a crash alert), 45 s quiet
    then  footsteps, typing and a vacuum cleaner, which should stay quiet; 30 s quiet; loop

start-session.ps1 -FakeCamera plays it on a loop as the dog stream. ESC-50 is CC BY-NC 3.0
(see measure.py).
"""

from __future__ import annotations

import csv
import wave

import numpy as np

from petcam_detector import measure
from petcam_detector.audio import HOP, RATE, WINDOW
from petcam_detector.config import load_config
from petcam_detector.detector import level_db
from petcam_detector.main import CONFIG_DEFAULTS, DEFAULT_CONFIG, MODEL_PATH
from petcam_detector.sound_events import SoundEvents

OUTPUT = measure.SAMPLES / "scenario.wav"
BARKING_SECONDS = 25.0


def trimmed(clip: np.ndarray) -> np.ndarray:
    """Without the digital silence ESC-50 pads its clips with."""
    loud = np.flatnonzero(np.abs(clip) > 1e-3)
    return clip[loud[0] : loud[-1] + 1] if len(loud) else clip


def quiet(seconds: float, rng: np.random.Generator) -> np.ndarray:
    return (rng.standard_normal(int(seconds * RATE)) * 10 ** (measure.ROOM_NOISE_DB / 20)).astype(np.float32)


def main() -> None:
    measure.fetch_esc50()
    with open(measure.ESC50_DIR / "meta" / "esc50.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    wanted = {"dog", "glass_breaking", "footsteps", "keyboard_typing", "vacuum_cleaner"}
    clips = [r for r in rows if r["category"] in wanted]
    scores = measure.score_clips(clips)
    settings = load_config(DEFAULT_CONFIG, CONFIG_DEFAULTS).events
    clip_windows = slice(int(measure.PAD_BEFORE_S * RATE / HOP), None)

    def files(category):
        return [r["filename"] for r in clips if r["category"] == category]

    def read(filename):
        return trimmed(measure.read_clip(measure.ESC50_DIR / "audio" / filename))

    # Barking: the clips that bark most of the time, so the joined-up barking stays one event.
    keep = settings["barking"].keep_score
    busiest = sorted(files("dog"), key=lambda f: -(scores[f][clip_windows, 0] >= keep).mean())
    barking, gap = [], np.zeros(int(0.3 * RATE), dtype=np.float32)
    for filename in busiest:
        barking += [read(filename), gap]
        if sum(len(part) for part in barking) >= BARKING_SECONDS * RATE:
            break
    glass = read(max(files("glass_breaking"), key=lambda f: scores[f][:, 1].max()))
    calm = [read(next(f for f in files(c) if not measure.events_in(scores[f], settings)))
            for c in ("footsteps", "keyboard_typing", "vacuum_cleaner")]

    rng = np.random.default_rng(1)
    parts = [("quiet room", quiet(30, rng)), ("barking", np.concatenate(barking)), ("quiet room", quiet(45, rng)),
             ("glass breaking", glass), ("quiet room", quiet(45, rng)),
             ("footsteps, typing, vacuum cleaner", np.concatenate(calm)), ("quiet room", quiet(30, rng))]

    print("scenario:")
    t = 0.0
    for name, samples in parts:
        print(f"  {int(t // 60)}:{t % 60:04.1f}  {name} ({len(samples) / RATE:.1f} s)")
        t += len(samples) / RATE
    track = np.concatenate([samples for _, samples in parts])
    print(f"  {int(t // 60)}:{t % 60:04.1f}  loops")

    pcm = (np.clip(track, -1, 1) * 32767).astype("<i2")
    with wave.open(str(OUTPUT), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(pcm.tobytes())
    print("written to", OUTPUT)

    # Check: what the detector's event logic finds in it.
    from petcam_detector.model import Yamnet

    classify, tracker, changes = Yamnet(MODEL_PATH), SoundEvents(settings), []
    for i, start in enumerate(range(0, len(track) - WINDOW + 1, HOP)):
        window = track[start : start + WINDOW]
        changes += tracker.feed(i * HOP / RATE, *classify(window), level_db(window))
    changes += tracker.finish()
    print("\nthe detector finds:")
    for change in changes:
        if change.kind == "closed":
            e = change.event
            print(f"  {e.type:<8} {int(e.start // 60)}:{e.start % 60:04.1f}  lasting {e.end - e.start:.1f} s  peak {e.peak:.2f}")


if __name__ == "__main__":
    main()
