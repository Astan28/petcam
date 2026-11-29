"""Saves one frame with the forbidden zones and any dog drawn on it, to draw and check zones.
`uv run petcam-snapshot` (from the running stream) or `uv run petcam-snapshot video.mp4 --at 5`.

The picture gets a grid every 0.1, so zone points can be read off it: zones go in
config/zones.json as [x, y] pairs from 0 to 1 across and down. Each dog gets its box, its score and
a dot at its feet (the point that decides whether it is in a zone); the dot is red inside a zone.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import av
from PIL import ImageDraw, ImageFont

from petcam_detector.config import load_config, load_zones
from petcam_detector.dog_model import INPUT_SIZE, DogDetector
from petcam_detector.main import CONFIG_DEFAULTS, DEFAULT_CONFIG, DEFAULT_ZONES, DETECTOR_DIR, DOG_MODEL_PATH, ZONES_DEFAULTS


def grab(source: str, at: float) -> av.VideoFrame:
    options = {"rtsp_transport": "tcp", "allowed_media_types": "video"} if source.startswith("rtsp://") else {}
    with av.open(source, options=options, timeout=(5.0, 5.0)) as container:
        stream = container.streams.video[0]
        first = None
        for frame in container.decode(stream):
            first = first if first is not None else frame.time or 0.0
            if (frame.time or 0.0) - first >= at:
                return frame
    raise SystemExit(f"no frame at {at} s in {source}")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("source", nargs="?", help="video file or stream (default: the stream from config/detector.json)")
    p.add_argument("--at", type=float, default=1.0, help="seconds into the video")
    p.add_argument("--zones", default=os.environ.get("PETCAM_ZONES", DEFAULT_ZONES), help="zones file")
    p.add_argument("--out", default=str(DETECTOR_DIR / "samples" / "snapshot.png"))
    args = p.parse_args()

    config = load_config(DEFAULT_CONFIG, CONFIG_DEFAULTS)
    zones = load_zones(Path(args.zones), ZONES_DEFAULTS)
    frame = grab(args.source or config.stream_url, args.at)
    dogs = DogDetector(DOG_MODEL_PATH, min_score=0.2)(frame.to_ndarray(width=INPUT_SIZE, height=INPUT_SIZE, format="rgb24"))

    image = frame.to_image().convert("RGB")
    w, h = image.size
    draw = ImageDraw.Draw(image, "RGBA")
    line = max(2, w // 400)
    font = ImageFont.load_default(size=max(14, w // 45))
    for i in range(1, 10):
        draw.line([(w * i / 10, 0), (w * i / 10, h)], fill=(255, 255, 255, 90), width=1)
        draw.line([(0, h * i / 10), (w, h * i / 10)], fill=(255, 255, 255, 90), width=1)
        draw.text((w * i / 10 + 3, 3), f"{i / 10:.1f}", fill="white", font=font)
        draw.text((3, h * i / 10 + 3), f"{i / 10:.1f}", fill="white", font=font)
    for zone in zones:
        points = [(x * w, y * h) for x, y in zone.points]
        draw.polygon(points, fill=(255, 60, 60, 60), outline=(255, 60, 60), width=line)
        draw.text(points[0], f" {zone.name}", fill=(255, 220, 220), font=font)
    for dog in dogs:
        left, top, right, bottom = dog.box
        draw.rectangle([left * w, top * h, right * w, bottom * h], outline=(60, 220, 90), width=line)
        fx, fy = dog.feet
        inside = [zone.name for zone in zones if zone.contains(dog.feet)]
        r = line * 3
        draw.ellipse([fx * w - r, fy * h - r, fx * w + r, fy * h + r], fill=(255, 40, 40) if inside else (60, 220, 90))
        label = f"dog {dog.score:.2f}" + (f" in {', '.join(inside)}" if inside else "")
        if dog.score < config.zone_settings.min_score:
            label += f" (below {config.zone_settings.min_score}: ignored)"
        draw.text((left * w + 4, top * h + 4), label, fill=(60, 220, 90), font=font)

    image.save(args.out)
    print(f"saved {args.out} ({w}x{h}); zones: {', '.join(z.name for z in zones) or 'none'}")
    for dog in dogs:
        fx, fy = dog.feet
        print(f"  dog {dog.score:.2f}, feet at ({fx:.2f}, {fy:.2f})")
    if not dogs:
        print("  no dog found")


if __name__ == "__main__":
    main()
