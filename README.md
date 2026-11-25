# PetCam

An old Android phone as a dog camera. The PC at home receives the stream, detects events such as
barking or entering a forbidden zone, logs them and sends notifications.

**Status:** project skeleton. No video has been streamed yet; start with
[step 1](docs/step-1-live-video.md).

| Folder | Contents |
|---|---|
| `media/` | MediaMTX configuration (receives and serves the live stream) |
| `events-api/` | Node/TypeScript API for events; only `/health` so far |
| `docs/` | [Notes and decisions](docs/notes.md), [design and roadmap](docs/design.md), [step 1](docs/step-1-live-video.md), [phone test](docs/phone-test.md) |

The Python detector gets its own folder in step 3.

## Events API

Needs Node 23.6 or newer (it runs TypeScript directly) and pnpm.

```powershell
cd events-api
pnpm install
pnpm dev        # http://127.0.0.1:3000/health
pnpm test
pnpm typecheck
```
