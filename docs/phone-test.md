# Phone test checklist

This test decides whether the old phone, running the IP Webcam app, can be the camera. Follow
[step 1](step-1-live-video.md) for the setup; this list says what to check along the way. Fill in
the **Results** table at the end as you go and copy it into [notes.md](notes.md) afterwards.

Plan about 1.5 hours: 20 minutes of setup, a 30-minute run, and time for retries.

The test runs with the development laptop. PetCam moves to the Dell G15 later; then only the
phone's and the PC's addresses in the config change.

## 0. Before you start

- Charge the phone fully, and use a good cable and charger.
- **Look at the battery.** An old phone that stays plugged in for hours can swell. If the back is
  bulging or the screen is lifting, stop: that changes the plan more than any app.
- Know your home network range: run `ipconfig` on the PC. If the IPv4 address does not start with
  `192.168.`, add your range (for example `10.0.0.0/8`) to `ips` in
  [mediamtx.yml](../media/mediamtx.yml), or the PC's own browser is the only one allowed to watch.
- Check that the phone is on the same network as the PC, not a guest network. Guest networks often
  block devices from seeing each other.
- If the router allows it, reserve fixed addresses for the phone and the laptop.

## 1. Identify the phone

| What | Where to find it |
|---|---|
| Model | Settings → About phone |
| Android version | Settings → About phone |
| MIUI version | Settings → About phone |
| IP Webcam version | Play Store, or the app's About page |
| Developer name and minimum Android version on the Play Store page | Play Store → IP Webcam → About this app. The research found the developer listed as Thyoni Tech, while the developer's own privacy page names Pavel Khlebovich: check that you installed the right app, and that this phone is offered it |

## 2. Stream and watch

Follow step 1, sections 2 and 3.

**Check:**
- IP Webcam's own page shows the picture in a PC browser.
- `http://localhost:8889/dog` shows the picture through MediaMTX.
- Sound plays after unmuting.

## 3. Audio

The sound has to be good enough for detecting barking and crashes, so note exactly what was used.

- Which audio formats does IP Webcam offer? The Play Store page says "wav, opus and AAC"; the
  developer's own pages do not list RTSP addresses, so the names in our docs are guesses.
- **List every RTSP address the app offers**, then open each in VLC on the PC (Media → Open Network
  Stream) and check Tools → Codec Information for the video and audio codec of each. Write the list
  in the results table. Use the address with Opus for MediaMTX.
- Does sound play in the MediaMTX viewer with Opus? If you had to use G.711 (ulaw), note it.
- **If only AAC is offered:** that is not a failure for us. MediaMTX cannot play AAC in the browser,
  so the live view shows video without sound (the MediaMTX log says `skipping track`), but the
  recording and the detector still get the AAC. Check that this is what you see, and that VLC plays
  the AAC sound from `rtsp://localhost:8554/dog`.
- Does IP Webcam have settings for **noise suppression** or **gain**? Noise suppression is designed
  to remove sounds such as barking; if there is a switch, turn it off.

## 4. Quality (5 minutes)

- **Delay:** clap in front of the phone and see how late it shows on the PC. Under 1 second is
  good; up to 3 seconds is fine for us.
- **Sound range:** from where the camera will stand, have someone talk at normal volume in the next
  room. Can you hear it? Drop something small, such as a spoon, on the floor and on the table.
- **Low light:** close the curtains or dim the lights to evening level. Is the room still visible?
  The phone has no night vision.
- **Wi-Fi:** stand the phone where it will actually be mounted. The Redmi 4A has 2.4 GHz Wi-Fi only,
  so check that your router has 2.4 GHz turned on and that the signal reaches that spot.

## 5. Staying alive

1. **Screen off:** turn the phone's screen off with the power button and wait 2 minutes. Does the
   stream on the PC keep going? If not, look in IP Webcam's settings for background or power
   options and try again.
2. **MIUI battery saver:** Settings → Apps → IP Webcam → Battery saver → **No restrictions**, and
   allow Autostart. MIUI is known for killing background apps.
3. **Wi-Fi drop:** turn the phone's Wi-Fi off for 30 seconds and on again. Does the picture come back
   on the PC without touching anything? MediaMTX retries a lost source by itself every 5 seconds
   (confirmed in its source code); the questions are how long the picture takes to return and
   whether IP Webcam keeps serving.
4. **MediaMTX restart:** stop MediaMTX and start it again. Does the stream come back?

## 6. The 30-minute run

Phone plugged in and mounted, screen **off** if that worked in section 5. Start the stream and
leave it for 30 minutes. While it runs, open `chrome://webrtc-internals` on the PC in a second tab:
it shows bitrate, frame rate and lost packets for the incoming stream.

At the end, note:

- Did it drop? How many times, and did it recover on its own?
- Phone temperature: cool, warm, or hot to hold?
- Battery level at the start and at the end (while charging).
- Was the picture smooth the whole time, or did it freeze or turn blocky?

## 7. If IP Webcam fails

Try the browser fallback at the end of step 1. Note the Chrome version (`chrome://version`) and
whether Chrome can be updated. If it is a Redmi 4A on Android 7, I believe Chrome cannot go past
version 119.

## Results

| Item | Result |
|---|---|
| Model / Android / MIUI | Redmi 4A / Android 7.1.2 / MIUI 10.2.3 (same Wi-Fi as the PC, network 192.168.x) |
| IP Webcam version, developer name, minimum Android on Play Store | 1.19.0.913, installs on Android 7.1.2 |
| Battery condition | OK, no swelling |
| Every RTSP address offered, with its video and audio codec (from VLC) | All need the app's login (digest). `h264_opus.sdp`: H.264 + Opus 48 kHz stereo; `h264_ulaw.sdp`: H.264 + G.711 µ-law 8 kHz; `h264_aac.sdp`: H.264 + AAC 44.1 kHz mono; `h264_pcm.sdp`: H.264 + L16 PCM 44.1 kHz mono; `h264.sdp`: H.264 only (checked with RTSP DESCRIBE, not VLC) |
| RTSP address and audio format used | `rtsp://192.168.1.197:8080/h264_opus.sdp`, Opus |
| Noise suppression switch? | None (only "detection sensitivity", for the app's own motion and sound detection) |
| Delay | 2–3 s (phone → MediaMTX → web app Live screen); picture and Opus sound both play |
| Sound range (voice, dropped spoon) | |
| Low-light picture | |
| Wi-Fi at the mounting spot | |
| Survives screen off? | Yes |
| Recovers after Wi-Fi drop / MediaMTX restart? | Yes, both on their own. Ctrl+C stopped the session cleanly (the API recorded the session's end) and `start-session.ps1` started it again |
| 30-minute run: drops, temperature, battery | Not done yet |
| Browser fallback (only if needed) | |
| Anything surprising | |
