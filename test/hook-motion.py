#!/usr/bin/env python3
"""CPU-only regression check for side-fairing hook motion in rendered movies.

Extracts exact frames indexed by render/procedure/chapters.json with FFmpeg,
tracks the largest red hook and blue receiver components in both the fixed
hook inset and the main view, then checks mirrored release/installation motion.
The pixel measurements are image-space QA, not physical dimensions.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw


PHASES = {
    "off": {
        "file": "off.mp4",
        "samples": [(13, "R", (0.18, 0.37, 0.56)), (17, "L", (0.18, 0.37, 0.56))],
    },
    "on": {
        "file": "on.mp4",
        "samples": [
            (2, "R", (0.30, 0.63, 0.96)),
            (8, "L", (0.30, 0.63, 0.96)),
            (3, "R", (0.02, 0.20, 0.39)),
            (9, "L", (0.02, 0.20, 0.39)),
        ],
    },
}

INSET = (35, 405, 416, 610)
MAIN = (420, 420, 1920, 650)
MAIN_DISPLAY = (420, 390, 1920, 680)
RED_MIN_AREA = {"inset": 120, "main": 1500}
BLUE_MIN_AREA = {"inset": 120, "main": 1500}


@dataclass
class Track:
    x: float
    y: float
    area: int
    box: tuple[int, int, int, int]


def run(args: list[str], *, cwd: Path | None = None) -> str:
    result = subprocess.run(args, cwd=cwd, check=True, capture_output=True, text=True)
    return result.stdout


def probe(path: Path) -> dict:
    out = run([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate,nb_frames,duration",
        "-of", "json", str(path),
    ])
    return json.loads(out)["streams"][0]


def parse_fps(value: str) -> float:
    a, b = value.split("/", 1)
    return float(a) / float(b)


def frame_number(chapter: dict, ratio: float) -> int:
    return chapter["startFrame"] + round((chapter["endFrame"] - chapter["startFrame"] - 1) * ratio)


def extract_frames(video: Path, phase: str, numbers: list[int], out_dir: Path) -> dict[int, Path]:
    unique = sorted(set(numbers))
    expression = "+".join(f"eq(n\\,{n})" for n in unique)
    pattern = out_dir / f"{phase}-%03d.png"
    run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(video),
        "-vf", f"select='{expression}'", "-fps_mode", "vfr", "-start_number", "1",
        str(pattern),
    ])
    files = sorted(out_dir.glob(f"{phase}-*.png"))
    if len(files) != len(unique):
        raise RuntimeError(f"{phase}: expected {len(unique)} extracted frames, got {len(files)}")
    return dict(zip(unique, files))


def largest_component(hsv: np.ndarray, rect: tuple[int, int, int, int], color: str, minimum: int) -> Track:
    x0, y0, x1, y1 = rect
    patch = hsv[y0:y1, x0:x1]
    if color == "red":
        mask = cv2.inRange(patch, np.array([0, 95, 65], np.uint8), np.array([15, 255, 255], np.uint8))
        mask |= cv2.inRange(patch, np.array([165, 95, 65], np.uint8), np.array([179, 255, 255], np.uint8))
    else:
        mask = cv2.inRange(patch, np.array([88, 55, 60], np.uint8), np.array([138, 255, 255], np.uint8))

    # Remove compression speckle while retaining the colored silhouette edges.
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    count, labels, stats, centers = cv2.connectedComponentsWithStats(mask, 8)
    candidates = [i for i in range(1, count) if stats[i, cv2.CC_STAT_AREA] >= minimum]
    if not candidates:
        raise RuntimeError(f"no {color} component found in {rect}")
    idx = max(candidates, key=lambda i: stats[i, cv2.CC_STAT_AREA])
    x, y, w, h, area = map(int, stats[idx])
    cx, cy = centers[idx]
    return Track(float(cx + x0), float(cy + y0), area, (x + x0, y + y0, w, h))


def measure(path: Path) -> dict:
    bgr = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if bgr is None or bgr.shape[1] != 1920 or bgr.shape[0] != 1080:
        raise RuntimeError(f"bad extracted frame: {path}")
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    values = {}
    for name, rect in (("inset", INSET), ("main", MAIN)):
        red = largest_component(hsv, rect, "red", RED_MIN_AREA[name])
        blue = largest_component(hsv, rect, "blue", BLUE_MIN_AREA[name])
        values[name] = {
            "red": {"x": red.x, "y": red.y, "area": red.area, "box": red.box},
            "blue": {"x": blue.x, "y": blue.y, "area": blue.area, "box": blue.box},
            "delta_blue_minus_red": blue.x - red.x,
        }
    return values


def make_sheet(frames: list[tuple[str, Path]], phase: str, chapter_no: int, side: str, folder: Path) -> Path:
    tiles = []
    for label, path in frames:
        im = Image.open(path).convert("RGB")
        inset = im.crop(INSET)
        main = im.crop(MAIN_DISPLAY)
        tiles.append((label, main, inset))
    label_h, main_h, inset_h, gap = 28, 205, 120, 12
    width = 1500
    height = label_h + main_h + inset_h + gap
    sheet = Image.new("RGB", (width, height), "#202329")
    draw = ImageDraw.Draw(sheet)
    for i, (label, main, inset) in enumerate(tiles):
        x = i * (width // len(tiles))
        w = width // len(tiles)
        draw.text((x + 5, 4), label, fill="white")
        main.thumbnail((w - 4, main_h))
        sheet.paste(main, (x + (w - main.width) // 2, label_h))
        inset = inset.resize((w - 4, inset_h))
        sheet.paste(inset, (x + (w - inset.width) // 2, label_h + main_h + gap))
    path = folder / f"{phase}-{chapter_no:02d}-{side}-motion.jpg"
    sheet.save(path, quality=92)
    return path


def check_sequence(name: str, points: list[dict], *, expected_sign: int, min_main: float, min_inset: float,
                   use_midpoint: bool = False) -> dict:
    """Check closure/separation for matching main and inset views.

    expected_sign is the sign of the change in blue-minus-red delta: +1 means
    they separate to the right, -1 means they converge (or mirror-separate).
    For installation hook-alignment, compare the last two samples so a brief
    clearance move away from the receiver remains valid and visible.
    """
    i0, i1 = (1, 2) if use_midpoint else (0, 2)
    results = {"name": name, "interval": [i0, i1], "views": {}}
    for view, minimum in (("main", min_main), ("inset", min_inset)):
        first = points[i0][view]["delta_blue_minus_red"]
        last = points[i1][view]["delta_blue_minus_red"]
        change = last - first
        ok = expected_sign * change >= minimum
        results["views"][view] = {"delta_start": first, "delta_end": last, "change": change,
                                  "expected_sign": expected_sign, "minimum": minimum, "pass": ok}
    results["synchronized"] = (
        results["views"]["main"]["change"] * results["views"]["inset"]["change"] > 0
    )
    results["pass"] = all(v["pass"] for v in results["views"].values()) and results["synchronized"]
    return results


def check_component_motion(points: list[dict], *, color: str, i0: int, i1: int,
                           expected_sign: int | None, min_main: float = 0,
                           min_inset: float = 0, max_main: float | None = None,
                           max_inset: float | None = None) -> dict:
    """Guard against a changing gap caused by only the wrong colored part."""
    views = {}
    for view, minimum, maximum in (("main", min_main, max_main),
                                    ("inset", min_inset, max_inset)):
        start = points[i0][view][color]["x"]
        end = points[i1][view][color]["x"]
        change = end - start
        if expected_sign is None:
            ok = maximum is not None and abs(change) <= maximum
        else:
            ok = expected_sign * change >= minimum
        views[view] = {"change": change, "expected_sign": expected_sign,
                       "minimum": minimum, "maximum": maximum, "pass": ok}
    return {"color": color, "interval": [i0, i1], "views": views,
            "pass": all(view["pass"] for view in views.values())}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1], help="repository root")
    parser.add_argument("--out", type=Path, default=None,
                        help="new QA output folder (default: .local/qa/hook-motion/run-<unique-id>); existing folders are never overwritten")
    args = parser.parse_args()
    root = args.root.resolve()
    chapters_path = root / "render/procedure/chapters.json"
    chapters = json.loads(chapters_path.read_text(encoding="utf-8"))
    fps = float(chapters["fps"])
    run_name = f"run-{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 1_000_000_000:09d}"
    out = (args.out or (root / ".local/qa/hook-motion" / run_name)).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    out.mkdir(exist_ok=False)
    frame_dir = out / "frames"
    frame_dir.mkdir(parents=True, exist_ok=True)

    requested: dict[str, list[tuple[int, int, str, float]]] = {"off": [], "on": []}
    metadata = {}
    groups = []
    for phase, config in PHASES.items():
        video = root / "render/procedure" / config["file"]
        if not video.exists():
            raise FileNotFoundError(video)
        info = probe(video)
        if int(info["width"]) != 1920 or int(info["height"]) != 1080 or parse_fps(info["r_frame_rate"]) != fps:
            raise RuntimeError(f"{phase}: stream geometry/fps disagrees with chapters.json: {info}")
        phase_info = chapters["phases"][phase]
        if int(info["nb_frames"]) != int(phase_info["frames"]):
            raise RuntimeError(f"{phase}: ffprobe frames {info['nb_frames']} != declared {phase_info['frames']}")
        metadata[phase] = {"video": str(video.relative_to(root)), "ffprobe": info,
                           "declared_frames": phase_info["frames"]}
        for chapter_no, side, ratios in config["samples"]:
            chapter = phase_info["chapters"][chapter_no - 1]
            if chapter["id"] not in {
                ("fairing-hook-off-r" if phase == "off" and side == "R" else
                 "fairing-hook-off-l" if phase == "off" else
                 "fairing-hookin-r" if chapter_no == 2 else
                 "fairing-hookin-l" if chapter_no == 8 else
                 "fairing-stud-on-r" if chapter_no == 3 else "fairing-stud-on-l")
            }:
                raise RuntimeError(f"unexpected {phase} chapter {chapter_no}: {chapter['id']}")
            frames = []
            for t in ratios:
                number = frame_number(chapter, t)
                requested[phase].append((number, chapter_no, side, t))
                frames.append((number, chapter_no, side, t))
            groups.append((phase, chapter_no, side, frames))

    extracted: dict[str, dict[int, Path]] = {}
    for phase, values in requested.items():
        video = root / "render/procedure" / PHASES[phase]["file"]
        extracted[phase] = extract_frames(video, phase, [v[0] for v in values], frame_dir)

    measurements: dict[str, dict[int, dict]] = {"off": {}, "on": {}}
    report_groups = []
    for phase, chapter_no, side, entries in groups:
        point_list = []
        sheet_inputs = []
        for number, ch_no, _, ratio in entries:
            path = extracted[phase][number]
            result = measure(path)
            measurements[phase][number] = result
            point_list.append(result)
            sheet_inputs.append((f"{phase}{ch_no:02d} {side} t={ratio:.2f} n={number}", path))
        if phase == "off":
            sign = 1 if side == "R" else -1
            check = check_sequence(f"off{chapter_no:02d}-{side}", point_list, expected_sign=sign,
                                   min_main=50, min_inset=20)
        elif chapter_no in (2, 8):
            sign = -1 if side == "R" else 1
            check = check_sequence(f"on{chapter_no:02d}-{side}", point_list, expected_sign=sign,
                                   min_main=80, min_inset=35, use_midpoint=True)
            # The midpoint is the fully-cleared position; the last sample
            # should visibly converge toward the receiver from there.  The
            # initial sample may already be separated, so start-to-end closure
            # is not a reliable install criterion.
            for view, margin in (("main", 20), ("inset", 8)):
                dm = point_list[1][view]["delta_blue_minus_red"]
                d2 = point_list[2][view]["delta_blue_minus_red"]
                check["views"][view]["end_closer_than_midpoint"] = abs(d2) < abs(dm) - margin
                check["pass"] &= check["views"][view]["end_closer_than_midpoint"]
        else:
            sign = -1 if side == "R" else 1
            check = check_sequence(f"on{chapter_no:02d}-{side}", point_list, expected_sign=sign,
                                   min_main=40, min_inset=15)
            for view, margin in (("main", 30), ("inset", 8)):
                d0 = point_list[0][view]["delta_blue_minus_red"]
                d2 = point_list[2][view]["delta_blue_minus_red"]
                check["views"][view]["end_closer_than_start"] = abs(d2) < abs(d0) - margin
                check["pass"] &= check["views"][view]["end_closer_than_start"]

        # Verify which colored part actually moves, not only the gap. This
        # catches swapped/wrong-direction motion that could otherwise look like
        # a valid relative shift. On the stud step the blue receiver is fixed.
        if phase == "off":
            i0, i1 = 0, 2
            red_sign = -1 if side == "R" else 1
            blue_sign = -red_sign
            components = [
                check_component_motion(point_list, color="red", i0=i0, i1=i1,
                                       expected_sign=red_sign, min_main=60, min_inset=20),
                check_component_motion(point_list, color="blue", i0=i0, i1=i1,
                                       expected_sign=blue_sign, min_main=60, min_inset=20),
            ]
        elif chapter_no in (2, 8):
            red_sign = 1 if side == "R" else -1
            components = [
                check_component_motion(point_list, color="red", i0=1, i1=2,
                                       expected_sign=red_sign, min_main=80, min_inset=20),
                check_component_motion(point_list, color="blue", i0=1, i1=2,
                                       expected_sign=-red_sign, min_main=80, min_inset=20),
            ]
        else:
            red_sign = 1 if side == "R" else -1
            components = [
                check_component_motion(point_list, color="red", i0=0, i1=2,
                                       expected_sign=red_sign, min_main=40, min_inset=15),
                check_component_motion(point_list, color="blue", i0=0, i1=2,
                                       expected_sign=None, max_main=20, max_inset=20),
            ]
        check["components"] = components
        check["pass"] &= all(item["pass"] for item in components)
        sheet = make_sheet(sheet_inputs, phase, chapter_no, side, out)
        report_groups.append({"phase": phase, "chapter": chapter_no, "side": side,
                              "samples": [
                                  {"t": entry[3], "frame": entry[0], **data}
                                  for entry, data in zip(entries, point_list)
                              ], "check": check, "contact_sheet": str(sheet.relative_to(root))})

    all_pass = all(item["check"]["pass"] for item in report_groups)
    report = {"status": "PASS" if all_pass else "FAIL", "fps": fps,
              "source_frames": metadata, "windows": {"inset": INSET, "main_tracking": MAIN,
                                                       "main_contact": MAIN_DISPLAY},
              "thresholds_px": {"off_main": 50, "off_inset": 20,
                                "install_main": 80, "install_inset": 35,
                                "stud_main": 40, "stud_inset": 15},
              "groups": report_groups}
    report_path = out / "report.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"HOOK_MOTION_{report['status']} {report_path.relative_to(root)}")
    for item in report_groups:
        print(f"{'PASS' if item['check']['pass'] else 'FAIL'} {item['phase']}{item['chapter']:02d}-{item['side']}: "
              f"main Δ={item['check']['views']['main']['change']:+.1f}px, "
              f"inset Δ={item['check']['views']['inset']['change']:+.1f}px, "
              f"synchronized={item['check']['synchronized']}")
    return 0 if all_pass else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (FileExistsError, FileNotFoundError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"HOOK_MOTION_ERROR: {exc}", file=sys.stderr)
        raise SystemExit(2)
