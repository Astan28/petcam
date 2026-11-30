# Run PetCam yourself

You need: a Windows 10 or 11 laptop that stays at home and plugged in, an old Android phone, a
Discord account for the alerts, and a free Tailscale account to watch from your own phone.

## The camera phone

1. Install **IP Webcam** from the Play Store.
2. In IP Webcam: **Connection settings → Login/password**: set a login and a password. Setup asks
   for them.
3. Keep it alive: Android settings → Apps → IP Webcam → Battery → **No restrictions** (on Xiaomi
   phones also allow **Autostart**). The stream keeps going with the screen off.
4. Plug it in, mount it where it sees the room, and tap **Start server** at the bottom of IP Webcam.
   It must be on the same Wi-Fi as the laptop.

## The laptop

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

![The "Open on your phone" page with its QR code](images/phone-page.png)

## Every day

- **Start PetCam** on the desktop: a window opens, then the app in the browser. Leave the window
  open; close it to stop PetCam. If the router gave the phone a new address, PetCam finds it and
  asks you to check that address on the phone before using it.
- **Update PetCam**, now and then, with PetCam stopped. Your settings are kept; if anything fails,
  it goes back to the version you had.
- Your settings are in `config\` (alert rules, forbidden zones) and `.env` (camera, Discord); the
  defaults that come with PetCam are in `config\defaults\`. A setting missing from your file takes
  its default. If something went wrong, the logs of the last two weeks are in `logs\`.

## Forbidden zones

Zones live in `config\zones.json` as named outlines on the picture, with points from 0 to 1 across
and down:

```json
{ "zones": [{ "name": "sofa", "points": [[0.1, 0.55], [0.6, 0.55], [0.6, 0.9], [0.1, 0.9]] }] }
```

With the camera in place and PetCam running, `uv run petcam-snapshot` (in `detector\`) saves
`detector\samples\snapshot.png`: the current frame with a grid every 0.1 to read the points off,
the zones, and the dog's box with a dot at its feet. The dog is in a zone when its feet are, for
two frames in a row (one second); it has left after 5 seconds out of it. Alerts and the web app
name the zone. Without zones the detector does not look at the picture at all. Drawing zones in the
web app is planned (roadmap step 10).
