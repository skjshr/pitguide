#!/usr/bin/env python3
"""Trace the white-cowl/dark-opening boundary in a fixed front-image ROI.

This is a local image-space comparison for shape estimation, not an acceptance
test. It uses the same photograph for the reference and geometry fit; camera
perspective, paint, exposure, reflections, and real vehicle variation remain.
"""
from __future__ import annotations

import argparse
import csv
import json
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw


SIZE = (1800, 1353)
X_RANGES = {"image-left": (540, 713), "image-right": (1080, 1260)}
Y_RANGE = (780, 1030)
Y_STEP = 2
SKIN_L_MIN = 70
DARK_L_MAX = 25
SKIN_CHROMA_MAX = 45
DARK_CHROMA_MAX = 42
MIN_SKIN_RUN = 8
MIN_DARK_RUN = 10
MAX_GAP = 8
MIN_CONTRAST = 24


def read_image(path: Path) -> tuple[np.ndarray, tuple[np.ndarray, np.ndarray, np.ndarray]]:
    bgr = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(path)
    if (bgr.shape[1], bgr.shape[0]) != SIZE:
        raise ValueError(f"{path}: expected 1800x1353, got {bgr.shape[1]}x{bgr.shape[0]}")
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    L, a, b = cv2.split(lab)
    chroma = np.maximum(np.abs(a.astype(np.int16) - 128), np.abs(b.astype(np.int16) - 128))
    skin = (L >= SKIN_L_MIN) & (chroma <= SKIN_CHROMA_MAX)
    dark = (L <= DARK_L_MAX) & (chroma <= DARK_CHROMA_MAX)
    # Keep masks boolean. Stacking them with uint8 luminance promotes them to
    # integers; using those integer values as an index array selects 0/1
    # positions instead of masking the row.
    return bgr, (L, skin, dark)


def row_candidates(row: tuple[np.ndarray, np.ndarray, np.ndarray], side: str) -> list[dict]:
    L, skin, dark = row
    lo, hi = X_RANGES[side]
    labels = np.zeros(hi - lo, np.int8)
    labels[skin[lo:hi]] = 1
    labels[dark[lo:hi]] = -1
    runs = []
    i = 0
    while i < len(labels):
        if labels[i] == 0:
            i += 1
            continue
        state = int(labels[i])
        start = i
        end = i + 1
        while end < len(labels):
            if labels[end] == state:
                end += 1
                continue
            if labels[end] == 0:
                gap_end = end
                while gap_end < len(labels) and labels[gap_end] == 0:
                    gap_end += 1
                if gap_end < len(labels) and labels[gap_end] == state and gap_end - end <= 3:
                    end = gap_end + 1
                    continue
            break
        runs.append({"state": state, "start": lo + start, "end": lo + end - 1})
        i = end

    # The photograph often has a narrow intermediate grey lip between paint
    # and the cavity. Pair long runs across a bounded gap, then compare short
    # interval means and edge slope instead of demanding adjacent thresholded
    # pixels. Side orientation is fixed so exterior background is not selected.
    results = []
    for first, second in zip(runs, runs[1:]):
        expected = (1, -1) if side == "image-left" else (-1, 1)
        if (first["state"], second["state"]) != expected:
            continue
        gap = second["start"] - first["end"] - 1
        if gap < 0 or gap > MAX_GAP:
            continue
        skin_run, dark_run = (first, second) if first["state"] == 1 else (second, first)
        skin_len = skin_run["end"] - skin_run["start"] + 1
        dark_len = dark_run["end"] - dark_run["start"] + 1
        if skin_len < MIN_SKIN_RUN or dark_len < MIN_DARK_RUN:
            continue
        if side == "image-left":
            skin_values = L[max(skin_run["start"], skin_run["end"] - 7):skin_run["end"] + 1]
            dark_values = L[dark_run["start"]:min(dark_run["end"] + 1, dark_run["start"] + 8)]
        else:
            dark_values = L[max(dark_run["start"], dark_run["end"] - 7):dark_run["end"] + 1]
            skin_values = L[skin_run["start"]:min(skin_run["end"] + 1, skin_run["start"] + 8)]
        if not len(skin_values) or not len(dark_values):
            continue
        skin_mean = float(np.mean(skin_values))
        dark_mean = float(np.mean(dark_values))
        contrast = abs(skin_mean - dark_mean)
        edge_slope = contrast / max(1, gap + 1)
        if contrast < MIN_CONTRAST or edge_slope < 5:
            continue
        boundary = (first["end"] + second["start"]) / 2
        results.append({"x": round(boundary, 1), "skin_run": skin_len, "dark_run": dark_len,
                        "gap": gap, "contrast": contrast, "edge_slope": edge_slope,
                        "skin_dir": -1 if side == "image-left" else 1,
                        "quality": contrast / 24 + min(skin_len, 30) / 30 + min(dark_len, 30) / 30 - gap / 8})
    return results


