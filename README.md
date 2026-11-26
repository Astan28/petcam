# PetCam

An old Android phone as a dog camera. The PC at home receives the stream, detects events such as
barking or entering a forbidden zone, logs them and sends notifications.

**Status:** the phone streams video and Opus sound through MediaMTX to the web app (see the
[phone test](docs/phone-test.md) results). The API (events, alert rules, Discord alerts, system
alerts, sessions), the web app and the sound detector (barking, crash or sudden noise, with YAMNet)
are built and tested. The detector's thresholds are starting values until real recordings tune
them. Not built yet: viewing from outside the home (Tailscale) and the forbidden zone.

| Folder | Contents |
|---|---|
| `media/` | MediaMTX configuration: pulls the phone's stream, serves live view, records, plays back |
| `events-api/` | Node/TypeScript API: events from the detector, alert rules, Discord alerts, health watchdog, sessions; serves the web app |
| `web/` | React web app: live view, event list with footage, today's session |
| `config/` | `rules.json`: alert, log only or off per event type, with threshold and minimum gap. `detector.json`: where the detector listens and reports, and its score thresholds |
| `detector/` | Python detector: listens to the stream, scores each second with YAMNet, reports barking and crashes to the API |
| `docs/` | [Notes and decisions](docs/notes.md), [design and roadmap](docs/design.md), [step 1](docs/step-1-live-video.md), [phone test](docs/phone-test.md), [ADRs](docs/adr/), [glossary](GLOSSARY.md) |

## Running a session

Needs Node 23.6 or newer, pnpm, uv, and MediaMTX in `media/bin/` (see step 1). Copy `.env.example`
to `.env` and fill in what you have: the IP Webcam login goes there, never in `mediamtx.yml`.
Without a Discord webhook, alerts are only logged. The detector downloads the YAMNet model (4 MB)
on its first run.

```powershell
.\start-session.ps1     # MediaMTX + API + detector + web app at http://127.0.0.1:3000; Ctrl+C to stop
```

## Development

```powershell
cd events-api; pnpm install; pnpm dev     # API on http://127.0.0.1:3000
pnpm test; pnpm typecheck

cd web; pnpm install; pnpm dev            # web app with hot reload; talks to the API above
pnpm build                                # what the API serves in a session

cd detector; uv sync; uv run pytest       # detector tests (no model needed)
uv run petcam-detector                    # the detector alone; settings in config/detector.json
```
