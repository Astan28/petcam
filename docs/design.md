# Design and roadmap

Proposed design; only the skeleton exists. The decisions behind it are in [notes.md](notes.md).

```
Camera phone (IP Webcam)
      │ RTSP, home Wi-Fi
      ▼
Laptop: MediaMTX ──WebRTC──► web app (home Wi-Fi, or anywhere through Tailscale)
      │   └── records the session; playback server serves any time range
      │ RTSP, this laptop only
      ▼
Detector (Python) ──HTTP──► API (Node) ──► SQLite event log
                                       ├─► Discord alert, text + link to the recording
                                       └─► web app: live view, event timeline, playback
```

## Repository

| Folder | Contents |
|---|---|
| `media/` | MediaMTX configuration |
| `api/` | Node/TypeScript: events, alert rules, alerts, session status; serves the web app. Today's `events-api/`, renamed when it grows |
| `web/` | Vite + React + TypeScript, built into static files the API serves |
| `detector/` | Python with uv: reads the stream from MediaMTX, posts events to the API |

## Events

| Event | Approach | Default |
|---|---|---|
| Barking, howling | YAMNet audio model; only when it lasts or repeats | alert |
| Forbidden zone | A small YOLO model finds the dog; check whether it is inside a drawn area | alert |
| Crash, sudden noise | Sudden jump in loudness together with a YAMNet crash sound (smash, shatter, thump, bang) | alert |
| System | No stream for 60 seconds, or the detector stops answering; again when it recovers | alert, cannot be turned off |

Later, only if needed: **room changed** (compare the room with a reference picture taken at the
start of the session, ignoring the dog; only if real incidents are missed, since changing light
gives false alarms) and **no movement / out of view** (logged only).

Optional, after the handover: **destruction** (the dog chewing, tearing or knocking things over). A
small vision-language model run locally through Ollama (for example Moondream, Qwen2.5-VL 3B or
Gemma 3 4B) looks at a frame and answers whether the dog is destroying something, and what. It runs
only as a second opinion when something else triggers it (a crash sound, the dog in the forbidden
zone, a lot of movement), not on every frame: small models are slow on a laptop and make things up
on dim, low-resolution frames, and one frame shows no movement. Its description can go into the
alert ("the dog is chewing a cushion"). It is one more event type with its own alert rule, so the
rest of the design stays as it is (ADR 0002).

An event has: type, start time, end time (empty while it is still going on), confidence. Its footage
is the recording between those times. Each event type has an alert rule: **alert**, **log only** or **off**,
with a minimum gap between alerts. These rules live in a config file. An alert goes out as soon as an
event crosses its threshold (for example barking for 20 seconds), not when it ends.

## Running it

- **Developer:** a `start-session.ps1` script starts MediaMTX, the API and the detector, keeps the
  laptop awake, and stops everything when it ends.
- **Her:** a "Start PetCam" shortcut opens a window saying PetCam is running and opens the web app.
  Closing the window stops everything.
- The phone stays mounted and plugged in with IP Webcam running.
- A `check-setup.ps1` script checks Node, pnpm, uv, MediaMTX and the config on a new machine.

## Roadmap

1. **Live video and sound** from the phone to the laptop on home Wi-Fi. See
   [step 1](step-1-live-video.md) and the [phone test](phone-test.md).
2. **From anywhere**, through Tailscale and `tailscale serve`.
3. **Barking**: detector, event log, Discord alert with a link to the recording, recording and
   playback in MediaMTX, system alerts. A dozen recorded test clips and a test that runs the
   detector over them. CI. Steps 1–3 make a demo.
4. **Web app**: live view, event timeline, playback.
5. **Forbidden zone**, once the room layout is known.
6. **Crash or sudden noise.**
7. **Measure it**: a bigger set of recorded clips, counting missed events and false alarms.
8. **Handover** to her laptop: setup check, desktop shortcut, her phone on Tailscale. Done when she
   can start a session in under a minute.
9. **Optional: destruction**, with a local vision-language model through Ollama (see Events). Only
   after the handover, so its speed is measured on the Dell G15 and its graphics card.

Later: room changed, no movement, Web Push, using the GPU, a settings page, an AI summary of the
day built from the event log.

Python note: the laptop has Python 3.14. Check that the chosen audio and vision libraries support
it before step 3; `uv` can pin an older version for the detector. Update uv first (`uv self update`).
