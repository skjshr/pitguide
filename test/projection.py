#!/usr/bin/env python3
"""Private, pixel-registered comparison of a render against the stored profile reference.

Example:
  python test/projection.py --compare-dir .local/qa/rev4 --out .local/qa/projection/rev4

This uses OpenCV/Pillow only on local images. It produces derived QA images under .local;
it does not write third-party imagery to public output or alter render/model files.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_REFERENCE = ROOT / ".local/qa/rev4/profile-reference-registered.png"

# Regions are in the already registered 1280x720 profile coordinates. Manual rectangles
# are intentionally conservative; the source is a catalog photo with perspective, not CAD.
REGIONS = {
    "opening": (725, 248, 1020, 335),
    "main_white_cowl": (690, 280, 1165, 505),
    "headlamp": (1060, 185, 1210, 270),
    "indicator": (990, 310, 1065, 365),
    "decal": (875, 340, 1015, 410),
    "belly": (450, 570, 930, 650),
}

SAMPLES = {
    "white_cowl": ((1080, 326), "white side-cowl paint; clean patch, away from decal/lamp"),
    "opening_mid": ((900, 286), "opening interior; may include frame or fairing depending on render"),
    "engine_cover": ((676, 414), "large engine cover centre; reflectance varies by source light"),
    "red_frame": ((520, 282), "red subframe tube; use as color-only approximation"),
    "black_belly": ((705, 590), "lower dark fairing interior; shade is illumination-dependent"),
}


def read_rgb(path: Path) -> np.ndarray:
    if not path.is_file():
        raise FileNotFoundError(path)
    return np.asarray(Image.open(path).convert("RGB"))


def crop(arr: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    x0, y0, x1, y1 = box
    return arr[y0:y1, x0:x1]


def luma(rgb: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)


def white_paint_mask(rgb: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    return ((hsv[..., 2] >= 175) & (hsv[..., 1] <= 78)).astype(np.uint8)


def mask_metrics(ref: np.ndarray, model: np.ndarray, box: tuple[int, int, int, int]) -> dict:
    rm = crop(white_paint_mask(ref), box).astype(bool)
    mm = crop(white_paint_mask(model), box).astype(bool)
    inter = int(np.logical_and(rm, mm).sum())
    union = int(np.logical_or(rm, mm).sum())

    def summary(mask: np.ndarray) -> dict:
        yy, xx = np.where(mask)
        x0, y0, x1, y1 = box
        if not len(xx):
            return {"area_px": 0, "bbox": None, "centroid": None}
        return {
            "area_px": int(len(xx)),
            "bbox": [int(xx.min() + x0), int(yy.min() + y0), int(xx.max() + x0), int(yy.max() + y0)],
            "centroid": [round(float(xx.mean() + x0), 1), round(float(yy.mean() + y0), 1)],
        }

    return {
        "threshold": "HSV value >= 175 and saturation <= 78",
        "reference": summary(rm),
        "model": summary(mm),
        "intersection_over_union": round(inter / union, 4) if union else None,
        "mask_difference_px": int(np.logical_xor(rm, mm).sum()),
        "confidence": "low-to-medium: white paint/glare segmentation is approximate and can include nearby white fairing/headlamp surfaces",
    }


def dark_region_metrics(ref: np.ndarray, model: np.ndarray, box: tuple[int, int, int, int]) -> dict:
    values = []
    for arr in (ref, model):
        gray = luma(crop(arr, box))
        values.append({
            "mean_luma": round(float(gray.mean()), 2),
            "p50_luma": round(float(np.median(gray)), 2),
            "dark_fraction_luma_lt_80": round(float((gray < 80).mean()), 4),
            "dark_fraction_luma_lt_120": round(float((gray < 120).mean()), 4),
        })
    return {
        "reference": values[0], "model": values[1],
        "confidence": "medium for tonal occupancy only; not a semantic mask of the air opening",
    }


def orange_component(arr: np.ndarray, box: tuple[int, int, int, int]) -> dict:
    roi = crop(arr, box)
    hsv = cv2.cvtColor(roi, cv2.COLOR_RGB2HSV)
    mask = ((hsv[..., 0] >= 4) & (hsv[..., 0] <= 28) & (hsv[..., 1] >= 75) & (hsv[..., 2] >= 90)).astype(np.uint8)
    count = int(mask.sum())
    x0, y0, _, _ = box
    if count < 4:
        return {"centroid": None, "area_px": count, "status": "unknown: orange threshold found too few pixels"}
    yy, xx = np.where(mask)
    return {
        "centroid": [round(float(xx.mean() + x0), 1), round(float(yy.mean() + y0), 1)],
        "bbox": [int(xx.min() + x0), int(yy.min() + y0), int(xx.max() + x0), int(yy.max() + y0)],
        "area_px": count,
        "status": "threshold candidate only; specular amber/paint colors may shift under lighting",
    }


def sample_color(arr: np.ndarray, point: tuple[int, int]) -> list[int]:
    x, y = point
    patch = arr[max(0, y - 5):y + 6, max(0, x - 5):x + 6]
    return [int(round(v)) for v in np.median(patch.reshape(-1, 3), axis=0)]


def edge_metrics(ref: np.ndarray, model: np.ndarray, box: tuple[int, int, int, int]) -> dict:
    def edges(arr: np.ndarray) -> np.ndarray:
        return cv2.Canny(cv2.GaussianBlur(luma(crop(arr, box)), (3, 3), 0), 65, 150)
    re, me = edges(ref), edges(model)
    rdt = cv2.distanceTransform((re == 0).astype(np.uint8), cv2.DIST_L2, 3)
    mdt = cv2.distanceTransform((me == 0).astype(np.uint8), cv2.DIST_L2, 3)
    rxy = np.where(re > 0)
    mxy = np.where(me > 0)
    dist_rm = float(mdt[rxy].mean()) if len(rxy[0]) else math.nan
    dist_mr = float(rdt[mxy].mean()) if len(mxy[0]) else math.nan
    return {
        "reference_edge_px": int((re > 0).sum()),
        "model_edge_px": int((me > 0).sum()),
        "symmetric_mean_edge_distance_px": round((dist_rm + dist_mr) / 2, 2),
        "confidence": "low: includes lettering, reflections, wheel/fork edges; useful only as a broad local comparison score",
    }


def save_overlays(ref: np.ndarray, model: np.ndarray, out: Path) -> None:
    Image.fromarray(cv2.addWeighted(ref, 0.5, model, 0.5, 0)).save(out / "registered-overlay.png")

    annotated = Image.fromarray(ref.copy())
    draw = ImageDraw.Draw(annotated)
    font = ImageFont.load_default()
    colors = {"opening": "#e53935", "main_white_cowl": "#1565c0", "headlamp": "#7b1fa2",
              "indicator": "#ef6c00", "decal": "#00897b", "belly": "#6d4c41"}
    for name, box in REGIONS.items():
        color = colors[name]
        draw.rectangle(box, outline=color, width=2)
        draw.text((box[0] + 2, box[1] - 13), name, fill=color, font=font)
    for name, (point, _) in SAMPLES.items():
        x, y = point
        draw.ellipse((x - 5, y - 5, x + 5, y + 5), outline="#ff00ff", width=2)
        draw.text((x + 5, y + 4), name, fill="#a000a0", font=font)
    annotated.save(out / "reference-regions-and-samples.png")

    # Side-by-side threshold masks make the approximate areas inspectable, not just numeric.
    white_box = REGIONS["main_white_cowl"]
    masks = []
    for arr in (ref, model):
        raw = crop(white_paint_mask(arr), white_box) * 255
        rgb = cv2.cvtColor(raw, cv2.COLOR_GRAY2RGB)
        masks.append(Image.fromarray(rgb).resize((950, 450), Image.Resampling.NEAREST))
    sheet = Image.new("RGB", (1900, 490), "white")
    sheet.paste(masks[0], (0, 40)); sheet.paste(masks[1], (950, 40))
    d = ImageDraw.Draw(sheet); d.text((10, 10), "reference white-paint threshold mask", fill="black")
    d.text((960, 10), "model white-paint threshold mask", fill="black")
    sheet.save(out / "white-cowl-masks.png")

    opening_box = REGIONS["opening"]
    panels = []
    for arr in (ref, model):
        gray = luma(crop(arr, opening_box))
        heat = cv2.applyColorMap(gray, cv2.COLORMAP_TURBO)
        panels.append(Image.fromarray(cv2.cvtColor(heat, cv2.COLOR_BGR2RGB)).resize((885, 261), Image.Resampling.NEAREST))
    sheet = Image.new("RGB", (1770, 300), "white")
    sheet.paste(panels[0], (0, 35)); sheet.paste(panels[1], (885, 35))
    d = ImageDraw.Draw(sheet); d.text((10, 8), "reference opening ROI luma", fill="black")
    d.text((895, 8), "model opening ROI luma", fill="black")
    sheet.save(out / "opening-luma.png")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare-dir", required=True, type=Path,
                        help="directory containing profile-model-registered.png")
    parser.add_argument("--reference", type=Path, default=None,
                        help="registered reference (default: profile-reference-registered.png inside --compare-dir, then rev4 fallback)")
    parser.add_argument("--out", type=Path, default=None,
                        help="verification output directory (default: .local/qa/projection/<compare-dir-name>)")
    args = parser.parse_args()
    compare_dir = args.compare_dir if args.compare_dir.is_absolute() else ROOT / args.compare_dir
    reference_path = args.reference if args.reference and args.reference.is_absolute() else ROOT / args.reference if args.reference else compare_dir / "profile-reference-registered.png"
    if not reference_path.is_file() and args.reference is None:
        reference_path = DEFAULT_REFERENCE
    model_path = compare_dir / "profile-model-registered.png"
    out = args.out or ROOT / ".local/qa/projection" / args.compare_dir.name
    if not out.is_absolute():
        out = ROOT / out
    out.mkdir(parents=True, exist_ok=True)

    reference, model = read_rgb(reference_path), read_rgb(model_path)
    if reference.shape != model.shape:
        raise ValueError(f"registered image dimensions differ: reference={reference.shape[1]}x{reference.shape[0]}, model={model.shape[1]}x{model.shape[0]}")
    if (reference.shape[1], reference.shape[0]) != (1280, 720):
        raise ValueError("expected shared 1280x720 registered profile coordinate space")

    metrics = {
        "reference": str(reference_path.relative_to(ROOT)),
        "model": str(model_path.relative_to(ROOT)),
        "dimensions": [1280, 720],
        "registration_basis": {"rear_axle": [260, 533], "front_axle": [1105, 533]},
        "regions": {name: list(box) for name, box in REGIONS.items()},
        "opening_tonal_occupancy": dark_region_metrics(reference, model, REGIONS["opening"]),
        "white_main_cowl_mask": mask_metrics(reference, model, REGIONS["main_white_cowl"]),
        "main_cowl_edge_distance": edge_metrics(reference, model, REGIONS["main_white_cowl"]),
        "headlamp_tonal_occupancy": dark_region_metrics(reference, model, REGIONS["headlamp"]),
        "indicator_candidate": {
            "reference": orange_component(reference, REGIONS["indicator"]),
            "model": orange_component(model, REGIONS["indicator"]),
        },
        "decal_pixels": dark_region_metrics(reference, model, REGIONS["decal"]),
        "belly_tonal_occupancy": dark_region_metrics(reference, model, REGIONS["belly"]),
        "color_samples_rgb_median_11px": {},
        "interpretation_limits": [
            "Reference is a catalog profile, not a dimensioned CAD drawing; registration removes only image scale and roll.",
            "Color thresholds include lighting, reflections and antialiasing; masks are approximate paint/tonal regions, not semantic part segmentation.",
            "Opening ROI darkness can include frame tubes and engine, so a high/low dark fraction is not by itself the true cavity boundary.",
            "Sticker, indicator and lamp thresholds can be ambiguous; missing threshold candidates are marked unknown rather than inferred.",
            "Metric values are QA signals. Resolve disagreement by inspecting the saved overlay and source pixels.",
        ],
    }
    for label, (point, note) in SAMPLES.items():
        rv, mv = sample_color(reference, point), sample_color(model, point)
        metrics["color_samples_rgb_median_11px"][label] = {
            "point": list(point), "note": note, "reference": rv, "model": mv,
            "euclidean_rgb_delta": round(float(np.linalg.norm(np.array(rv, float) - np.array(mv, float))), 2),
            "confidence": "low-to-medium: local illumination and small registration errors affect color",
        }

    save_overlays(reference, model, out)
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    report = [
        "# Registered projection comparison (private QA)", "",
        f"Reference: `{metrics['reference']}`  ", f"Model: `{metrics['model']}`  ",
        "Coordinate space: 1280×720; rear axle (260,533), front axle (1105,533).", "",
        "## Numeric checks", "",
        f"- Opening ROI `{REGIONS['opening']}`: ref dark<80 `{metrics['opening_tonal_occupancy']['reference']['dark_fraction_luma_lt_80']:.3f}`, model `{metrics['opening_tonal_occupancy']['model']['dark_fraction_luma_lt_80']:.3f}`; mean luma ref/model `{metrics['opening_tonal_occupancy']['reference']['mean_luma']:.1f}/{metrics['opening_tonal_occupancy']['model']['mean_luma']:.1f}`.",
        f"- White cowl mask IoU `{metrics['white_main_cowl_mask']['intersection_over_union']}`; ref/model white pixel areas `{metrics['white_main_cowl_mask']['reference']['area_px']}/{metrics['white_main_cowl_mask']['model']['area_px']}`.",
        f"- Main-cowl ROI symmetric edge distance `{metrics['main_cowl_edge_distance']['symmetric_mean_edge_distance_px']} px` (low-confidence broad score).",
        f"- Indicator candidate reference/model: `{metrics['indicator_candidate']['reference']['centroid']}` / `{metrics['indicator_candidate']['model']['centroid']}`; missing candidates are `unknown`.",
        "- Color patch medians and per-patch deltas are in `metrics.json`.", "",
        "## Review images", "",
        "- `registered-overlay.png`: 50/50 blend.",
        "- `reference-regions-and-samples.png`: ROI/sample locations on the reference.",
        "- `white-cowl-masks.png` and `opening-luma.png`: inspect what the simple thresholds actually captured.", "",
        "Threshold-derived scores do not establish exact physical boundaries. Refer to `landmark-coordinates.md` for manual, image-inspected landmark picks and their uncertainty.",
    ]
    (out / "report.md").write_text("\n".join(report) + "\n", encoding="utf8")
    print(f"Wrote projection QA to {out.relative_to(ROOT)}")
    print(f"Opening darkness ref/model: {metrics['opening_tonal_occupancy']['reference']['dark_fraction_luma_lt_80']:.3f}/{metrics['opening_tonal_occupancy']['model']['dark_fraction_luma_lt_80']:.3f}")
    print(f"Cowl white-mask IoU: {metrics['white_main_cowl_mask']['intersection_over_union']}")
    print(f"Cowl edge distance: {metrics['main_cowl_edge_distance']['symmetric_mean_edge_distance_px']} px")


if __name__ == "__main__":
    main()
