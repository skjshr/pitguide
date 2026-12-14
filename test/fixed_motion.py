"""Check fixed-camera procedure captures for missing or fully static motion evidence.

Usage: python test/fixed_motion.py .local/qa/views

All three t=000/050/100 images are required for every chapter. At least one of
the two adjacent intervals must change inside the stage image. Pixel change is
only one visual-motion signal; a passing result does not prove the named part
moved, and a failing result can indicate an intentionally static check step.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, UnidentifiedImageError


def resolve_frame(folder: Path, value: str) -> Path:
    p = Path(value)
    if p.is_absolute():
        return p
    candidates = (folder / p, Path.cwd() / p)
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return candidates[0]


def load_stage(path: Path, expected: tuple[int, int], stage_y: tuple[int, int]) -> np.ndarray:
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("missing or empty image file")
    try:
        with Image.open(path) as im:
            im.load()
            rgb = im.convert("RGB")
    except (OSError, UnidentifiedImageError) as exc:
        raise ValueError(f"unreadable image: {exc}") from exc
    if rgb.size != expected:
        raise ValueError(f"image size {rgb.size} does not match expected {expected}")
    y0, y1 = stage_y
    if y1 <= y0:
        raise ValueError(f"invalid stage crop {stage_y}")
    return np.asarray(rgb.crop((0, y0, expected[0], y1)), dtype=np.uint8)


def red_callouts(rgb: np.ndarray) -> np.ndarray:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return (r > 145) & (g < 125) & (b < 125) & ((r.astype(np.int16) - g.astype(np.int16)) > 55)


def changed_pixels(a: np.ndarray, b: np.ndarray) -> int:
    if a.shape != b.shape:
        raise ValueError(f"cropped image shapes differ: {a.shape} vs {b.shape}")
    active = np.max(np.abs(a.astype(np.int16) - b.astype(np.int16)), axis=2) > 0
    active &= ~(red_callouts(a) | red_callouts(b))
    return int(active.sum())


def run(folder: Path, guide: str = "side") -> tuple[list[str], list[dict]]:
    folder = folder.resolve()
    index_path = folder / "index.json"
    if not index_path.is_file():
        raise ValueError(f"index.json not found in {folder}")
    index = json.loads(index_path.read_text(encoding="utf-8"))
    viewport = index.get("viewport", {})
    width, height = viewport.get("width"), viewport.get("height")
    if not isinstance(width, int) or not isinstance(height, int) or width < 2 or height < 2:
        raise ValueError("index viewport must include integer width and height")
    # The full-page frames place #stage between a 10.65% header and an
    # 83.33% page height. Cropping these bands excludes page chrome; red
    # callout graphics are masked separately in the pixel comparison.
    stage_y = (round(height * 0.1065), round(height * 0.8333))
    failures: list[str] = []
    rows: list[dict] = []
    phases = index.get("phases")
    if not isinstance(phases, dict) or not phases:
        raise ValueError("index phases must contain procedure chapters")
    missing_phases = {"off", "on"} - set(phases)
    if missing_phases:
        failures.append(f"index: missing procedure phases {', '.join(sorted(missing_phases))}")

    manifest = Path(__file__).resolve().parents[1] / "vehicles/daytona-675r-2014/procedures.json"
    guides = json.loads(manifest.read_text(encoding="utf-8"))["courses"]
    expected = next((c for c in guides if c["key"] == guide), None)
    if expected is None:
        raise ValueError(f"unknown service guide {guide}")
    for phase, phase_data in phases.items():
        chapters = phase_data.get("chapters", []) if isinstance(phase_data, dict) else []
        if [c.get("id") for c in chapters] != expected.get(phase):
            failures.append(f"{phase}: chapter IDs/order differ from the service guide")
        if not chapters:
            failures.append(f"{phase}: no procedure chapters found")
        for chapter in chapters:
            step_id = str(chapter.get("id", "<missing-id>"))
            label = f"{phase} {chapter.get('index', '?') + 1 if isinstance(chapter.get('index'), int) else '?'} {step_id}"
            if chapter.get("times") != [0, .5, 1]:
                failures.append(f"{label}: expected t = 0, 0.5, 1")
            files = chapter.get("frames")
            if not isinstance(files, list) or len(files) != 3:
                failures.append(f"{label}: expected exactly t=000/050/100 frame paths")
                continue
            images: list[np.ndarray] = []
            bad = False
            for position, value in enumerate(files):
                if not isinstance(value, str) or not value:
                    failures.append(f"{label}: missing frame path at sample {position}")
                    bad = True
                    break
                path = resolve_frame(folder, value)
                try:
                    images.append(load_stage(path, (width, height), stage_y))
                except ValueError as exc:
                    failures.append(f"{label}: {path}: {exc}")
                    bad = True
                    break
            if bad:
                continue
            first = changed_pixels(images[0], images[1])
            second = changed_pixels(images[1], images[2])
            rows.append({"phase": phase, "index": chapter.get("index"), "id": step_id,
                         "changedPixels000_050": first, "changedPixels050_100": second})
            if first == 0 and second == 0:
                failures.append(f"{label}: both adjacent stage-image intervals are pixel-identical")

    return failures, rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="capture folder containing index.json")
    parser.add_argument("--guide", default="side", help="catalog guide key, e.g. tail")
    args = parser.parse_args()
    try:
        failures, rows = run(args.folder, args.guide)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    print(f"Checked {len(rows)} procedure chapters in {args.folder}")
    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print("PASS: each chapter has t=000/050/100 images and at least one changed adjacent interval")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