def trace_side(features: tuple[np.ndarray, np.ndarray, np.ndarray], side: str) -> list[dict | None]:
    ys = list(range(Y_RANGE[0], Y_RANGE[1] + 1, Y_STEP))
    luminance, skin_mask, dark_mask = features
    candidates = [row_candidates((luminance[y], skin_mask[y], dark_mask[y]), side) for y in ys]
    output: list[dict | None] = [None] * len(ys)
    # Solve each uninterrupted run with a continuity penalty. This rejects
    # isolated shadow edges and helps avoid hopping to a nearby lamp/reflection.
    start = 0
    while start < len(ys):
        while start < len(ys) and not candidates[start]:
            start += 1
        if start >= len(ys):
            break
        end = start
        while end < len(ys) and candidates[end]:
            end += 1
        costs: list[list[float]] = []
        back: list[list[int]] = []
        for j in range(start, end):
            row = candidates[j]
            local_cost = [-c["quality"] for c in row]
            if j == start:
                costs.append(local_cost)
                back.append([-1] * len(row))
                continue
            prev = candidates[j - 1]
            current_costs, previous_indices = [], []
            for c in row:
                options = [costs[-1][k] + .075 * abs(c["x"] - p["x"])
                           for k, p in enumerate(prev)]
                best = min(range(len(options)), key=options.__getitem__)
                current_costs.append(local_cost[len(current_costs)] + options[best])
                previous_indices.append(best)
            costs.append(current_costs)
            back.append(previous_indices)
        index = min(range(len(costs[-1])), key=costs[-1].__getitem__)
        for j in range(end - 1, start - 1, -1):
            output[j] = candidates[j][index]
            index = back[j - start][index]
        start = end
    return [dict(y=y, **point) if point is not None else None for y, point in zip(ys, output)]


def compare(reference: list[dict | None], sample: list[dict | None]) -> dict:
    pairs = [(a["x"], b["x"]) for a, b in zip(reference, sample) if a is not None and b is not None]
    if not pairs:
        return {"matched_rows": 0, "median_abs_dx_px": None, "mean_abs_dx_px": None,
                "max_abs_dx_px": None, "median_signed_dx_px": None}
    dx = np.asarray([b - a for a, b in pairs], dtype=np.float64)
    return {"matched_rows": len(pairs), "median_abs_dx_px": round(float(np.median(np.abs(dx))), 2),
            "mean_abs_dx_px": round(float(np.mean(np.abs(dx))), 2),
            "max_abs_dx_px": round(float(np.max(np.abs(dx))), 2),
            "median_signed_dx_px": round(float(np.median(dx)), 2)}


