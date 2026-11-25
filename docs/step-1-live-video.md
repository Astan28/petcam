# Step 1: live video on home Wi-Fi

**Done when** the phone's picture and sound play on the PC for 30 minutes without dropping.
The phone runs the IP Webcam app; MediaMTX on the PC pulls its stream and serves it to browsers.
This step needs no code of ours. These instructions have not been run yet; correct them as you go.
The full list of what to check is in [phone-test.md](phone-test.md).

```
Phone: IP Webcam ──RTSP, home Wi-Fi──► PC: MediaMTX ──WebRTC──► browser
```

## 1. Get the tools

- **MediaMTX**: download `mediamtx_v1.23.0_windows_amd64.zip` from the
  [releases page](https://github.com/bluenviron/mediamtx/releases/tag/v1.23.0) and put
  `mediamtx.exe` in `media/bin/`.
- **IP Webcam** on the phone, from the Play Store.

## 2. Set up IP Webcam

1. In the app's video settings: H.264, 1280×720, about 15 fps, rear camera.
2. In the audio settings, choose **Opus** if it is offered. Browsers play only Opus, G.722 or G.711
   in live view, MediaMTX does not convert audio, and G.711 cuts the sound to 8 kHz, which hurts
   detection. AAC is not a failure: the live view then has no sound, but the recording and the
   detector still get it.
3. Start the server in the app. It shows the phone's address, such as `http://192.168.1.60:8080`.
4. Open that address in a browser on the PC to check that the picture works there.
5. Find the RTSP addresses the app offers (on its start screen or in its help). Copy the exact
   address from the app: the file name `h264_opus.sdp` used in this repo's config is only a guess
   and has not been checked against the app. Pick the one with the audio format you chose.

If the router allows it, reserve fixed addresses for the phone and the PC, so the address in the
config keeps working.

## 3. Point MediaMTX at the phone

In [mediamtx.yml](../media/mediamtx.yml), set `source` under `paths: dog:` to the RTSP address from
section 2. Then, from `media/`:

```powershell
.\bin\mediamtx.exe mediamtx.yml
```

The log should say that the source is ready. If the phone goes away, MediaMTX retries the source
every 5 seconds by itself. Open `http://localhost:8889/dog` on the PC. The player
starts muted; unmute to check the sound.

To watch from another device on the home network, use `http://<PC address>:8889/dog`. If Windows
asks, allow MediaMTX on **private** networks only (TCP 8889, UDP 8189).

## If it fails

- **MediaMTX cannot reach the source:** check the phone's address and the RTSP file name, and that
  IP Webcam is still running on the phone.
- **Picture but no sound:** the audio format is probably AAC, which MediaMTX does not pass to
  WebRTC (its log says `skipping track`). Choose Opus (or G.711 if nothing else works) in IP Webcam
  to hear it in the browser. The recording and the detector still get the AAC sound.
- **The page loads but no video arrives:** the firewall is probably blocking UDP 8189. Try
  `webrtcLocalTCPAddress: :8189` in `mediamtx.yml` and allow that TCP port.
- **IP Webcam does not run or stops by itself:** try the browser fallback below.

## Fallback: the phone's browser as the camera

Only if IP Webcam fails. A browser may use the camera only over HTTPS, so the PC needs a certificate
that the phone trusts.

1. Install [mkcert](https://github.com/FiloSottile/mkcert#installation). From `media/`:
   ```powershell
   mkcert -install
   mkdir certs
   mkcert -key-file certs/petcam.key -cert-file certs/petcam.crt <PC address> localhost
   ```
2. `mkcert -CAROOT` prints the folder holding `rootCA.pem`. Copy **only** `rootCA.pem` to the phone
   and install it as a CA certificate (the phone needs a screen lock first). Never copy or share
   `rootCA-key.pem`: whoever has it can impersonate websites to devices that trust it.
3. In `mediamtx.yml`: set `webrtcEncryption: true`, add `webrtcServerKey: certs/petcam.key` and
   `webrtcServerCert: certs/petcam.crt`, remove the `source` and `rtspTransport` lines under `dog`,
   and add a `publish` permission for `dog`.
4. Phone, in Chrome: `https://<PC address>:8889/dog/publish`. PC: `https://localhost:8889/dog`.
