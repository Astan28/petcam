# Facts for steps 1–3

Researched 2026-12-25 against primary sources only (project docs and source code on GitHub, PyPI file
lists, Discord's developer docs, the app's Play Store page and developer site). Nothing here was tried
on the real phone. Where a source is silent it says **not documented**.

Scratch checks I ran myself on this laptop (Python 3.14.3, Windows x64, fresh uv venv):
`av 19.1.0`, `numpy 2.5.5`, `onnxruntime 1.32.0`, `opencv-python-headless 5.1.0.95` and
`ai-edge-litert 2.5.0` all installed from wheels and imported. The official YAMNet TFLite file loaded
and reported its tensors (see C).

## Answers at a glance

| Question | Answer | Confidence |
|---|---|---|
| A0. Does MediaMTX v1.23.0 exist? Newest? | Yes, released 2026-12-21. It is also the newest release (v1.22.1 was 2026-12-03). | High |
| A1. Pull RTSP from phone | `paths.dog.source: rtsp://…`, `rtspTransport: tcp`, `sourceOnDemand: false` (default). If the source dies, MediaMTX retries every 5 s, fixed, no config key. | High (code) |
| A2. Recording | `record: true`, `recordPath`, `recordFormat: fmp4` (or `mpegts`), `recordSegmentDuration` (default 1h), `recordDeleteAfter: 7d`. | High |
| A3. Playback | `playback: true`, port 9996. `GET /get?path=dog&start=<RFC3339>&duration=<seconds>`. Needs `%f` in `recordPath` and a `playback` permission. | High |
| A4. WebRTC codecs | Video AV1, VP9, VP8, H265, H264. Audio **Opus, G722, G711 only**. No audio transcoding. AAC audio is dropped from WebRTC (video still plays); recording and RTSP keep it. | High (code) |
| A5. Your `mediamtx.yml` | No wrong or renamed keys. Two gaps for later steps: no `playback` permission, and no `record`/`playback` keys yet. | High |
| B1. IP Webcam RTSP paths and audio per path | **Not documented** on the developer's pages. Play Store says audio streaming is "wav, opus and AAC". G.711 is not mentioned. Read the real list off the phone. | Low |
| B2. Min Android, screen off | Min Android **not documented** in what I could read (Play page is script-rendered). Screen-off: **not documented**. Phone test must decide. | Low |
| C1. Wheels for CPython 3.14, Windows x64 | Yes for onnxruntime, numpy, opencv-python(-headless), av, tensorflow, ai-edge-litert, torch. Ultralytics is pure Python. **tflite-runtime: no**, dead since 2023. | High |
| C2. YAMNet | Official: TF Hub/Kaggle (TF2 and TFLite) plus the tensorflow/models repo. No first-party ONNX. Input 16 kHz mono float32 in [-1, 1]; 0.96 s patches (0.975 s of audio); 521 classes. | High (ONNX: "none found") |
| C3. Class map | Dog 69, Bark 70, Yip 71, Howl 72, Bow-wow 73, Growling 74. Crash-type classes all exist (list in C). | High |
| C4. Python pin | 3.14 works for everything needed. Pin 3.13 only if something breaks. PyAV for audio and video from RTSP. | Medium (judgement) |
| D. Discord webhook | `POST` JSON `{"content": "..."}`, `content` max 2000 chars. 204 on success. Rate limits are per route, read headers and `retry_after`. | High, except link rendering |

## A. MediaMTX

Pinned version: `v1.23.0`, tag published 2026-12-21T15:55:19Z, asset `mediamtx_v1.23.0_windows_amd64.zip`
exists. Source: https://api.github.com/repos/bluenviron/mediamtx/releases (newest three: v1.23.0,
v1.22.1, v1.22.0). Release page: https://github.com/bluenviron/mediamtx/releases/tag/v1.23.0

Reference config, same tag: https://github.com/bluenviron/mediamtx/blob/v1.23.0/mediamtx.yml
Docs, same tag: https://github.com/bluenviron/mediamtx/tree/v1.23.0/docs

### A1. Pulling RTSP from the phone

Keys (all in `mediamtx.yml` v1.23.0, under `paths:` / `pathDefaults:`):

