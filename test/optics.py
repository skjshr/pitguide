#!/usr/bin/env python3
"""Reference-only luminance summaries for the paired Daytona front image.

This is not a realism score. It reports whether each fixed lamp window is
nearly flat or clipped bright, and gives a repeatable local-contrast summary.
Lighting, glare, exposure, and the painted source bike can differ from CG.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


# One lamp's interior window in a 900x588 pair half. The same polygon is
# reflected around x=450 for the other eye and reused for reference/model.
# It includes some lens/rim pixels because the true molded reflector edge is
# obscured by highlights in the source photo.
LEFT_EYE = [
    (112, 295), (137, 291), (167, 302), (205, 322), (245, 344),
    (285, 366), (326, 388), (359, 412), (392, 438), (402, 454),
    (381, 458), (339, 451), (296, 440), (250, 424), (207, 405),
    (174, 385), (147, 360), (128, 333),
]
# Inset ROI follows the same optic, but stays several pixels inside the lens
# perimeter and avoids the upper white fairing. It still includes the lower
# ribbed band. These are pair-image pixels, not a calibrated geometry trace.
LEFT_EYE_INSET = [
    (127, 303), (145, 297), (178, 312), (216, 333), (254, 356),
    (293, 378), (331, 400), (364, 426), (387, 446), (374, 450),
    (340, 445), (301, 433), (261, 418), (223, 399), (189, 379),
    (160, 357), (140, 333),
]


def mask_for_eye(size: tuple[int, int], which: str, offset: int) -> np.ndarray:
    w, h = size
    layer = Image.new("1", (w, h), 0)
    draw = ImageDraw.Draw(layer)
    points = LEFT_EYE if which == "left" else [(900 - x, y) for x, y in LEFT_EYE]
    draw.polygon([(x + offset, y) for x, y in points], fill=1)
    return np.asarray(layer, dtype=bool)


def mask_for_inset_eye(size: tuple[int, int], which: str, offset: int) -> np.ndarray:
    w, h = size
    layer = Image.new("1", (w, h), 0)
    draw = ImageDraw.Draw(layer)
    points = LEFT_EYE_INSET if which == "left" else [(900 - x, y) for x, y in LEFT_EYE_INSET]
    draw.polygon([(x + offset, y) for x, y in points], fill=1)
    return np.asarray(layer, dtype=bool)


def summarize(gray: np.ndarray, roi: np.ndarray) -> dict[str, float | int]:
    values = gray[roi].astype(np.float32)
    smooth = np.asarray(Image.fromarray(gray).filter(ImageFilter.GaussianBlur(radius=3)), dtype=np.float32)
    highpass = gray.astype(np.float32) - smooth

    # Neighbor differences are a second, easily interpreted local contrast
    # measure. Only pairs whose two pixels are inside the same ROI are used.
    dx = np.abs(np.diff(gray.astype(np.int16), axis=1)).astype(np.float32)
    dy = np.abs(np.diff(gray.astype(np.int16), axis=0)).astype(np.float32)
    mx = roi[:, 1:] & roi[:, :-1]
    my = roi[1:, :] & roi[:-1, :]
    gradients = np.concatenate((dx[mx], dy[my]))

    return {
        "pixels": int(values.size),
        "mean_luminance": round(float(values.mean()), 2),
        "std_luminance": round(float(values.std()), 2),
        "p10": round(float(np.percentile(values, 10)), 2),
        "p50": round(float(np.percentile(values, 50)), 2),
        "p90": round(float(np.percentile(values, 90)), 2),
        "dark_pct_lt_40": round(float(np.mean(values < 40) * 100), 2),
        "bright_pct_gt_220": round(float(np.mean(values > 220) * 100), 2),
        "near_clip_pct_ge_250": round(float(np.mean(values >= 250) * 100), 2),
        "local_highpass_rms_3px": round(float(np.sqrt(np.mean(highpass[roi] ** 2))), 2),
        "mean_neighbor_delta": round(float(gradients.mean()), 2) if gradients.size else 0,
    }


def analyze(path: Path) -> dict:
    image = Image.open(path).convert("RGB")
    if image.size != (1800, 588):
        raise ValueError(f"{path}: expected paired 1800x588 image, got {image.size}")
    rgb = np.asarray(image, dtype=np.float32)
    gray = np.rint(0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]).astype(np.uint8)
    regions = {}
    inset_regions = {}
    for half, offset in (("reference", 0), ("model", 900)):
        for eye in ("left", "right"):
            regions[f"{half}_{eye}"] = summarize(gray, mask_for_eye(image.size, eye, offset))
            inset_regions[f"{half}_{eye}"] = summarize(gray, mask_for_inset_eye(image.size, eye, offset))

    return {
        "image": str(path),
        "dimensions": list(image.size),
        "roi": {
            "legacy": "fixed approximate lamp-interior polygon, mirrored about x=450; includes some lens/rim pixels",
            "inset": "smaller fixed polygon several pixels inside the lens edge; avoids upper fairing and retains the lower ribbed band",
        },
        "regions": regions,
        "inset_regions": inset_regions,
        "limits": [
            "Reference and rendered lighting, exposure, lens glare, and material response differ.",
            "Legacy ROI includes some clear lens and perimeter pixels. Inset ROI is manually traced and is not an exact reflector segmentation.",
            "Metrics describe luminance distribution and local contrast only; they are not a pass/fail or fidelity score.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("images", nargs="+", type=Path, help="paired front images (1800x588 PNG/JPEG)")
    parser.add_argument("--json", action="store_true", help="print JSON")
    args = parser.parse_args()
    results = [analyze(path) for path in args.images]
    if args.json:
        print(json.dumps(results, indent=2))
        return
    for result in results:
        print(result["image"])
        for roi_name in ("regions", "inset_regions"):
            print(f"  {roi_name}:")
            for name, values in result[roi_name].items():
                print(f"    {name}: mean={values['mean_luminance']}, std={values['std_luminance']}, "
                      f"p10/p50/p90={values['p10']}/{values['p50']}/{values['p90']}, "
                      f"bright>220={values['bright_pct_gt_220']}%, clip>=250={values['near_clip_pct_ge_250']}%, "
                      f"local-rms={values['local_highpass_rms_3px']}, neighbor-delta={values['mean_neighbor_delta']}")


if __name__ == "__main__":
    main()
