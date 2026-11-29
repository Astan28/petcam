# PetCam

An old Android phone as a dog camera. The PC at home receives the stream, detects events such as
barking or entering a forbidden zone, logs them and sends notifications.

**Status:** the phone streams video and Opus sound through MediaMTX to the web app (see the
[phone test](docs/phone-test.md) results). The API (events, alert rules, Discord alerts, system
alerts, sessions), the web app, the sound detector (barking, crash or sudden noise, with YAMNet)
and the forbidden zone (EfficientDet-Lite2 finds the dog in the picture) are built and tested. The
detector's thresholds are measured on public sound clips (ESC-50, see
[detector measurements](docs/detector-measurements.md)); recordings from the real room confirm
them. Viewing from anywhere goes through Tailscale. The forbidden zone is tested on video clips;
zones for the real room are drawn once the camera is in place. Setup for a new laptop
(`setup.cmd`, desktop shortcuts, finding the phone) is built; its first run on a fresh machine is
still to come.

| Folder | Contents |
|---|---|
| `media/` | MediaMTX configuration: pulls the phone's stream, serves live view, records, plays back |
| `events-api/` | Node/TypeScript API: events from the detector, alert rules, Discord alerts, health watchdog, sessions; serves the web app |
| `web/` | React web app: live view, event list with footage, today's session |
| `config/` | Her own settings, made by setup from `config/defaults/` (in git): `rules.json`: alert, log only or off per event type, with threshold and minimum gap. `detector.json`: where the detector listens and reports, and its score thresholds. `zones.json`: the forbidden zones |
| `scripts/` | PowerShell helpers for setup, start and update: finding the phone, testing its login, installing |
| `detector/` | Python detector: listens to the stream and scores each second with YAMNet (barking, crashes); looks at two frames a second for the dog in a forbidden zone; reports events to the API |
| `docs/` | [Notes and decisions](docs/notes.md), [design and roadmap](docs/design.md), [step 1](docs/step-1-live-video.md), [phone test](docs/phone-test.md), [ADRs](docs/adr/), [glossary](GLOSSARY.md) |

## Run it yourself

You need: a Windows 10 or 11 laptop that stays at home and plugged in, an old Android phone, a
Discord account for the alerts, and a free Tailscale account to watch from your own phone.

### The camera phone

1. Install **IP Webcam** from the Play Store.
2. In IP Webcam: **Connection settings → Login/password**: set a login and a password. Setup asks
   for them.
3. Keep it alive: Android settings → Apps → IP Webcam → Battery → **No restrictions** (on Xiaomi
   phones also allow **Autostart**). The stream keeps going with the screen off.
4. Plug it in, mount it where it sees the room, and tap **Start server** at the bottom of IP Webcam.
   It must be on the same Wi-Fi as the laptop.

### The laptop

Open PowerShell and paste:

```powershell
winget install Git.Git
```

Then open a new PowerShell window (so it finds git) and paste:

```powershell
git clone https://github.com/Astan28/petcam.git $HOME\PetCam; cd $HOME\PetCam; .\setup.cmd
```

Setup installs what PetCam needs (Node.js, pnpm, uv, MediaMTX), finds the phone on the Wi-Fi and
tests its login, sends a test message to your Discord channel, offers to keep the laptop awake with
the lid closed while plugged in, adds one firewall rule (Windows asks for permission once), sets up
Tailscale, and puts **Start PetCam** and **Update PetCam** on the desktop. Every step is skipped when
it is already done, so run `setup.cmd` again any time to change the camera or the Discord channel.
At the end it starts PetCam and shows a QR code: scan it with your phone (Tailscale app installed and
signed in with the same account), then in Chrome use **Add to Home screen**.

### Every day

- **Start PetCam** on the desktop: a window opens, then the app in the browser. Leave the window
  open; close it to stop PetCam. If the router gave the phone a new address, PetCam finds it and
  asks you to check that address on the phone before using it.
- **Update PetCam**, now and then, with PetCam stopped. Your settings are kept; if anything fails,
  it goes back to the version you had.
- Your settings are in `config\` (alert rules, forbidden zones) and `.env` (camera, Discord); the
  defaults that come with PetCam are in `config\defaults\`. A setting missing from your file takes
  its default. If something went wrong, the logs of the last two weeks are in `logs\`.

## Running a session as a developer

Needs Node 23.6 or newer, pnpm, uv, and MediaMTX in `media/bin/` (`setup.cmd` does all of this).
The phone's stream address and IP Webcam login go in `.env` (see `.env.example`), never in
`mediamtx.yml`. Without a Discord webhook, alerts are only logged. The detector downloads the
YAMNet model (4 MB) on its first run, and the dog model (EfficientDet-Lite2, 7 MB) once there are
forbidden zones.

```powershell
.\start-session.ps1     # MediaMTX + API + detector + web app; Ctrl+C to stop (-Plain: as Start PetCam)
```

Without Tailscale, the web app is at http://127.0.0.1:3000 on this laptop only. To watch from your
phone, at home or away: install Tailscale on the laptop and the phone, sign in with the same
account, enable HTTPS certificates for the tailnet (admin page > DNS > HTTPS Certificates), then
run once:

```powershell
.\setup-tailscale.ps1   # names the laptop "petcam" and serves PetCam to your tailnet only
```

From then on, every device in the tailnet opens https://petcam.<your-tailnet>.ts.net, this laptop
included, and alerts carry footage links that work from anywhere.

## Development

```powershell
cd events-api; pnpm install; pnpm dev     # API on http://127.0.0.1:3000
pnpm test; pnpm typecheck

cd web; pnpm install; pnpm dev            # web app with hot reload; talks to the API above
pnpm build                                # what the API serves in a session

cd detector; uv sync; uv run pytest       # detector tests (no model needed)
uv run petcam-detector                    # the detector alone; settings in config/detector.json over config/defaults/
uv run petcam-measure                     # how well it detects, on ESC-50 clips (downloads them once)
uv run petcam-scenario                    # builds the fake camera's sound from ESC-50 clips
uv run petcam-snapshot                    # a frame with the zones and the dog drawn on it
```

No phone or dog at hand? `.\start-session.ps1 -FakeCamera` runs everything with a test picture and a
looping sound scenario (barking long enough to alert, glass breaking, everyday sounds) instead of the
phone. It needs FFmpeg (`winget install Gyan.FFmpeg`) and the scenario built once. Alerts go out as
usual, so expect Discord messages; `-FakeCameraVideo dog.mp4` uses a video's picture instead.

## Forbidden zones

Zones live in `config/zones.json` (made by setup from `config/defaults/zones.json`) as named outlines on the picture, with points from 0 to 1 across
and down:

```json
{ "zones": [{ "name": "sofa", "points": [[0.1, 0.55], [0.6, 0.55], [0.6, 0.9], [0.1, 0.9]] }] }
```

With the camera in place, `uv run petcam-snapshot` (in `detector/`, during a session) saves
`detector/samples/snapshot.png`: the current frame with a grid every 0.1 to read the points off,
the zones, and the dog's box with a dot at its feet. The dog is in a zone when its feet are, for
two frames in a row (one second); it has left after 5 seconds out of it. Alerts and the web app
name the zone. Without zones the detector does not look at the picture at all. `PETCAM_ZONES`
points to another zones file, for example one drawn on a test video.
