#!/usr/bin/env python3
"""Private part-color patch sheet for two already registered profile images.

Example:
  python test/swatch.py --compare-dir .local/qa/aligned --out .local/qa/swatches/rev4

All crops, overlays, and reports are QA-only outputs under .local/qa.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]

# Hand-checked clean sample centers in shared registered profile coordinates.
# These points fall inside visible regions of the reference photograph, not inferred
# bounding boxes. Small context crops are saved beside the color patches for inspection.
PARTS = [
    ("Tank paint", (830, 160), "white tank paint"),
    ("Side cowl", (840, 390), "white side-cowl paint"),
    ("Main frame", (690, 303), "dark tubular frame"),
    ("Carbon front fender", (1135, 355), "carbon-textured fender"),
    ("Front fork gold", (1060, 401), "gold fork upper tube"),
    ("Öhlins rear shock", (512, 367), "gold rear shock reservoir/spring area"),
    ("Red subframe", (390, 260), "painted red subframe tube"),
    ("Front tire", (1030, 670), "front tire sidewall"),
    ("Swingarm", (450, 455), "swingarm surface"),
    ("Engine case", (676, 414), "engine outer cover"),
    ("Exhaust silencer", (400, 520), "silver silencer shell"),
]


def load(path: Path) -> np.ndarray:
    if not path.is_file():
        raise FileNotFoundError(path)
    return np.asarray(Image.open(path).convert("RGB"))


def sample(img: np.ndarray, point: tuple[int, int], radius: int = 5) -> tuple[np.ndarray, np.ndarray]:
    x, y = point
    patch = img[y-radius:y+radius+1, x-radius:x+radius+1]
    med = np.median(patch.reshape(-1, 3), axis=0).round().astype(np.uint8)
    lab = cv2.cvtColor(med.reshape(1, 1, 3), cv2.COLOR_RGB2LAB)[0, 0].astype(float)
    return med, lab


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare-dir", required=True, type=Path,
                        help="directory containing registered reference and model images")
    parser.add_argument("--out", required=True, type=Path, help="private QA output directory")
    parser.add_argument("--model-points", type=Path, default=None,
                        help="JSON mapping part names to model [x,y] sample coordinates; defaults to reference coordinates")
    args = parser.parse_args()
    folder = args.compare_dir if args.compare_dir.is_absolute() else ROOT / args.compare_dir
    out = args.out if args.out.is_absolute() else ROOT / args.out
    ref = load(folder / "profile-reference-registered.png")
    model = load(folder / "profile-model-registered.png")
    point_file = args.model_points if args.model_points and args.model_points.is_absolute() else ROOT / args.model_points if args.model_points else None
    model_points = json.loads(point_file.read_text(encoding="utf8")) if point_file else {}
    if ref.shape != model.shape or ref.shape[:2] != (720, 1280):
        raise ValueError(f"expected matching 1280x720 images; got ref={ref.shape}, model={model.shape}")
    out.mkdir(parents=True, exist_ok=True)

    # Annotated full reference makes the chosen part/patch locations auditable.
    annotated = Image.fromarray(ref.copy())
    draw = ImageDraw.Draw(annotated)
    model_annotated = Image.fromarray(model.copy())
    model_draw = ImageDraw.Draw(model_annotated)
    for idx, (name, (x, y), _) in enumerate(PARTS, 1):
        draw.ellipse((x-7, y-7, x+7, y+7), outline="#ff00ff", width=2)
        draw.text((x+7, y-10), f"{idx} {name}", fill="#ae007a", font=ImageFont.load_default())
        mx, my = model_points.get(name, [x, y])
        model_draw.ellipse((mx-7, my-7, mx+7, my+7), outline="#00d0ff", width=2)
        model_draw.text((mx+7, my-10), f"{idx} {name}", fill="#007a9e", font=ImageFont.load_default())
    annotated.save(out / "sample-locations.png")
    model_annotated.save(out / "model-sample-locations.png")

    row_h, context_size, swatch_size = 176, 132, 92
    sheet = Image.new("RGB", (1120, row_h * len(PARTS) + 30), "#f2f2f2")
    d = ImageDraw.Draw(sheet)
    d.text((12, 7), "2014 Daytona 675R registered part samples · reference vs model", fill="#111")
    records = []
    font = ImageFont.load_default()
    for i, (name, point, note) in enumerate(PARTS):
        x, y = point
        mx, my = model_points.get(name, [x, y])
        rv, rlab = sample(ref, point)
        mv, mlab = sample(model, (mx, my))
        delta = float(np.linalg.norm(rlab - mlab))
        records.append({"part": name, "reference_point_xy": [x, y], "model_point_xy": [mx, my], "sample_size": [11, 11],
                        "reference_rgb_median": [int(v) for v in rv],
                        "model_rgb_median": [int(v) for v in mv],
                        "delta_e76_lab": round(delta, 2), "note": note,
                        "confidence": "low to medium; aligned pixels may include glare, shadows, background, or small registration error"})
        top = 30 + i * row_h
        d.text((12, top + 8), f"{i+1}. {name}  ref@({x},{y}) / model@({mx},{my})", fill="#111", font=font)
        for img, point0, left, label in ((ref, (x, y), 12, "Reference"), (model, (mx, my), 226, "Model")):
            px, py = point0
            crop = img[py-20:py+21, px-20:px+21]
            panel = Image.fromarray(crop).resize((context_size, context_size), Image.Resampling.NEAREST)
            sheet.paste(panel, (left, top+31))
            d.text((left, top+165), label, fill="#333", font=font)
        for arr, left, color, label in ((rv, 386, rv, "Ref median"), (mv, 504, mv, "Model median")):
            patch = Image.new("RGB", (swatch_size, swatch_size), tuple(int(v) for v in color))
            sheet.paste(patch, (left, top+31))
            d.rectangle((left, top+31, left+swatch_size-1, top+31+swatch_size-1), outline="#444")
            d.text((left, top+126), label, fill="#333", font=font)
            d.text((left, top+143), "RGB " + ",".join(str(int(v)) for v in arr), fill="#333", font=font)
        d.text((625, top+39), f"ΔE76 Lab: {delta:.1f}", fill="#111", font=font)
        d.text((625, top+61), note, fill="#333", font=font)
        d.text((625, top+84), "11×11 px median; lighting and registration affect values", fill="#555", font=font)
        d.line((0, top+row_h-1, 1120, top+row_h-1), fill="#ccc")
    sheet.save(out / "part-color-swatches.jpg", quality=94)
    (out / "metrics.json").write_text(json.dumps({
        "reference": str(folder / "profile-reference-registered.png"),
        "model": str(folder / "profile-model-registered.png"),
        "model_point_file": str(point_file) if point_file else None,
        "registration_anchors": {"rear_axle": [260, 533], "front_axle": [1105, 533]},
        "parts": records,
        "limits": ["Patch colors are photograph/render pixel colors, not measured material albedo.",
                   "Specular response, exposure, white balance, antialiasing, and patch placement affect RGB and Delta E.",
                   "Inspect the saved context crops and sample-location map before interpreting numeric differences."],
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote private part-color QA to {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
