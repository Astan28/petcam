# Design and roadmap

Roadmap steps 1, 2, 4 and 5 are built (step 5 tested on video clips, zones for the real room come
once the camera is in place); step 2 was checked on a phone on mobile data (live view,
footage, and a Discord alert's footage link). Steps 3 and 6 are built and measured on ESC-50 clips
([detector measurements](detector-measurements.md)); recordings from the real room confirm the
thresholds. Step 8 is built (setup, launcher, update, finding the phone); its "under a minute"
check waits for a fresh machine and her laptop. See the [README](../README.md) for the status. The decisions behind the design are in
[notes.md](notes.md).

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
| Forbidden zone | EfficientDet-Lite2 finds the dog in two frames a second; the dog is in a named, drawn area when the bottom middle of its box (its feet) is | alert |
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

An event has: type, start time, end time (empty while it is still going on), confidence, and for a
forbidden-zone event the zone's name. Its footage
is the recording between those times. Each event type has an alert rule: **alert**, **log only** or **off**,
with a minimum gap between alerts. These rules live in a config file. An alert goes out as soon as an
event crosses its threshold (for example barking for 20 seconds), not when it ends.

## Running it

- **Developer:** a `start-session.ps1` script starts MediaMTX, the API and the detector, keeps the
  laptop awake, and stops everything when it ends.
- **Her:** a "Start PetCam" shortcut opens a window saying PetCam is running and opens the web app.
  Closing the window stops everything.
- The phone stays mounted and plugged in with IP Webcam running.
- A `setup.ps1` script installs and checks everything on a new machine (roadmap step 8).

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
8. **Handover** to her laptop, with setup made easy for anyone (rung 1):
   - a `Start PetCam.cmd` launcher and a desktop shortcut (no PowerShell script policy to fight);
   - `setup.ps1`: installs Node, pnpm and uv with winget, downloads MediaMTX and checks its
     checksum, installs and builds the app, and writes `.env` from a few questions;
   - finds the phone by itself: IP Webcam names itself in its login challenge, so the setup scans
     the home network for it and offers the address it found;
   - tests what it was given: the camera login, and a test message to the Discord webhook;
   - prints a QR code of the app's Tailscale address; a web app manifest lets the phone add
     PetCam to its home screen like an app;
   - the camera address lives in `.env` with its login, not in the committed `mediamtx.yml`;
   - a "Run it yourself" guide in the README.

   Done when she can start a session in under a minute.
9. **Optional: destruction**, with a local vision-language model through Ollama (see Events). Only
   after the handover, so its speed is measured on the Dell G15 and its graphics card.
10. **Setup in the browser** (rung 2): on first run the web app opens a setup wizard instead of the
    live view: connect the camera (found or typed address, login, a Test button and a preview),
    alerts (paste the webhook, Send test), and alert, log only or off per event type. The same
    screens stay as the settings page, so nobody edits `.env`, `mediamtx.yml` or `rules.json` by
    hand. The app has no login, so anyone in the tailnet can change settings: acceptable for a
    home tailnet.

Not planned: a bundled Windows installer or Docker (rung 3). That is packaging work, worth it only
if strangers start using PetCam.

Later: room changed, no movement, Web Push, using the GPU, an AI summary of the day built from the
event log.

Python note: the laptop has Python 3.14. Check that the chosen audio and vision libraries support
it before step 3; `uv` can pin an older version for the detector. Update uv first (`uv self update`).
