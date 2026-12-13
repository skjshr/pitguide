#!/usr/bin/env python3
"""Measure fairing edges and fork landmarks in a registered right-side projection.

This is a local QA diagnostic, not a physical measurement. It samples the
median luminance of the centre three columns at 10 px intervals, detects the
reference threshold crossing first, then searches for the same transition in
the model within a small vertical window. Results are valid only for the same
registered 1280x720 projection; they do not estimate real-world dimensions.

Example:
  python test/edge-profile.py --compare-dir .local/qa/cycles
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_COMPARE_DIR = ROOT / ".local/qa/cycles"
DEFAULT_OUT_ROOT = ROOT / ".local/qa/edge-profile"
EXPECTED_SIZE = (1280, 720)

# Endpoints are approximate projected loci to disambiguate nearby edges. The
# actual reference coordinates are detected from its luminance crossings.
EDGES = {
    "white_cowl_lower": {"x": (730, 880), "y": (374, 436), "ref_tolerance": 20,
                         "color": (255, 80, 30)},
    "opening_lower": {"x": (840, 990), "y": (337, 301), "ref_tolerance": 20,
                       "color": (40, 210, 80)},
    "opening_upper": {"x": (830, 990), "y": (257, 290), "ref_tolerance": 20,
                       "color": (40, 125, 255)},
}


def read_gray(path: Path) -> np.ndarray:
    if not path.is_file():
        raise FileNotFoundError(f"Required image does not exist: {path}")
    image = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"Could not decode image: {path}")
    h, w = image.shape[:2]
    if (w, h) != EXPECTED_SIZE:
        raise ValueError(f"{path} must be {EXPECTED_SIZE[0]}x{EXPECTED_SIZE[1]}, got {w}x{h}; registered pixels are compared without resizing")
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)


def profile(gray: np.ndarray, x: int) -> np.ndarray:
    """Return row-wise median luminance from columns x-1, x, x+1."""
    return np.median(gray[:, x - 1:x + 2].astype(np.float32), axis=1)


def crossings(values: np.ndarray, y0: int, y1: int, threshold: float) -> list[dict]:
    """Find threshold transitions between adjacent rows, with subpixel y."""
    lo, hi = sorted((max(0, y0), min(len(values) - 2, y1)))
    found = []
    for y in range(lo, hi + 1):
        a, b = float(values[y]), float(values[y + 1])
        if (a < threshold <= b) or (a >= threshold > b):
            denom = b - a
            frac = (threshold - a) / denom if denom else 0.0
            found.append({"y": y + frac, "direction": "dark_to_light" if b > a else "light_to_dark",
                          "contrast": abs(b - a), "sample_y": y})
    return found


def expected_y(edge: dict, x: int) -> float:
    xa, xb = edge["x"]
    ya, yb = edge["y"]
    return ya + (yb - ya) * (x - xa) / (xb - xa)


def reference_points(gray: np.ndarray, threshold: float, step: int) -> dict[str, list[dict]]:
    points: dict[str, list[dict]] = {}
    for name, edge in EDGES.items():
        rows = []
        for x in range(edge["x"][0], edge["x"][1] + 1, step):
            vals = profile(gray, x)
            target = expected_y(edge, x)
            candidates = crossings(vals, int(target - edge["ref_tolerance"]),
                                   int(target + edge["ref_tolerance"]), threshold)
            if candidates:
                hit = min(candidates, key=lambda c: (abs(c["y"] - target), -c["contrast"]))
                rows.append({"x": x, "y": float(hit["y"]), "expected_y": float(target),
                             "direction": hit["direction"], "contrast": hit["contrast"],
                             "status": "detected"})
            else:
                rows.append({"x": x, "y": None, "expected_y": float(target),
                             "direction": None, "contrast": None, "status": "not_detected"})
        points[name] = rows
    return points


def model_points(gray: np.ndarray, ref: dict[str, list[dict]], threshold: float,
                 radius: int) -> dict[str, list[dict]]:
    points: dict[str, list[dict]] = {}
    for name, rows in ref.items():
        found_rows = []
        for row in rows:
            if row["y"] is None:
                found_rows.append({"x": row["x"], "y": None, "status": "reference_not_detected"})
                continue
            x, ref_y = int(row["x"]), float(row["y"])
            vals = profile(gray, x)
            candidates = crossings(vals, int(np.floor(ref_y - radius)),
                                   int(np.ceil(ref_y + radius)), threshold)
            # Requiring the same light/dark transition prevents a nearby
            # opposite edge of the slot from being mistaken for the target.
            candidates = [c for c in candidates if c["direction"] == row["direction"]]
            if candidates:
                hit = min(candidates, key=lambda c: (abs(c["y"] - ref_y), -c["contrast"]))
                found_rows.append({"x": x, "y": float(hit["y"]), "status": "detected",
                                   "direction": hit["direction"], "contrast": hit["contrast"]})
            else:
                found_rows.append({"x": x, "y": None, "status": "not_detected"})
        points[name] = found_rows
    return points


def metrics(ref_rows: list[dict], model_rows: list[dict]) -> dict:
    diffs = [abs(float(m["y"]) - float(r["y"])) for r, m in zip(ref_rows, model_rows)
             if r["y"] is not None and m["y"] is not None]
    return {
        "sample_count": len(ref_rows),
        "matched_count": len(diffs),
        "reference_not_detected_count": sum(r["y"] is None for r in ref_rows),
        "model_not_detected_count": sum(r["y"] is not None and m["y"] is None
                                         for r, m in zip(ref_rows, model_rows)),
        "absolute_difference_median_px": float(np.median(diffs)) if diffs else None,
        "absolute_difference_mean_px": float(np.mean(diffs)) if diffs else None,
        "absolute_difference_max_px": float(np.max(diffs)) if diffs else None,
    }


def save_overlay(ref_rgb: np.ndarray, model_rgb: np.ndarray, ref: dict, model: dict,
                 output: Path, threshold: int, radius: int) -> None:
    # Side-by-side and a blended registered projection make it easy to see
    # which exact threshold crossings generated the numeric report.
    ref_img = Image.fromarray(ref_rgb).convert("RGB")
    model_img = Image.fromarray(model_rgb).convert("RGB")
    blend = Image.blend(ref_img, model_img, 0.5)
    draw = ImageDraw.Draw(blend)
    for name, edge in EDGES.items():
        color = edge["color"]
        rrows, mrows = ref[name], model[name]
        for rr, mm in zip(rrows, mrows):
            x = rr["x"]
            if rr["y"] is not None:
                y = float(rr["y"])
                draw.ellipse((x - 2, y - 2, x + 2, y + 2), fill=color)
            if mm["y"] is not None:
                y = float(mm["y"])
                draw.rectangle((x - 1, y - 1, x + 1, y + 1), fill=(255, 255, 255), outline=color)
        # Connect samples independently for each image using dashed point marks.
        for rows, marker in ((rrows, "reference circles"), (mrows, "model squares")):
            del marker
    blend.save(output / "edge-profile-overlay.png")

    sheet = Image.new("RGB", (ref_img.width * 2, ref_img.height + 26), "white")
    sheet.paste(ref_img, (0, 26)); sheet.paste(model_img, (ref_img.width, 26))
    label = ImageDraw.Draw(sheet)
    label.text((8, 7), f"Reference | {threshold} threshold, x step 10 px", fill="black")
    label.text((ref_img.width + 8, 7), f"Model | same edge within +/-{radius} px", fill="black")
    sheet.save(output / "edge-profile-pair.png")


def fork_landmarks(rgb: np.ndarray) -> dict:
    """2014 675R right profile only. No extrapolation across missing samples."""
    h, s, v = cv2.split(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV))
    gold = (h > 6) & (h <= 39) & (s > 50) & (v > 110)
    seal = {}
    # Find the end of a gold run followed by a dark seal. Glints and gaps
    # mean some columns cannot be measured even when the fork is present.
    for x in range(1047, 1074, 2):
        stripe = gold[:, x-1:x+2].sum(axis=1) >= 2
        seal[x] = next((y for y in range(421, 446)
                        if stripe[y-5:y].sum() >= 4 and not stripe[y:y+2].any()
                        and v[y:y+3, x].min() < 150), None)
    blue = (h >= 88) & (h < 129) & (s > 64) & (v > 78)
    y, x = np.where(blue[483:519, 1063:1105])
    # A pigment centroid, not the physical centre of the decal.
    center = [round(float(x.mean()) + 1063, 2), round(float(y.mean()) + 483, 2)] if len(x) else None
    return {"seal_y_by_x": seal, "blue_centroid_px": center, "blue_pixels": int(x.size)}


def compare_fork(images: dict[str, np.ndarray]) -> dict:
    marks = {k: fork_landmarks(rgb) for k, rgb in images.items()}
    ref = marks["reference"]["seal_y_by_x"]
    common = [x for x in ref if all(m["seal_y_by_x"][x] is not None for m in marks.values())]
    for mark in marks.values():
        errors = [abs(mark["seal_y_by_x"][x] - ref[x]) for x in common]
        mark["median_absolute_dy_px"] = float(np.median(errors)) if errors else None
        mark["max_absolute_dy_px"] = max(errors, default=None)
    return {"common_columns": common, "images": marks}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare-dir", type=Path, default=DEFAULT_COMPARE_DIR,
                        help="directory containing profile-reference-registered.png and profile-model-registered.png")
    parser.add_argument("--out", type=Path, default=None,
                        help="output directory (default .local/qa/edge-profile/<compare-dir-name>)")
    parser.add_argument("--before", type=Path, help="older registered 1280x720 render for matched fork columns")
    parser.add_argument("--threshold", type=int, default=165, help="median luminance crossing threshold")
    parser.add_argument("--step", type=int, default=10, help="horizontal sample interval in pixels")
    parser.add_argument("--search-radius", type=int, default=12,
                        help="model edge search radius around detected reference crossing")
    args = parser.parse_args()
    compare_dir = args.compare_dir.resolve()
    reference_path = compare_dir / "profile-reference-registered.png"
    model_path = compare_dir / "profile-model-registered.png"
    out = (args.out.resolve() if args.out else DEFAULT_OUT_ROOT / compare_dir.name)
    if args.step < 1 or args.search_radius < 0:
        parser.error("--step must be positive and --search-radius cannot be negative")
    ref_gray, model_gray = read_gray(reference_path), read_gray(model_path)
    ref_points = reference_points(ref_gray, args.threshold, args.step)
    model_detected = model_points(model_gray, ref_points, args.threshold, args.search_radius)
    out.mkdir(parents=True, exist_ok=True)
    ref_rgb = cv2.cvtColor(cv2.imread(str(reference_path)), cv2.COLOR_BGR2RGB)
    model_rgb = cv2.cvtColor(cv2.imread(str(model_path)), cv2.COLOR_BGR2RGB)
    save_overlay(ref_rgb, model_rgb, ref_points, model_detected, out, args.threshold, args.search_radius)
    images = {"reference": ref_rgb, "model": model_rgb}
    if args.before:
        old = cv2.imread(str(args.before))
        if old is None or old.shape != ref_rgb.shape:
            parser.error("--before requires a registered 1280x720 profile image")
        images["before"] = cv2.cvtColor(old, cv2.COLOR_BGR2RGB)
    edge_metrics = {name: metrics(ref_points[name], model_detected[name]) for name in EDGES}
    report = {
        "method": "registered projection-pixel edge tracing; CPU only; no image resizing",
        "interpretation_limit": "Differences are projected pixels only, not physical dimensions. Results depend on source lighting, material reflectance, antialiasing, and the assumed edge windows.",
        "inputs": {"compare_dir": str(compare_dir), "reference": str(reference_path), "model": str(model_path),
                   "image_size_px": list(EXPECTED_SIZE)},
        "settings": {"threshold_median_luminance": args.threshold, "sample_step_px": args.step,
                     "median_columns": "x-1..x+1", "model_search_radius_px": args.search_radius,
                     "reference_locus_tolerance_px": {k: v["ref_tolerance"] for k, v in EDGES.items()}},
        "fork": compare_fork(images),
        "before": str(args.before) if args.before else None,
        "edges": {name: {"approximate_locus_xy_endpoints": [[edge["x"][0], edge["y"][0]],
                                                           [edge["x"][1], edge["y"][1]]],
                         "reference": ref_points[name], "model": model_detected[name],
                         "metrics": edge_metrics[name]} for name, edge in EDGES.items()},
        "outputs": {"overlay": str(out / "edge-profile-overlay.png"),
                    "pair": str(out / "edge-profile-pair.png")},
    }
    report_path = out / "edge-profile.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"report": str(report_path), "outputs": report["outputs"], "metrics": edge_metrics}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
