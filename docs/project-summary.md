# PetCam project summary

## In short

PetCam turns an old Android phone into a dog camera. A laptop at home receives the live stream,
detects specific events with local AI models (barking, crashes, the dog entering a forbidden zone),
logs them, and alerts the owner with a link to the recording.

I am building it as a portfolio project around three things: real-time video and audio handling, ML
inference on a live stream, and a TypeScript backend with a web app. It has a real user who is not
a developer: the dog's owner.

Status: everything in "What it handles" is built and tested, with the phone streaming and the
detectors measured on public datasets; the first run in the real room and the handover are next.
See the [README](../README.md#status).

## What it handles

- **Live view** with low delay over WebRTC, at home or from anywhere through a private Tailscale
  network.
- **Recording** of every session, kept 7 days. Any event can be replayed from the recording by its
  start and end time.
- **Event detection** on the live audio and video, on the laptop's CPU:

  | Event | How it is detected | Default |
  |---|---|---|
  | Barking or howling | Pretrained audio classifier (YAMNet); only when it lasts or repeats | Alert |
  | Forbidden zone | Object detector finds the dog; check whether it is inside a drawn area | Alert |
  | Crash or sudden noise | Sudden jump in loudness together with a crash-type sound from the audio classifier | Alert |
  | Camera or detector down | No stream for 60 seconds, or the detector stops answering | Alert, cannot be turned off |

- **Alerts** as short text messages in Discord, with a link to the footage. For each event type the
  user chooses alert, log only or off, with a minimum gap between alerts.
- **Event log** in SQLite, and a **web app** with live view, an event timeline and playback.
- **Measured accuracy**: a set of recorded, labelled clips; missed events and false alarms are
  counted automatically.

Privacy by design: video, audio and the event log stay on the laptop. Only the alert text leaves
the home.

## Architecture

```
                    ┌──────────────── Home laptop ────────────────┐
┌──────────────┐    │  ┌───────────────────────────────────────┐  │  WebRTC  ┌─────────────────┐
│ Camera phone │RTSP│  │ MediaMTX                              │──┼─────────►│ Web app (React) │
│ old Android  │───►│  │ WebRTC out, RTSP to detector,         │  │          │ live view,      │
│ IP Webcam    │    │  │ records sessions, plays back          │  │    ┌────►│ events, via     │
└──────────────┘    │  └───────────────────────────────────────┘  │    │     │ Tailscale       │
                    │      │ RTSP                                 │    │     └─────────────────┘
                    │      ▼                                      │    │
                    │  ┌──────────────┐ HTTP ┌─────────────────┐  │    │
                    │  │ Detector     │─────►│ API             │──┼────┘
                    │  │ Python       │      │ Node, TypeScript│  │  alerts  ┌─────────────────┐
                    │  │ sound, video │      │ rules, alerts   │──┼─────────►│ Discord         │
                    │  └──────────────┘      └─────────────────┘  │          │ alert text with │
                    │                               │             │          │ link to footage │
                    │                               ▼             │          └─────────────────┘
                    │                        ┌─────────────────┐  │
                    │                        │ SQLite          │  │
                    │                        │ event log       │  │
                    │                        └─────────────────┘  │
                    └─────────────────────────────────────────────┘
```

The phone streams to MediaMTX, which feeds the browsers and the detector. The detector posts events
to the API, which stores them, sends Discord alerts and serves the web app.

## Technologies

| Area | Technology | Used for |
|---|---|---|
| Camera | Old Android phone with the IP Webcam app | H.264 video and Opus audio over RTSP |
| Media server | MediaMTX | Pulls the RTSP stream; serves WebRTC to browsers and RTSP to the detector; records in segments; returns any time range for playback |
| Remote access | Tailscale, `tailscale serve` | Private network and HTTPS; no ports open to the internet |
| Detection | Python, managed with uv | Audio and video pipeline reading the stream |
| Audio model | YAMNet (pretrained on AudioSet) | Barking and crash sounds |
| Vision model | EfficientDet-Lite2 (COCO, Apache 2.0) on LiteRT, CPU only | Finding the dog, 2 frames a second |
| Video frames | PyAV, NumPy, Pillow | Decoding the stream, zone checks, snapshots for drawing zones |
| API | Node.js 23 with TypeScript run directly, Fastify | Events, alert rules, alerts, system status; serves the web app |
| Storage | SQLite | Event log |
| Web app | React, Vite, TypeScript | Live view over WebRTC, event timeline, playback |
| Alerts | Discord webhook | Text alerts with a link to the footage |
| Tests and CI | Node's test runner, Python tests, GitHub Actions | Unit tests; detector run over the labelled clips |
| Operations | Windows, PowerShell scripts, native processes | Starting and stopping a session; checking a new machine's setup |

## What the project is meant to show

- **Real-time media**: RTSP and WebRTC, codecs (H.264, Opus), delay, reconnecting after drops,
  recording and playback of time ranges.
- **Applied ML on a live stream**: pretrained models within a CPU budget, and turning noisy
  per-frame scores into events with thresholds, durations and cooldowns.
- **Evaluation**: missed events and false alarms measured on labelled clips, not just "it seems to
  work".
- **System design**: clear boundaries (the detector only detects; the API owns events, rules and
  alerts) and a tested contract between them.
- **Product thinking for a real user**: one-click start for a non-developer, few false alarms,
  nothing leaving the home except alert text.

## Deliberately left out

- One camera and one home; no user accounts. Tailscale is the access control.
- No cloud services and no cloud AI.
- No model training: pretrained models only.
- Runs as native processes on a Windows laptop; no Docker.
- Chewing that has not yet caused visible damage is not detected.

## Roadmap

1. Live video and sound from the phone to the laptop on home Wi-Fi.
2. Viewing from anywhere through Tailscale.
3. Barking detection, event log, Discord alerts, recording and playback, system alerts, labelled
   test clips and CI. Steps 1 to 3 make a demo.
4. Web app: live view, event timeline, playback.
5. Forbidden-area detection.
6. Crash and sudden-noise detection.
7. Measurement on a larger set of labelled clips.
8. Handover to the owner's laptop: setup check, one-click start.

Later, if needed: detecting changes in the room, a GPU speed-up, browser push notifications, an AI
summary of the day.

## Questions for you

1. Does this fit the role I am applying for? Which parts would matter most to them?
2. Is relying on MediaMTX for streaming fine, or should I write more of the media handling myself?
3. Are pretrained models enough, or would fine-tuning on my own clips make a real difference?
4. Is a Windows setup with native processes and no Docker a minus? Should part of it be
   containerised or run in the cloud?
5. Is the Python and TypeScript split a plus, or noise?
6. What would you want to see in the README or a demo?