def overlay(images: list[tuple[str, np.ndarray, dict]], out_path: Path) -> None:
    tile_w, tile_h, scale = 600, 451, 1 / 3
    sheet = Image.new("RGB", (tile_w * len(images), tile_h), "#202329")
    draw = ImageDraw.Draw(sheet)
    for i, (name, bgr, traces) in enumerate(images):
        im = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)).resize((tile_w, tile_h))
        sheet.paste(im, (i * tile_w, 0))
        draw.text((i * tile_w + 8, 5), name, fill="yellow", stroke_width=2, stroke_fill="#222222")
        for side, color in (("image-left", "#00ffff"), ("image-right", "#ff3040")):
            for p in traces[side]:
                if p is None:
                    continue
                px = int(i * tile_w + p["x"] * scale)
                py = int(p["y"] * scale)
                draw.ellipse((px - 2, py - 2, px + 2, py + 2), fill=color)
    sheet.save(out_path, quality=93)


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=root)
    parser.add_argument("--reference", type=Path,
                        default=Path(".local/reference/2014-r-front-threequarter-dealer.jpg"))
    parser.add_argument("--before", type=Path, help="optional previous render from the same camera")
    parser.add_argument("--model", type=Path, default=Path("render/dealer-front.png"))
    parser.add_argument("--out", type=Path, default=None,
                        help="new local QA folder; an existing folder is never overwritten")
    args = parser.parse_args()
    root = args.root.resolve()
    paths = {key: (value if value.is_absolute() else root / value).resolve()
             for key, value in (("reference", args.reference), ("before", args.before), ("model", args.model))
             if value is not None}
    for path in paths.values():
        if not path.is_file():
            raise FileNotFoundError(path)
    run_id = f"run-{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 1_000_000_000:09d}"
    out = (args.out if args.out is not None else Path(".local/qa/front-opening") / run_id)
    if not out.is_absolute():
        out = root / out
    out = out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    out.mkdir(exist_ok=False)

    front_meta_path = root / "vehicles/daytona-675r-2014/front-camera.json"
    front_meta = json.loads(front_meta_path.read_text(encoding="utf-8"))
    results, display = {}, []
    for key, path in paths.items():
        bgr, features = read_image(path)
        traces = {side: trace_side(features, side) for side in ("image-left", "image-right")}
        results[key] = {
            "path": str(path.relative_to(root)) if path.is_relative_to(root) else path.name, "size": list(SIZE),
            "traces": {side: trace for side, trace in traces.items()},
            "detected_rows": {side: sum(p is not None for p in trace) for side, trace in traces.items()},
            "missing_rows": {side: sum(p is None for p in trace) for side, trace in traces.items()},
        }
        display.append((key, bgr, traces))

    # A changing set of missing rows can make a comparison look better or worse.
    # Keep the scanlines identical for all render versions in this run.
    common = {}
    for side in X_RANGES:
        common[side] = [ref if all(data["traces"][side][i] is not None for data in results.values()) else None
                        for i, ref in enumerate(results["reference"]["traces"][side])]
    comparisons = {}
    for candidate in list(results)[1:]:
        comparisons[candidate] = {
            side: compare(common[side], results[candidate]["traces"][side]) for side in X_RANGES
        }

    csv_path = out / "boundaries.csv"
    with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["image", "side", "y_px", "x_px", "skin_dir", "contrast_L", "edge_slope_L_px",
                         "skin_run_px", "dark_run_px", "intermediate_gap_px"])
        for image_name, data in results.items():
            for side, rows in data["traces"].items():
                for y, point in zip(range(Y_RANGE[0], Y_RANGE[1] + 1, Y_STEP), rows):
                    if point is None:
                        writer.writerow([image_name, side, y, "", "", "", "", "", "", ""])
                    else:
                        writer.writerow([image_name, side, point["y"], point["x"], point["skin_dir"],
                                         round(point["contrast"], 2), round(point["edge_slope"], 2),
                                         point["skin_run"], point["dark_run"], point["gap"]])
    overlay(display, out / "boundaries.jpg")
    report = {
        "purpose": "same-photo image-space geometry estimation; not a pass threshold or physical measurement",
        "source": front_meta.get("source"),
        "public_source_reference": "vehicles/daytona-675r-2014/front-camera.json",
        "camera_assumptions": front_meta.get("optics"),
        "images": results,
        "comparison_to_reference": comparisons,
        "comparison_rows": "only rows with a detection in every input image",
        "roi_px": {"x": {side: list(bounds) for side, bounds in X_RANGES.items()},
                   "y": list(Y_RANGE), "y_step": Y_STEP},
        "thresholds": {"skin_lab_L_min": SKIN_L_MIN, "dark_lab_L_max": DARK_L_MAX,
                        "skin_chroma_max": SKIN_CHROMA_MAX, "dark_chroma_max": DARK_CHROMA_MAX,
                        "min_skin_run_px": MIN_SKIN_RUN, "min_dark_run_px": MIN_DARK_RUN,
                        "max_intermediate_gap_px": MAX_GAP, "min_local_contrast_L": MIN_CONTRAST,
                        "min_edge_slope_L_per_px": 5,
                        "shadow_handling": "short intermediate grey transitions may bridge a boundary; sustained neutral runs, side orientation, interval contrast and edge slope reject many shadow edges"},
        "limits": [
            "The scanline ROI is restricted to y=780..1030 and image-left x=540..713 / image-right x=1080..1260 in the uncropped 1800x1353 dealer image.",
            "Neutral paint/dark runs reduce, but cannot eliminate, cast-shadow or trim-edge picks.",
            "Reference and model share a nominal camera fit, but perspective, exposure, painted decorations, and light transport differ.",
            "Differences are projected pixel offsets in this photo pair, not millimetres or an acceptance score.",
        ],
        "outputs": {"csv": "boundaries.csv", "overlay": "boundaries.jpg"},
    }
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"FRONT_OPENING_WRITTEN {out.relative_to(root) if out.is_relative_to(root) else out}")
    for image_name, data in results.items():
        print(f"{image_name}: detected left/right={data['detected_rows']['image-left']}/{data['detected_rows']['image-right']}; "
              f"missing={data['missing_rows']['image-left']}/{data['missing_rows']['image-right']}")
    for image_name, sides in comparisons.items():
        for side, values in sides.items():
            print(f"{image_name} vs reference {side}: matched={values['matched_rows']}, "
                  f"median |dx|={values['median_abs_dx_px']} px, mean |dx|={values['mean_abs_dx_px']} px")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (FileNotFoundError, ValueError) as exc:
        raise SystemExit(f"FRONT_OPENING_ERROR: {exc}")
