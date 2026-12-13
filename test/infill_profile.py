#!/usr/bin/env python3
"""Compare a traced T2309462 panel silhouette using its two mounting holes.

The registration is a 2D similarity transform (uniform scale, rotation,
translation) derived from the two hole centers. It is not a dimensional or
3D measurement. See metrics.json for the source-specific limitations.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_REF = ROOT / ".local/reference/ebay-T2309462-overview.jpg"
DEFAULT_MODEL = ROOT / ".local/qa/partviews/radUpperR/face.png"
DEFAULT_OUT = ROOT / ".local/qa/infill"
# Reference centers are manually estimated from the supplied overview photo.
# Model centers are detected automatically from the partview render by default.
# Custom images require explicit points unless they are the default inputs.
DEFAULT_REF_HOLES = (532, 833, 1139, 802)


def parse_points(values: list[float] | None, defaults: tuple[int, ...], name: str):
    points = tuple(defaults if values is None else values)
    if len(points) != 4:
        raise ValueError(f"{name} needs x1 y1 x2 y2")
    return np.asarray(points, dtype=np.float64).reshape(2, 2)


def read_image(path: Path) -> np.ndarray:
    if not path.is_file():
        raise FileNotFoundError(f"Input image does not exist: {path}")
    image = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"Could not decode image: {path}")
    return image


def detect_model_holes(image: np.ndarray) -> tuple[np.ndarray, dict]:
    """Find two bright circular openings enclosed by the main dark part.

    Candidate area and spacing limits are normalized against the main part's
    bounding box, so the detector tolerates changed render resolution while
    rejecting UI icons and tiny antialiasing specks.
    """
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, dark = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(dark, 8)
    if n <= 1:
        raise ValueError("Could not identify dark model silhouette for hole detection")
    part_idx = max(range(1, n), key=lambda i: int(stats[i, cv2.CC_STAT_AREA]))
    x, y, w, h, _ = map(int, stats[part_idx])
    if w < 50 or h < 30:
        raise ValueError("Model silhouette is too small for reliable hole detection")

    # Bright pixel islands within the part bounds correspond to the two through-holes.
    # Use a moderate threshold so small render lighting differences remain included.
    _, bright = cv2.threshold(gray, 180, 255, cv2.THRESH_BINARY)
    count, _, cstats, centers = cv2.connectedComponentsWithStats(bright, 8)
    part_area = w * h
    candidates = []
    min_dim, max_dim = max(5, round(w * .006)), max(60, round(w * .07))
    min_area, max_area = max(18, round(part_area * .00006)), max(2000, round(part_area * .006))
    for i in range(1, count):
        cx, cy = map(float, centers[i])
        bx, by, bw, bh, area = map(int, cstats[i])
        if not (x <= cx <= x + w and y <= cy <= y + h):
            continue
        if not (min_area <= area <= max_area and min_dim <= bw <= max_dim and min_dim <= bh <= max_dim):
            continue
        aspect = bw / max(1, bh)
        if not .55 <= aspect <= 1.8:
            continue
        candidates.append({"xy": (cx, cy), "area": area, "width": bw, "height": bh})

    pairs = []
    for i, a in enumerate(candidates):
        for b in candidates[i + 1:]:
            left, right = sorted((a, b), key=lambda p: p["xy"][0])
            dx = right["xy"][0] - left["xy"][0]
            dy = abs(right["xy"][1] - left["xy"][1])
            area_ratio = max(left["area"], right["area"]) / max(1, min(left["area"], right["area"]))
            if not .30 * w <= dx <= .60 * w or dy > .10 * h or area_ratio > 2.8:
                continue
            score = abs(dx / w - .44) + .8 * dy / h + .08 * abs(math.log(area_ratio))
            pairs.append((score, left, right))
    if not pairs:
        raise ValueError(
            f"Could not detect a plausible pair of model mounting holes; found {len(candidates)} candidates "
            f"inside silhouette bounds {(x, y, w, h)}. Supply --model-holes X1 Y1 X2 Y2."
        )
    pairs.sort(key=lambda pair: pair[0])
    score, left, right = pairs[0]
    if len(pairs) > 1 and pairs[1][0] - score < .015:
        raise ValueError("Model-hole detection is ambiguous; supply --model-holes X1 Y1 X2 Y2")
    points = np.asarray([left["xy"], right["xy"]], dtype=np.float64)
    details = {
        "method": "threshold gray > 180 within largest dark silhouette bounds; circular-component area, aspect, spacing, vertical offset and pair-size constraints",
        "candidate_count": len(candidates),
        "selected_area_px2": [left["area"], right["area"]],
        "pair_score": float(score),
        "silhouette_bounds_xywh": [x, y, w, h],
    }
    return points, details


def silhouette(image: np.ndarray, mode: str) -> np.ndarray:
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    # Otsu separates the dark molded part from the light photo/render background.
    # Keep the largest dark connected component to ignore text and UI controls.
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, mask = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    if mode == "model":
        # The viewer has dark UI glyphs; remove thin small components while
        # retaining the broad panel and its two open mounting holes.
        n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
        candidates = [(int(stats[i, cv2.CC_STAT_AREA]), i) for i in range(1, n)]
        if not candidates:
            raise ValueError(f"No dark silhouette found in {mode} image")
        _, idx = max(candidates)
        mask = np.where(labels == idx, 255, 0).astype(np.uint8)
    else:
        n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
        candidates = [(int(stats[i, cv2.CC_STAT_AREA]), i) for i in range(1, n)]
        if not candidates:
            raise ValueError(f"No dark silhouette found in {mode} image")
        _, idx = max(candidates)
        mask = np.where(labels == idx, 255, 0).astype(np.uint8)
    # Close only tiny threshold gaps on the molded edge; preserve the actual holes.
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        raise ValueError(f"No outer contour found in {mode} image")
    result = np.zeros_like(mask)
    cv2.drawContours(result, [max(contours, key=cv2.contourArea)], -1, 255, cv2.FILLED)
    return result


def similarity_from_holes(source: np.ndarray, target: np.ndarray) -> np.ndarray:
    """Return 2x3 affine mapping source hole centers to target centers."""
    sv = source[1] - source[0]
    tv = target[1] - target[0]
    sl, tl = float(np.linalg.norm(sv)), float(np.linalg.norm(tv))
    if sl < 1 or tl < 1:
        raise ValueError("Hole centers must be separated by at least one pixel")
    scale = tl / sl
    angle = math.atan2(tv[1], tv[0]) - math.atan2(sv[1], sv[0])
    c, s = math.cos(angle) * scale, math.sin(angle) * scale
    linear = np.array([[c, -s], [s, c]], dtype=np.float64)
    translation = target[0] - linear @ source[0]
    return np.column_stack((linear, translation)).astype(np.float32)


def contour_points(mask: np.ndarray) -> np.ndarray:
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return max(contours, key=cv2.contourArea).reshape(-1, 2)


def distance_stats(a: np.ndarray, b: np.ndarray) -> dict[str, float]:
    # Symmetric nearest-contour distance, measured in reference-image pixels.
    inv_a = cv2.bitwise_not(a)
    inv_b = cv2.bitwise_not(b)
    da = cv2.distanceTransform(inv_a, cv2.DIST_L2, 3)
    db = cv2.distanceTransform(inv_b, cv2.DIST_L2, 3)
    pa, pb = contour_points(a), contour_points(b)
    ab, ba = da[pb[:, 1], pb[:, 0]], db[pa[:, 1], pa[:, 0]]
    both = np.concatenate((ab, ba))
    return {
        "symmetric_mean_px": float(np.mean(both)),
        "symmetric_median_px": float(np.median(both)),
        "symmetric_p95_px": float(np.percentile(both, 95)),
        "reference_to_model_mean_px": float(np.mean(ba)),
        "model_to_reference_mean_px": float(np.mean(ab)),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", type=Path, default=DEFAULT_REF)
    parser.add_argument("--model", type=Path, default=DEFAULT_MODEL)
    parser.add_argument("--ref-holes", type=float, nargs=4, metavar=("X1", "Y1", "X2", "Y2"))
    parser.add_argument("--model-holes", type=float, nargs=4, metavar=("X1", "Y1", "X2", "Y2"))
    parser.add_argument("--detect-model-holes", action="store_true",
                        help="auto-detect the model's two holes for a custom --model image")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    try:
        if args.ref_holes is None and args.reference.resolve() != DEFAULT_REF.resolve():
            raise ValueError("Custom --reference requires --ref-holes X1 Y1 X2 Y2")
        default_model = args.model.resolve() == DEFAULT_MODEL.resolve()
        if args.model_holes is None and not default_model and not args.detect_model_holes:
            raise ValueError("Custom --model requires --model-holes X1 Y1 X2 Y2")
        ref = read_image(args.reference)
        model = read_image(args.model)
        rh = parse_points(args.ref_holes, DEFAULT_REF_HOLES, "--ref-holes")
        model_hole_detection = None
        if args.model_holes is None and (default_model or args.detect_model_holes):
            mh, model_hole_detection = detect_model_holes(model)
        else:
            mh = parse_points(args.model_holes, (), "--model-holes")
        ref_mask, model_mask = silhouette(ref, "reference"), silhouette(model, "model")
        matrix = similarity_from_holes(mh, rh)
        registered = cv2.warpAffine(model_mask, matrix, (ref.shape[1], ref.shape[0]),
                                    flags=cv2.INTER_NEAREST, borderValue=0)
        union = cv2.bitwise_or(ref_mask, registered)
        intersection = cv2.bitwise_and(ref_mask, registered)
        ref_area = int(cv2.countNonZero(ref_mask))
        model_area = int(cv2.countNonZero(registered))
        inter_area = int(cv2.countNonZero(intersection))
        union_area = int(cv2.countNonZero(union))
        metrics = {
            "reference": str(args.reference),
            "model": str(args.model),
            "reference_size_px": {"width": ref.shape[1], "height": ref.shape[0]},
            "model_size_px": {"width": model.shape[1], "height": model.shape[0]},
            "reference_hole_centers_xy": rh.tolist(),
            "model_hole_centers_xy": mh.tolist(),
            "model_hole_detection": model_hole_detection or {"method": "manually supplied --model-holes"},
            "registration_model_to_reference": matrix.tolist(),
            "fit_scale": float(np.linalg.norm(rh[1] - rh[0]) / np.linalg.norm(mh[1] - mh[0])),
            "fit_rotation_degrees": float(math.degrees(math.atan2(
                rh[1, 1] - rh[0, 1], rh[1, 0] - rh[0, 0]) - math.atan2(
                mh[1, 1] - mh[0, 1], mh[1, 0] - mh[0, 0]))),
            "silhouette_method": "grayscale Gaussian blur + Otsu dark foreground; largest connected component; external contour fill",
            "silhouette_area_px2": {"reference": ref_area, "model_registered": model_area},
            "intersection_over_union": inter_area / union_area if union_area else 0.0,
            "symmetric_dice": 2 * inter_area / (ref_area + model_area) if ref_area + model_area else 0.0,
            "contour_distance": distance_stats(ref_mask, registered),
            "interpretation_limits": [
                "This is a 2D fit to the two mounting-hole centers traced from the supplied images.",
                "It checks silhouette agreement in this particular photograph/view only; it is not a measurement of real part dimensions, depth, or other viewpoints.",
                "The reference is a third-party marketplace photo. Its camera perspective, part pose, crop, lighting, and trace threshold can affect the score.",
                "Hole centers and the binary silhouette are manually/algorithmically estimated; inspect overlay.png before interpreting numeric differences.",
            ],
        }

        args.out.mkdir(parents=True, exist_ok=True)
        color = cv2.cvtColor(ref, cv2.COLOR_BGR2RGB)
        # Render only locally: red is reference outline; cyan is registered model.
        ref_edge = cv2.Canny(ref_mask, 40, 100)
        model_edge = cv2.Canny(registered, 40, 100)
        overlay = color.copy()
        overlay[ref_edge > 0] = (255, 55, 55)
        overlay[model_edge > 0] = (20, 230, 255)
        both = (ref_edge > 0) & (model_edge > 0)
        overlay[both] = (255, 255, 255)
        cv2.imwrite(str(args.out / "overlay.png"), cv2.cvtColor(overlay, cv2.COLOR_RGB2BGR))
        # Side-by-side with reference and registered model mask at native photo scale.
        panel_ref = cv2.cvtColor(ref, cv2.COLOR_BGR2RGB)
        panel_model = np.full_like(panel_ref, 245)
        panel_model[registered > 0] = (28, 28, 34)
        pair = np.concatenate((panel_ref, panel_model), axis=1)
        cv2.imwrite(str(args.out / "pair.png"), cv2.cvtColor(pair, cv2.COLOR_RGB2BGR))
        (args.out / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
        print(f"IoU={metrics['intersection_over_union']:.4f}; "
              f"mean contour distance={metrics['contour_distance']['symmetric_mean_px']:.2f}px; "
              f"outputs: {args.out}")
        return 0
    except (FileNotFoundError, ValueError) as exc:
        parser.error(str(exc))
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
