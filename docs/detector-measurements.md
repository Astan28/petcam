# Detector measurements

How well the sound detector finds barking and crashes, measured with `uv run petcam-measure` (in
`detector/`) on [ESC-50](https://github.com/karolpiczak/ESC-50): 5-second labelled clips by Karol J.
Piczak, CC BY-NC 3.0. Each clip gets 8 s of quiet room noise (-55 dB) before it and 4 s after, so
the crash rule has a background to jump from. The clips are downloaded into `detector/samples/`,
which git ignores.

## Groups

- **Should bark:** dog (40 clips).
- **Should crash:** glass breaking (40).
- **Should stay quiet:** 22 everyday classes, 880 clips: cat, crying baby, sneezing, clapping,
  coughing, footsteps, laughing, snoring, keyboard typing, mouse click, vacuum cleaner, washing
  machine, toilet flush, pouring water, clock tick, clock alarm, door creaks, brushing teeth,
  drinking, breathing, rain, chirping birds.
- **Either way** (reported, not scored): door knock, can opening, fireworks, thunderstorm.

## Results (2026-12-29)

| Settings | Barking found | Crash found | False barking | False crash |
|---|---|---|---|---|
| Prototype: barking start 0.30 / keep 0.15 | 40/40 | 35/40 | 30/880 (3.4%) | 9/880 (1.0%) |
| **Chosen: barking start 0.50 / keep 0.20** | **40/40** | **35/40** | **15/880 (1.7%)** | **9/880 (1.0%)** |
| Barking start 0.70 / keep 0.30 | 40/40 | | 2/880 | |

Crash settings (start 0.20, +10 dB over the background) stayed: a lower start or a smaller jump only
added false alarms, a higher one lost glass. The 5 missed glass clips score at most 0.26 on YAMNet's
crash classes, so no threshold finds them without false alarms.

## Why 0.50 and not higher

On these clean, close recordings the weakest dog clip scores 0.80 (median 0.94), and the loudest
everyday clips reach 0.67–0.80, mostly cats. A higher start would remove almost every false event
here, but barking through an old phone across a room will score lower than these clips, so 0.50
keeps a margin. False events are short, and the API only alerts on barking that lasts 20 s, so they
are logged, not alerted.

## Limits

- YAMNet was trained on AudioSet, sounds of the same kind as ESC-50, so these numbers are better
  than what the real room will give. Recordings from the room confirm or move the thresholds.
- 5-second clips cannot test the 20 s barking threshold; the API's tests cover that, and the fake
  camera's scenario (`uv run petcam-scenario`) has 26 s of joined-up barking.