| Key | Default | Meaning |
|---|---|---|
| `source` | `publisher` | `rtsp://user:pass@host:port/path` pulls from an RTSP server or camera. |
| `rtspTransport` | `automatic` | `automatic`, `udp`, `multicast` or `tcp`. |
| `sourceOnDemand` | `false` | `false` = pulled all the time. `true` = only while a reader is connected. |
| `sourceOnDemandStartTimeout` / `sourceOnDemandCloseAfter` | 10s / 10s | Only used with on-demand. |
| `rtspAnyPort`, `rtspRangeType` etc. | | Not needed. |

Global `readTimeout: 10s` and `writeTimeout: 10s` also apply to the RTSP client connection.

Retry behaviour: **not documented in the docs or the config file**. In the source,
`internal/staticsources/handler.go` at v1.23.0 sets `retryPause = 5 * time.Second`. When the source
errors out the handler logs the error, marks the path not ready, and creates the source again after
5 s, indefinitely. It is a constant, not configurable.
https://github.com/bluenviron/mediamtx/blob/v1.23.0/internal/staticsources/handler.go

What happens when the phone disappears and returns: the source session ends (at the latest after the 10 s read
timeout), the path goes not-ready, and a new attempt starts 5 s after the failure. Each failed attempt is
logged at error level. What WebRTC viewers see in between is **not documented**; the optional
`alwaysAvailable` feature (plays an offline segment) exists but is off by default
(https://github.com/bluenviron/mediamtx/blob/v1.23.0/docs/2-features/07-always-available.md). Test with
phone-test section 5.

### A2. Recording in segments

Source: https://github.com/bluenviron/mediamtx/blob/v1.23.0/docs/2-features/08-record.md and the
config reference above. Under the path (or `pathDefaults`):

| Key | Default | Notes |
|---|---|---|
| `record` | `false` | Set `true`. |
| `recordPath` | `./recordings/%path/%Y-%m-%d_%H-%M-%S-%f_%z` | Extension added automatically (`.mp4` for fmp4, `.ts` for mpegts). Variables: `%path %Y %m %d %H %M %S %f %z %s`. |
| `recordFormat` | `fmp4` | Options: `fmp4` (fragmented MP4), `mpegts`. |
| `recordPartDuration` | `1s` | Flush interval. A crash loses at most the last part. |
| `recordMaxPartSize` | `50M` | RAM guard. |
| `recordSegmentDuration` | `1h` | "Minimum duration of each segment." Max 1 day (code check). |
| `recordDeleteAfter` | `1d` | `0s` disables deletion. Must not be lower than `recordSegmentDuration` (code check). |

Duration syntax accepts days: `internal/conf/duration.go` parses a leading `^[0-9]+d`, so
`recordDeleteAfter: 7d` is valid (so is `168h`).
https://github.com/bluenviron/mediamtx/blob/v1.23.0/internal/conf/duration.go

Validation rules in `internal/conf/path.go` (v1.23.0): `recordPath` must contain `%path`, and either `%s` or
all of `%Y %m %d %H %M %S`; with `playback: true` it must also contain `%f`.

Codecs allowed in fMP4: video AV1, VP9, H265, H264, MPEG-4 video, MPEG-1/2 video, M-JPEG; audio Opus,
AAC, MP3, AC-3, G711, LPCM. So AAC and G.711 can be recorded.

### A3. Playback server

Source: https://github.com/bluenviron/mediamtx/blob/v1.23.0/docs/2-features/09-playback.md

```yml
playback: yes
playbackAddress: :9996      # default
```

Fetch a time range as video:

```
http://<host>:9996/get?path=dog&start=<RFC3339>&duration=<seconds>[&format=mp4]
```

- `start`: RFC3339 date, URL-encoded, e.g. `2026-12-25T14%3A02%3A00%2B02%3A00`.
- `duration`: maximum length in **seconds** (decimals allowed, e.g. `200.5`).
- `format` (optional): `fmp4` (default) or `mp4`. The docs say fMP4 plays directly in a `<video>` tag and that
  `format=mp4` helps players with limited fMP4 support.
- List what exists: `/list?path=dog&start=<RFC3339>&end=<RFC3339>` returns JSON of
  `{start, duration, url}` spans (start/end optional).
- Needs the `playback` action in `authInternalUsers` (see A5). v1.23.0 release notes: `/get` and `/list`
  return 404 if no usable footage; unfinished data is skipped.
  https://github.com/bluenviron/mediamtx/releases/tag/v1.23.0

Not documented: how a range that spans several segments or a gap is stitched. Test it.

### A4. WebRTC reading and audio

- Supported codecs when reading with WebRTC: video AV1, VP9, VP8, H265, H264; audio **Opus, G722, G711
  (PCMA, PCMU)**.
  https://github.com/bluenviron/mediamtx/blob/v1.23.0/docs/4-read/03-webrtc.md
- Browser limits: H265 is unreliable; H264 with B-frames does not work. The docs suggest re-encoding to H264
  baseline + Opus with FFmpeg if needed.
  https://github.com/bluenviron/mediamtx/blob/v1.23.0/docs/2-features/25-webrtc-specific-features.md
- **No audio transcoding.** The docs say to use FFmpeg or GStreamer for re-encoding
  (https://github.com/bluenviron/mediamtx/blob/v1.23.0/docs/2-features/06-remuxing-reencoding-compression.md);
  the WebRTC code (`internal/protocols/webrtc/from_stream.go`) has audio cases only for Opus, G722, G711 and
  LPCM. Your belief is correct.
- **AAC audio:** no track is created for it. `FromStream` logs `skipping track N (...)` as a warning and carries
  on, so a stream with H264 + AAC plays in the browser **with video and no sound**. It is only an error
  (`the stream doesn't contain any supported codec`) when nothing at all is playable.
  https://github.com/bluenviron/mediamtx/blob/v1.23.0/internal/protocols/webrtc/from_stream.go
  The RTSP output to the detector and the recording still carry AAC.
- Not documented: which of G722/G711 each browser plays. Check in Chrome during the phone test.

### A5. Review of `media/mediamtx.yml`

Checked every key against the v1.23.0 reference file.

Valid and correctly spelled: `webrtc`, `webrtcAddress`, `webrtcLocalUDPAddress`, `webrtcEncryption`, `rtsp`,
`rtspAddress`, `rtspTransports`, `rtmp`, `hls`, `srt`, `moq`, `authInternalUsers` (`user`, `pass`, `ips`,
`permissions` with `action` and `path`), `paths`, `source`, `rtspTransport`. Nothing is renamed or removed in
this version. `moq: false` exists as a global switch (new since the MoQ server was added).

Behaviour to know about:

- Your `authInternalUsers` list replaces the default one, so the default "any user may publish/read/playback"
  entry and the localhost API/metrics/pprof entry are gone. That is fine, since the API is off.
- Allowed actions in v1.23.0: `publish, read, playback, api, metrics, pprof, ui`. Your list has only `read`.
  **Playback (step 3) is a separate action**, so `/get` would be refused. Add `playback` for the same path.
- `rtspTransports: [tcp]` on the server means the detector must connect with TCP (no UDP, no multicast).
- `ips` also covers the phone-test note: any LAN not in `192.168.0.0/16` is refused.
- `sourceOnDemand` defaults to `false`, so the phone is pulled continuously, which you need for recording.
- Missing for the stated intent only at step 3: `record`, `recordDeleteAfter`, `playback` (below).

Corrected/extended YAML (step 1 content unchanged; step 3 lines marked):

```yaml
webrtc: true
webrtcAddress: :8889
webrtcLocalUDPAddress: :8189
webrtcEncryption: false

rtsp: true
rtspAddress: 127.0.0.1:8554
rtspTransports: [tcp]

rtmp: false
hls: false
srt: false
moq: false

playback: true                 # step 3
playbackAddress: 127.0.0.1:9996  # step 3; use :9996 if the web app or Discord links must reach it directly

authInternalUsers:
  - user: any
    pass:
    ips: ["127.0.0.1", "::1", "192.168.0.0/16", "100.64.0.0/10"]
    permissions:
      - action: read
        path: dog
      - action: playback       # step 3
        path: dog

paths:
  dog:
    source: rtsp://192.168.1.60:8080/<path from phone>
    rtspTransport: tcp
    record: true               # step 3
    recordFormat: fmp4         # step 3 (default)
    recordSegmentDuration: 10m # step 3; default 1h is fine, shorter means finer-grained files
    recordDeleteAfter: 7d      # step 3
    # recordPath default already contains %path and %f, as playback requires
```

`playbackAddress` is a choice, not a fix: the default is `:9996` (all interfaces). If the API proxies playback
on the same laptop, `127.0.0.1:9996` is enough; if the link in a Discord alert must open the recording
straight from a phone over Tailscale, keep `:9996` and the `ips` list above. Note that `playback` uses its own
port, so firewall rules and `tailscale serve` need it too.

## B. IP Webcam

Identity: Play Store id `com.pas.webcam`, name "IP Webcam", listed developer **"Thyoni Tech"**, website
http://ip-webcam.appspot.com. The developer's privacy page names **Pavel Khlebovich** as author, so it is
the same app. Last updated on Play: May 26, 2026. 10M+ downloads. Free (with ads) and a Pro app
(`com.pas.webcam.pro`, updated May 22, 2026).
https://play.google.com/store/apps/details?id=com.pas.webcam , http://ip-webcam.appspot.com/privacy

### B1. RTSP paths, audio, video

- The Play description mentions no RTSP at all. Its relevant lines (read 2026-12-25): "Audio streaming in wav,
  opus and AAC (AAC requires Android 4.1+)"; "Video recording in WebM, MOV, MKV or MPEG4 (on Android 4.1+)";
  "View your camera on any platform with VLC player or web browser."
- The developer's site pages I could reach (`/`, `/cheats.html`, `/privacy`, `/static/doc.html`) cover the PC
  adapter, cheat codes and privacy. **None lists RTSP URL paths or RTSP codecs.** The description refers to an
  FAQ but gives no link I could resolve.
- So the claims in your docs (`/h264_opus.sdp`, `/h264_aac.sdp`, `/h264_ulaw.sdp`) are **unverified**; the only
  sources found were search results for third-party sites, which I did not use as evidence.
- The cheats page documents `set(Audio,0|1|2)` (0 audio on, 1 audio off, 2 audio only) and `set(Awake,true)`
  ("Stay awake"). http://ip-webcam.appspot.com/cheats.html
- Not documented: G.711, any noise-suppression or gain switch, and which video codecs RTSP offers (H.264 is
  assumed).

What to check on the phone: the app's start screen / "Help" list of RTSP URLs; open each in VLC and read
Tools → Codec Information (audio codec, sample rate, channels); whether the audio-format setting
(Opus / AAC / PCM) changes the offered URLs; any "noise suppression" or "gain" setting.

### B2. Minimum Android, screen off

- Minimum Android version of the current release: **not documented** in anything I could read. The Play page
  renders "Requires Android" only through script and the fetched HTML does not contain it. Check on the Redmi 4A
  (Android 7 expected, to confirm) by installing from the Play Store; if it is offered, it works at that level.
- Screen-off streaming: **not documented**. The cheat `set(Awake,true)` ("Stay awake") and the description's
  mention of "Night mode" hint at screen and wake settings but do not state what happens with the screen off.
  Treat your decision in notes.md ("keeps streaming with the screen off") as unconfirmed until phone-test
  section 5.

## C. Python detector stack (CPython 3.14, Windows x64)

Wheels checked in each package's PyPI file list (`https://pypi.org/pypi/NAME/json`, read 2026-12-25).

| Package | Newest | cp314 win_amd64 wheel? | Evidence |
|---|---|---|---|
| onnxruntime | 1.32.0 (2026-11-13) | **Yes**: `cp314-cp314-win_amd64` | https://pypi.org/project/onnxruntime/1.32.0/#files |
| numpy | 2.5.5 (2026-11-15; 2.6.0rc1 exists) | **Yes**: `cp314-cp314-win_amd64` | https://pypi.org/project/numpy/2.5.5/#files |
| opencv-python | 5.1.0.95 (2026-11-17; 4.14.0.94 is the newest 4.x) | **Yes**: one `cp37-abi3-win_amd64` wheel covers 3.7+ including 3.14 | https://pypi.org/project/opencv-python/5.1.0.95/#files |
| opencv-python-headless | 5.1.0.95 | **Yes**, same abi3 wheel | https://pypi.org/project/opencv-python-headless/5.1.0.95/#files |
| av (PyAV) | 19.1.0 (2026-12-12), requires Python ≥3.12 | **Yes**: `cp312-abi3-win_amd64` covers 3.14 (also a 3.14t wheel) | https://pypi.org/project/av/19.1.0/#files |
| ultralytics | 8.4.257 (2026-12-25) | Pure-Python wheel `py3-none-any`; classifiers list 3.8–3.15. Needs torch + torchvision: torch 2.16.0 has `cp314-cp314-win_amd64` | https://pypi.org/project/ultralytics/ , https://pypi.org/project/torch/2.16.0/#files |
| tensorflow | 2.22.1 (2026-12-22) | **Yes**: `cp314-cp314-win_amd64` | https://pypi.org/project/tensorflow/2.22.1/#files |
| tflite-runtime | 2.14.0 (2023-10-03) | **No.** Last release is old, Linux-only wheels, no Windows | https://pypi.org/project/tflite-runtime/#files |
| ai-edge-litert | 2.5.0 (2026-12-17) | **Yes**: `cp314-cp314-win_amd64` | https://pypi.org/project/ai-edge-litert/2.5.0/#files |

Notes:
- Ultralytics licensing: **not checked in this pass** (from memory it is AGPL-3.0 with a paid option; confirm at
  https://github.com/ultralytics/ultralytics before making the repo public).
- Ultralytics pulls in PyTorch (large). You only need it to export a YOLO model once; the detector can then run
  the exported ONNX file with onnxruntime. That export route is documented by Ultralytics but I did not read it
  in this pass: **unverified**.
- LiteRT is the renamed TensorFlow Lite. The official docs say the `Interpreter` API remains for backward
  compatibility. https://developers.google.com/edge/litert/inference . `tflite-runtime` is superseded by
  `ai-edge-litert` on PyPI (inferred from the dates and the identical description text; no explicit
  deprecation notice found).

### YAMNet

Official forms:
- **TensorFlow Hub / Kaggle**: `https://tfhub.dev/google/yamnet/1` (redirects to
  https://www.kaggle.com/models/google/yamnet; model description: "An audio event classifier trained on the
  AudioSet dataset"). The Kaggle model page is script-rendered, so I could not read its variants list.
- **Official TFLite**: `https://tfhub.dev/google/lite-model/yamnet/classification/tflite/1` (redirects to
  https://www.kaggle.com/models/google/yamnet/tfLite/classification-tflite/1). I downloaded it and loaded it
  with `ai-edge-litert 2.5.0` on Python 3.14.3: **input `float32[15600]`** (15600 samples = 0.975 s at 16 kHz),
  **output `float32[1, 521]`** scores. The accompanying label file has 521 lines in the same order as the
  official class map (compared line by line: identical).
- **Keras code and weights**: https://github.com/tensorflow/models/tree/master/research/audioset/yamnet (last
  commit touching it: 2025-02-18). Weights `https://storage.googleapis.com/audioset/yamnet.h5`. README says it
  needs Keras 2 (`tf-keras`) and "is incompatible with Keras 3".
- **ONNX: no first-party or official ONNX version found.** Any ONNX YAMNet would be a conversion by someone else
  (e.g. tf2onnx) or a third-party upload. Not verified. The practical route is the official TFLite file run
  with `ai-edge-litert`, or the TF Hub SavedModel with full TensorFlow.

Input format:
- Source: https://github.com/tensorflow/models/blob/master/research/audioset/yamnet/README.md and
  https://www.tensorflow.org/hub/tutorials/yamnet
- TF Hub model: waveform mono **16 kHz**, normalised to **[-1.0, 1.0]**; returns `scores, embeddings,
  spectrogram`. "The expected audio file should be a mono wav file at 16kHz sample rate."
- Features: 25 ms STFT window, 10 ms hop, 64 mel bins (125–7500 Hz), log(mel + 0.001), framed into 0.96 s
  patches with 50% overlap (0.48 s hop). "You need at least 975 ms of input waveform to get the first frame of
  output scores." The TFLite model takes exactly 15600 samples per call.
- Output: **521** classes (AudioSet's 527 minus six dropped on fairness review).
- Reported quality: balanced mAP 0.306, d-prime 2.318 on the AudioSet eval set.

Class map (https://github.com/tensorflow/models/blob/master/research/audioset/yamnet/yamnet_class_map.csv,
521 rows, `index,mid,display_name`). Indices are the model output index:

| Intent | Classes present (index) |
|---|---|
| Barking / howling | Dog (69), Bark (70), Yip (71), Howl (72), Bow-wow (73), Growling (74), Whimper (dog) (75); also Whimper (21), "Canidae, dogs, wolves" (117) |
| Crash / sudden noise | "Smash, crash" (463), Breaking (464), Glass (435), Shatter (437), "Thump, thud" (454), Thunk (455), Bang (460), Slam (352), Crack (434), Boom (430), Clang (478), Clatter (483), Knock (353), Explosion (420), "Gunshot, gunfire" (421), Firecracker (427) |

All the classes your design lists (smash/crash, glass, shatter, thump/thud, bang, breaking) exist. Whether
YAMNet scores a dog knocking something over high on these classes is a measurement question for step 6/7.

### Version pin and reading RTSP

**Recommendation: pin Python 3.14 if you like, 3.13 if you want margin; both work today.** Reasons:
- Every runtime library the detector needs has a Windows x64 wheel for 3.14 (table above), and I installed and
  imported av, numpy, onnxruntime, opencv-python-headless and ai-edge-litert on 3.14.3 here.
- The only risk in the stack is Ultralytics/torch (heavy, fast-moving). Keep that out of the detector's runtime
  dependencies by exporting once, so a torch problem on a new Python does not block steps 3–5.
- The G15 laptop gets the same pinned version through `uv` and a `.python-version` file; no wheel gap on 3.14
  today means the pin is a preference, not a need. A 3.13 pin costs nothing and avoids being first in line when a
  library's 3.14 wheel lags in the future. Use `av` ≥ 19 and `numpy` 2.x for either.

Reading video and audio from RTSP in Python on Windows:
- **PyAV (recommended).** It wraps FFmpeg libraries bundled in the wheel (no separate FFmpeg install; the
  codecs `h264`, `aac`, `opus`, `libopus`, `pcm_mulaw` were all present in my 19.1.0 install). One
  `av.open(url, options={"rtsp_transport": "tcp", ...})` gives video and audio streams from the same
  container; `container.decode(video=0, audio=0)` yields both, in order, with timestamps. PyAV documents
  `start_time_realtime` as "RTSP computes it from RTCP sender reports". Docs:
  https://pyav.basswood.io/docs/stable/api/container.html . Options are FFmpeg's RTSP options:
  `rtsp_transport` = udp/tcp/udp_multicast/http/https, `timeout` = socket TCP I/O timeout in microseconds
  (https://ffmpeg.org/ffmpeg-protocols.html). Resample the audio to 16 kHz mono float32 with
  `av.AudioResampler` (usage not read from PyAV docs in this pass: **verify**).
- **OpenCV.** MediaMTX's own docs show `cv2.VideoCapture('rtsp://localhost:8554/mystream')` for video
  (https://github.com/bluenviron/mediamtx/blob/v1.23.0/docs/4-read/12-python-opencv.md). OpenCV 4.x source
  defines opt-in audio properties (`CAP_PROP_AUDIO_STREAM`, `CAP_PROP_AUDIO_SAMPLES_PER_SECOND`, …, default
  audio off) and open/read timeouts for the FFmpeg backend
  (https://github.com/opencv/opencv/blob/4.x/modules/videoio/include/opencv2/videoio.hpp). Whether audio
  capture works over RTSP is **not documented** there. Use OpenCV only if video alone is enough.
- **ffmpeg subprocess.** Works, but you must ship an FFmpeg binary on Windows and pipe raw frames and PCM over
  two pipes; more plumbing than PyAV. Not read from FFmpeg docs beyond the option names above.
- Practical point from A2/A4: since the detector pulls from MediaMTX over RTSP, AAC is fine for it. PyAV decodes
  AAC, Opus and G.711 all the same, so the audio codec chosen on the phone does not constrain the detector, only
  the browser live view.

## D. Discord webhooks

Source: https://github.com/discord/discord-api-docs/blob/main/developers/resources/webhook.mdx ("Execute
Webhook"; file last changed 2026-12-23) and
https://github.com/discord/discord-api-docs/blob/main/developers/topics/rate-limits.mdx . The rendered pages
live under https://discord.com/developers/docs/ .

- Request: `POST /webhooks/{webhook.id}/{webhook.token}`, JSON body. Must provide at least one of `content`,
  `embeds`, `components`, `file`, `poll`. Minimal body: `{"content": "Barking, 40 s, 14:02"}`.
- **`content`: up to 2000 characters.** `username` and `avatar_url` can override the webhook's display.
- Response: `204 No Content` by default; `200` with the message object if `?wait=true`.
- `flags` can only set `SUPPRESS_EMBEDS`, `SUPPRESS_NOTIFICATIONS` and `IS_COMPONENTS_V2`. `SUPPRESS_NOTIFICATIONS`
  sends the message without a push notification, the opposite of what you want for alerts; leave it unset.
- `allowed_mentions` should be set to prevent unwanted mentions; the docs warn Discord may strip some characters
  from content.
- **Rate limits:** per route, and "top-level resources are … webhooks (`webhook_id` or `webhook_id +
  webhook_token`)". The docs say limits "should not be hard coded"; read `X-RateLimit-Limit`, `-Remaining`,
  `-Reset-After`, `-Bucket`. On exceeding: HTTP **429** with JSON `{message, retry_after (seconds, float),
  global}` and a `Retry-After` header. The numeric limit for webhooks is **not documented** in these pages.
  The global limit (50 requests/s) is for bots; "if no authorization header is provided, … applied to the IP
  address". Repeated 4xx/429 invalid requests count toward 10,000 per 10 minutes before an IP is
  temporarily blocked, and a **404** from a webhook means it was deleted, so stop calling it.
- **Links in `content`:** the developer docs do not say whether a URL in content is clickable or previewed.
  They say only that "Discord automatically generates embeds for direct links to image, video, and audio
  files" and that duplicate embed URLs are shown once. A link to a Tailscale address (100.x or a `.ts.net` name)
  rendering as clickable text is therefore **unverified**; test with one message. `SUPPRESS_EMBEDS` can hide a
  preview if one appears.

## Changes this implies (not made)

`media/mediamtx.yml`
1. Step 3: add `playback: true`, an `action: playback` permission for `dog`, and under `paths.dog`: `record: true`,
   `recordDeleteAfter: 7d` (the default `recordPath` already satisfies the `%f` rule). Decide `recordSegmentDuration`
   (default 1h).
2. Add a comment that `rtspTransports: [tcp]` forces the detector to use TCP.

`docs/step-1-live-video.md`
3. Step 2.2 and "If it fails": AAC is not a failure for recording or the detector, only for sound in the
   browser live view (video still plays; MediaMTX logs `skipping track`). Say "MediaMTX also plays G722".
4. Step 2.5: the RTSP file name `h264_opus.sdp` is unverified; tell the reader to copy the exact URL from the
   app's screen. Also correct "MediaMTX does not convert audio" (true) and keep the Opus-or-G.711 advice.
5. Step 1: mention that MediaMTX retries a lost source every 5 s.

`docs/phone-test.md`
6. Section 1: add the Play Store "developer" check (listed as Thyoni Tech; author per its privacy page is Pavel
   Khlebovich) and the minimum Android shown by the Play Store for the Redmi 4A.
7. Section 3: add "list every RTSP URL the app offers; open each in VLC → Codec Information".
8. Section 5.3 ("MediaMTX retries the source by itself"): now confirmed, 5 s fixed interval; viewer behaviour
   in the gap is still to observe.
9. Add a check that the MediaMTX viewer plays AAC video without sound, if the phone only offers AAC.

`docs/design.md`
10. Python note: all wheels exist for 3.14 on Windows x64 as of 2026-12-25; replace the "check first" wording
    with the table in this file. Suggest `.python-version` in `detector/`.
11. Detector: use PyAV, TFLite YAMNet through `ai-edge-litert`, 16 kHz mono, windows of 15600 samples.
    Keep Ultralytics out of runtime dependencies (export to ONNX once).
12. Events: the barking classes are indices 69–74; crash set is 352, 430, 434, 435, 437, 454, 455, 460, 463, 464.

`docs/notes.md`
13. Decision "IP Webcam keeps streaming with the screen off" and risk "may offer no Opus audio": keep as open
    until measured; the Play page lists wav, opus and AAC for audio streaming.
14. Discord: note the 2000-character limit and 429/`retry_after` handling in the notifier module; link rendering
    to be tested.

## Unverified or not documented

- IP Webcam RTSP URL paths, which audio codec each carries, G.711 support, noise-suppression switch: not on
  the developer's pages.
- IP Webcam minimum Android version and screen-off behaviour: not documented in readable sources.
- Behaviour of WebRTC viewers while the source is down (`alwaysAvailable` off): not documented.
- How playback `/get` stitches several segments or a gap: not documented.
- Discord: numeric rate limit for webhooks; whether URLs in `content` render as links (esp. Tailscale
  addresses): not documented in the developer docs.
- First-party ONNX YAMNet: none found. TFLite input/output verified by loading the official file; the Kaggle
  page itself was unreadable (script-rendered).
- Ultralytics licence text and its ONNX export steps: not read in this pass.
- PyAV `AudioResampler` usage and OpenCV audio over RTSP: not confirmed from their docs.
- `tflite-runtime` being formally deprecated in favour of `ai-edge-litert`: inferred only.
