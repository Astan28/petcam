# PetCam

[![CI](https://github.com/Astan28/petcam/actions/workflows/ci.yml/badge.svg)](https://github.com/Astan28/petcam/actions/workflows/ci.yml)

An old Android phone becomes a dog camera. A laptop at home takes its live stream, watches and
listens for barking, crashes and the dog getting onto furniture it shouldn't, and sends an alert
with a link to the recording. Everything runs locally; only the alert text leaves the home.

![PetCam on a phone: live view, the event list, and today's session](docs/images/screens.png)

*Screenshots from the fake-camera mode, with a stock video (credits below) instead of a real home.*

## What it does

- **Live view** in the browser with about 2–3 s of delay, at home or anywhere, over a private
  Tailscale network (no ports open to the internet).
- **Records every session**, and plays back any event straight from the recording.
- **Detects** on the laptop's CPU, in real time:
  - **barking** that lasts or repeats, with Google's YAMNet sound classifier;
  - **a crash or sudden noise**: a crash-type sound together with a jump in loudness;
  - **the dog in a forbidden zone** (a named area drawn on the picture), with the EfficientDet-Lite2
    object detector, two frames a second;
  - **PetCam itself failing**: the stream lost for 60 s, or the detector silent.
- **Alerts** in Discord, per event type: alert, log only or off, with a threshold ("barking for
  20 s") and a minimum gap between alerts.
- **Made for someone who isn't technical**: one setup command, a "Start PetCam" shortcut, an
  "Update PetCam" shortcut that rolls back if anything fails.

> Dog in the forbidden zone "armchair" since 14:02:05 - footage:
> https://petcam.your-tailnet.ts.net/playback/get?path=dog&start=…&duration=70

## How it works

```
Phone (IP Webcam) ──RTSP──► MediaMTX ──WebRTC──► web app (live view)
H.264 video + Opus sound      │ ├── records the session (fMP4, kept 7 days)
                              │ └── playback server: any time range as MP4
                              │ RTSP (this laptop only)
                              ▼
                        Detector (Python) ──HTTP──► API (Node, TypeScript) ──► Discord alert
                        sound: YAMNet               rules, alerts, health        with footage link
                        video: EfficientDet         watchdog, sessions
                                                    SQLite event log ──► web app (events, today)
```

One RTSP stream from the phone feeds four consumers through [MediaMTX](https://github.com/bluenviron/mediamtx):
WebRTC for the live view, the recorder, the playback server and the detector. The detector decodes
the stream with PyAV and splits it in two:

- **Sound:** resampled to 16 kHz mono, scored by YAMNet in ~1 s windows. A small state machine turns
  the scores into events: a strong window starts one, weaker ones keep it going, a few quiet seconds
  end it, so a burst of barks is one event, not twenty.
- **Picture:** two frames a second go to EfficientDet-Lite2. The dog counts as being in a zone when
  the bottom middle of its box (its feet) is inside the zone's outline for two frames in a row, and
  has left after 5 s without being seen there.

![Zone check: the dog's box, its feet (red: inside "right edge") and two zones](docs/images/zone-detection.jpg)

The detector only reports what it sees; the API decides what becomes an alert
([ADR 0002](docs/adr/0002-detector-only-detects.md)). It stores events, runs the alert rules, raises
its own alert when the stream or the detector goes quiet, and serves the React web app.

## Measured, not guessed

The sound thresholds were chosen by running the detector over the
[ESC-50](https://github.com/karolpiczak/ESC-50) dataset: 40 dog clips, 40 glass-breaking clips and
880 clips of 22 everyday sounds that must stay quiet (`uv run petcam-measure`).

| | Found | False alarms on everyday sounds |
|---|---|---|
| Barking | 40/40 | 15/880 (1.7%), all short: barking alerts only after 20 s |
| Crash | 35/40 | 9/880 (1.0%) |

Details, and what these numbers don't show, are in
[detector measurements](docs/detector-measurements.md).

## Engineering notes

- **Tests and CI:** about 75 tests across the API (Node's test runner) and the detector (pytest),
  written test-first at agreed seams; GitHub Actions runs them, the typecheck and the web build on
  every push.
- **Testable without a dog:** `-FakeCamera` streams a stock video and a sound scenario built from
  ESC-50 through the real pipeline, end to end.
- **Licences checked:** EfficientDet-Lite2 (Apache 2.0) instead of YOLO, whose models are AGPL.
- **Secrets stay out of git:** camera login and Discord webhook live in `.env`; the owner's settings
  sit on top of defaults in `config/defaults/`, so updates never touch them.
- **Careful with the network:** setup finds the phone by its RTSP Digest login challenge, and
  PetCam asks before switching to a new phone address rather than sending the login to any device
  that claims to be the camera.
- **Decisions written down:** [design and roadmap](docs/design.md), [decision notes](docs/notes.md),
  [ADRs](docs/adr/), [glossary](GLOSSARY.md).

## Status

| Done | Next |
|---|---|
| Live view, recording, playback, remote viewing (checked on mobile data) | First run in the real room: real barks, real zones, a long session |
| API, alerts, health watchdog, web app | First setup on a fresh laptop, then the handover |
| Barking and crash detection, measured on ESC-50 | Drawing zones in the web app ([step 10](docs/design.md)) |
| Forbidden zone, tested on video clips | Optional: "the dog is destroying something", with a local vision model |
| Setup, launcher, update, CI | |

## Run it yourself

[Run PetCam yourself](docs/run-it-yourself.md): what you need, the phone's settings, and two
commands for the laptop.

## Development

| Folder | Contents |
|---|---|
| `media/` | MediaMTX configuration: pulls the phone's stream, serves live view, records, plays back |
| `events-api/` | Node/TypeScript API: events, alert rules, Discord alerts, health watchdog, sessions; serves the web app |
| `web/` | React web app: live view, events with footage, today's session, the phone page |
| `detector/` | Python detector: sound with YAMNet, the dog in a zone with EfficientDet-Lite2 |
| `config/` | The owner's settings, on top of `config/defaults/`: alert rules, detector thresholds, zones |
| `scripts/` | PowerShell helpers for setup, start and update |
| `docs/` | Design, decisions, ADRs, measurements, the phone test |

Needs Node 23.6 or newer, pnpm, uv, and MediaMTX in `media/bin/` (`setup.cmd` installs all of it).
The phone's address and login go in `.env` (see `.env.example`).

```powershell
.\start-session.ps1                       # MediaMTX + API + detector + web app; Ctrl+C to stop
.\start-session.ps1 -FakeCamera -FakeCameraVideo dog.mp4   # no phone needed (FFmpeg)
.\setup-tailscale.ps1                     # serve PetCam to your tailnet only, at https://petcam.<tailnet>.ts.net

cd events-api; pnpm install; pnpm dev     # API on http://127.0.0.1:3000
pnpm test; pnpm typecheck
cd web; pnpm install; pnpm dev            # web app with hot reload
cd detector; uv sync; uv run pytest       # detector tests (no models needed)
uv run petcam-measure                     # detection measured on ESC-50 (downloads it once)
uv run petcam-scenario                    # the fake camera's sound scenario
uv run petcam-snapshot                    # a frame with the zones and the dog drawn on it
```

## Credits

- Dog video in the screenshots: [Anna Bondarenko on Pexels](https://www.pexels.com/video/10331772/)
  (Pexels License).
- [ESC-50](https://github.com/karolpiczak/ESC-50) by Karol J. Piczak (CC BY-NC 3.0), used for
  measuring only and not included.
- [YAMNet](https://tfhub.dev/google/lite-model/yamnet/classification/tflite/1) and
  [EfficientDet-Lite2](https://tfhub.dev/tensorflow/lite-model/efficientdet/lite2/detection/metadata/1)
  (Apache 2.0), downloaded on first run and checked against their checksums; [MediaMTX](https://github.com/bluenviron/mediamtx) (MIT);
  [IP Webcam](https://play.google.com/store/apps/details?id=com.pas.webcam) on the phone.
