#!/usr/bin/env python3
"""CPU-only check that on/final shows repeated amber indicator flashes.

This checks rendered pixels, not a motorcycle's electrical function or any
roadworthiness / regulatory flash-rate requirement.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2


WINDOW_SECONDS = 4.25
MIN_COLOR_RANGE = 500
MIN_SEGMENT_SECONDS = 0.15


def runs(states: list[bool]) -> list[tuple[bool, int, int]]:
    """Return (state, inclusive start, exclusive end) for each state run."""
    result: list[tuple[bool, int, int]] = []
    if not states:
        return result
    start = 0
    for index in range(1, len(states)):
        if states[index] != states[start]:
            result.append((states[start], start, index))
            start = index
    result.append((states[start], start, len(states)))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path, help="on.mp4 to inspect")
    parser.add_argument(
        "--chapters", type=Path, default=Path("render/procedure/chapters.json"),
        help="chapter map (default: render/procedure/chapters.json)",
    )
    parser.add_argument(
        "--emit-frames", type=Path,
        help="optional directory for representative frames; no images are written by default",
    )
    args = parser.parse_args()

    if not args.video.is_file() or not args.chapters.is_file():
        parser.error("video or chapter map does not exist")

    chapters = json.loads(args.chapters.read_text(encoding="utf-8"))
    final = next(
        chapter for chapter in chapters["phases"]["on"]["chapters"]
        if chapter["id"] == "final"
    )
    capture = cv2.VideoCapture(str(args.video))
    if not capture.isOpened():
        print(f"FAIL: cannot open {args.video}", file=sys.stderr)
        return 1
    fps = capture.get(cv2.CAP_PROP_FPS)
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if fps <= 0 or width != 1920 or height != 1080:
        capture.release()
        print(f"FAIL: expected 1920x1080 video with valid FPS; got {width}x{height} {fps:g}fps")
        return 1

    # Front view: screen-left is vehicle-right, screen-right is vehicle-left.
    rois = {
        "screen-left (vehicle-right)": (625, 465, 755, 565),
        "screen-right (vehicle-left)": (1165, 465, 1295, 565),
    }
    frame_limit = min(final["frameCount"], int(WINDOW_SECONDS * fps))
    capture.set(cv2.CAP_PROP_POS_FRAMES, final["startFrame"])
    counts: dict[str, list[int]] = {side: [] for side in rois}
    for offset in range(frame_limit):
        ok, frame = capture.read()
        if not ok:
            break
        hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
        for side, (x0, y0, x1, y1) in rois.items():
            roi = hsv[y0:y1, x0:x1]
            # Orange hue with clear saturation and luminance; gray/brown lens reflections
            # remain below the dynamic threshold derived from each ROI's sample range.
            orange = (
                (roi[:, :, 0] >= 3) & (roi[:, :, 0] <= 28)
                & (roi[:, :, 1] >= 90) & (roi[:, :, 2] >= 135)
            )
            counts[side].append(int(orange.sum()))
            if args.emit_frames:
                if offset % max(1, round(fps * 0.25)) == 0:
                    out_dir = args.emit_frames / side.replace(" ", "_").replace("(", "").replace(")", "")
                    out_dir.mkdir(parents=True, exist_ok=True)
                    x0, y0, x1, y1 = rois[side]
                    cv2.imwrite(str(out_dir / f"t{offset / fps:04.2f}.jpg"), frame[y0:y1, x0:x1])
    capture.release()

    if len(next(iter(counts.values()))) < frame_limit:
        print("FAIL: video ended before the full inspection window", file=sys.stderr)
        return 1

    ok_all = True
    print(f"Inspecting {args.video}, final chapter 0-{WINDOW_SECONDS:g}s at {fps:g}fps")
    for side, values in counts.items():
        low, high = min(values), max(values)
        dynamic_range = high - low
        threshold = low + dynamic_range * 0.45
        states = [value > threshold for value in values]
        # Five-frame majority smoothing avoids isolated compression/noise changes.
        smooth: list[bool] = []
        for index in range(len(states)):
            neighborhood = states[max(0, index - 2):min(len(states), index + 3)]
            smooth.append(sum(neighborhood) > len(neighborhood) / 2)
        minimum_frames = max(3, round(fps * MIN_SEGMENT_SECONDS))
        segments = (
            [run for run in runs(smooth) if run[2] - run[1] >= minimum_frames]
            if dynamic_range >= MIN_COLOR_RANGE else []
        )
        on_segments = [run for run in segments if run[0]]
        off_segments = [run for run in segments if not run[0]]
        # Two distinct amber pulses, with a sustained dark interval between them.
        passed = (
            dynamic_range >= MIN_COLOR_RANGE
            and len(on_segments) >= 2
            and any(
                off[1] >= first[2] and off[2] <= second[1]
                for first, second in zip(on_segments, on_segments[1:])
                for off in off_segments
            )
        )
        ok_all &= passed
        on_times = [round(start / fps, 2) for _, start, _ in on_segments]
        off_times = [round(start / fps, 2) for _, start, _ in off_segments]
        print(
            f"{side}: orange-pixel range={low}..{high}; "
            f"ON starts={on_times}; OFF starts={off_times}; "
            f"{'PASS' if passed else 'FAIL'}"
        )

    if not ok_all:
        return 1
    print("PASS: both indicators show at least two amber pulses separated by darkness.")
    print("This is a rendered-video check only; it does not verify the real motorcycle.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
