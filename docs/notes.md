# Notes and decisions

From the planning sessions on 2026-12-23/24. Nothing here has been tried on the real phone yet.

## Goal

One app that combines live video with AI: watch the dog from anywhere, and get told when something
needs attention. It is also a learning and portfolio project: handling streams and video is the
point, so that part is ours rather than a ready-made product.

## People

- **The developer** builds and maintains it, on his own devices first.
- **His girlfriend** uses it for her dog. When it works, it moves to her laptop (a Dell G15) and her
  Android phone. She is not a developer: starting it must take under a minute.
- Both phones get every alert and can watch. No per-person settings for now.

## Requirements

- An old Android phone is the camera (believed to be a Redmi 4A; **confirm model and Android version**).
- The camera watches a closed room that nobody enters while it runs; anyone who lives there knows
  about it.
- It runs in **sessions**, only while the dog is home alone, started and stopped by hand.
- Live view from anywhere, not only on home Wi-Fi.
- Events are logged and, by choice per event type (alert, log only or off), sent as alerts.
- The server side runs on a laptop at home that stays plugged in during a session and is used for
  nothing else then.

## Decisions

| Decision | Why |
|---|---|
| The phone only captures and sends; AI runs on the laptop | The phone is too old to count on for AI |
| The camera is the **IP Webcam** app; MediaMTX pulls its RTSP stream | Keeps streaming with the screen off; no certificate on the phone and no camera page of ours. The stream handling after it is still ours. Fallback: the phone's browser |
| MediaMTX as the media server, recording and playback | One stream in; viewers (WebRTC) and the detector (RTSP) both read from it. It records in segments, deletes old ones and serves any time range |
| No separate clips: events store start and end times | The "clip" is a link to that range of the recording. No clip code, no clip files |
| Recordings kept 7 days; event history kept for good | One MediaMTX setting. A week of weekday sessions is about 30 GB |
| Tailscale for remote viewing, on the developer's network for now | Nothing exposed to the public internet; no login needed. Who owns the network after the handover is decided with her then |
| The camera phone does not need Tailscale | It is on the same Wi-Fi as the laptop |
| Plain HTTP at home; HTTPS remotely through `tailscale serve` | Only capturing a camera in a browser needs HTTPS, not watching |
| **Discord webhook** for alerts, **text only** | One URL and one request. Only text such as "Barking, 40 s, 14:02" leaves home; the link opens the recording over Tailscale. Discord alerts cannot override do-not-disturb |
| Alerts go through a small notifier module in the API | Switching to ntfy, Gotify or Web Push later replaces one module |
| No cloud vision model | Crash detection by sound covers most "he knocked something over" cases locally |
| Node/TypeScript for the API and web app, Python for detection | TypeScript is the strongest language here; the ready-made models are in Python |
| The detector only detects; the API owns everything else | Events, alert rules, alerts, session status and the web app live in one place; `POST /events` is an easy boundary to test |
| SQLite for events | One file, no database server |
| Models run on the CPU, video at about 5 frames per second | Development and the G15 behave the same; the GPU is an optional speed-up later |
| Native processes on Windows, no Docker | Docker on Windows runs in a virtual machine, which makes WebRTC's UDP awkward |
| Alert rules in a config file | A settings page only if it is missed |
| A desktop shortcut opens a "PetCam is running" window; closing it stops everything | Simpler than a stop button in the web app |
| Private repository; CI from the start | The developer makes it public himself |

Rejected for now: renting a VPS (needs a proper login and a TURN relay); Telegram (a bot for text
works, but Discord is already in use); Web Push (needs the web app first; possible polish later);
separate clip files; per-person alert settings.

## Risks

- The phone or IP Webcam may not stream reliably for hours. **Test this first:**
  [phone-test.md](phone-test.md).
- IP Webcam may offer no Opus audio; G.711 cuts the sound to 8 kHz.
- "Alarming behaviour" is vague. Detect specific, checkable events instead of "seems anxious".
- Chewing that has not yet caused visible damage is not detected.
- A dead laptop or lost Wi-Fi cannot report itself; there is then simply no alert.
- An old phone that is always charging can swell its battery.

## Open questions

- Exact phone model, Android version, IP Webcam audio formats (from the phone test).
- The room layout: forbidden zones, objects worth watching, and things he may move freely (toys,
  his bed). Needed before the forbidden-zone step.
- The G15's exact model, GPU and free disk space.
- After the handover: whose Tailscale network, and may the developer maintain it remotely?
