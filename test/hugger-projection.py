#!/usr/bin/env python3
"""CPU-only 2D projection regression for the estimated Daytona hugger.

This compares a seven-point 2D plot to two orthographic references and three
perspective photographs of a later donor (two underside views). It is
not a measurement of the physical part and does not certify real-bike fit.
The pixel landmarks are fixed annotations from the private 4A product photo
and the service-manual view; runtime does not open either image or access Web.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation


BASE = Path(__file__).resolve().parents[1]
CONFIG = BASE / "vehicles" / "daytona-675r-2014" / "hugger.json"

# Pixel correspondences are approximate image-plane annotations only.
# Point order: right mount, left mount, tab mount, rear crest +/-Z,
#              front crest +/-Z.
VIEWS = (
    {
        "name": "4A photo projection",
        "landmarks_px": [
            [163, 139], [137, 318], [57, 289],
            [427, 300], [413, 347], [171, 213], [155, 268],
        ],
        "max_rms_px": 10.0,
        "max_point_error_px": 15.0,
    },
    {
        "name": "service-manual view projection",
        "landmarks_px": [
            [332, 338], [426, 228], [480, 277],
            [169, 138], [201, 116], [357, 274], [391, 244],
        ],
        "max_rms_px": 10.0,
        "max_point_error_px": 15.0,
    },
)

# Pixel landmarks on the 604px square view, annotated independently
# of the original fit. Seller-described 2017 R. No order number visible.
# The two bottom views constrain the sign of the viewing normal and the
# shape of the bolting faces, not the dimensions or the access route.
DONOR = (
    ("donor-front", False, [
        [132, 366], [464, 392], [411, 501],
        [400, 96], [466, 106], [269, 300], [372, 343],
    ]),
    ("donor-back", True, [
        [210, 118], [491, 164], [496, 90],
        [207, 580], [311, 595], [302, 198], [401, 208],
    ]),
    ("donor-under", True, [
        [493, 310], [175, 394], [244, 522],
        [187, 74], [135, 93], [354, 323], [252, 361],
    ]),
)

# Same projected origin/vertical sign convention used by the local fitting
# notes: (x, h, z) use the 1280x720 reference grid, not millimetres.
# h increases down the image and is negated to obtain an upward world Y.
NORMALIZATION_ORIGIN = np.array([420.0, 369.0, 0.0])
IMAGE_AXIS_SIGN = np.array([1.0, -1.0, 1.0])
# Approximate h datums for the two ends of the central ridge. `crest` in the
# vehicle JSON stores x,z only; these heights are the independently supplied
# correspondence annotations for rear x=348 and front x=452.
CREST_HEIGHT_DATUMS = {348.0: 340.0, 452.0: 386.0}


def fail(message: str) -> None:
    raise AssertionError(message)


def load_points(path: Path) -> tuple[np.ndarray, list[str], dict, float, float]:
    if not path.is_file():
        fail(f"vehicle geometry JSON not found: {path}")
    config = json.loads(path.read_text(encoding="utf-8"))
    mounts = config.get("mounts")
    crest = config.get("crest")
    if not isinstance(mounts, list) or len(mounts) != 3:
        fail("hugger.json must contain exactly three mount centers")
    if not isinstance(crest, list) or len(crest) < 2:
        fail("hugger.json crest must contain rear and front endpoint entries")

    mount_points = []
    labels = []
    for index, mount in enumerate(mounts):
        center = mount.get("center")
        if not isinstance(center, list) or len(center) != 3:
            fail(f"mount {index} must have a 3D center")
        mount_points.append([float(v) for v in center])
        labels.append(f"mount-{index + 1}:{mount.get('side', '?')}")

    # crest stores [x,z] samples along the central ridge. Use its first and
    # last entries as rear/front x,z datums and mirror each about z=0 to form
    # the four ridge anchors. Heights are explicit approximate correspondences
    # because JSON crest samples do not encode h and the crest is above profile.
    rear_x, rear_z = (float(v) for v in crest[0][:2])
    front_x, front_z = (float(v) for v in crest[-1][:2])
    for x in (rear_x, front_x):
        if x not in CREST_HEIGHT_DATUMS:
            fail(f"crest endpoint x={x:g} has no annotated h correspondence")
    rear_h = CREST_HEIGHT_DATUMS[rear_x]
    front_h = CREST_HEIGHT_DATUMS[front_x]
    crest_points = [
        [rear_x, rear_h, abs(rear_z)],
        [rear_x, rear_h, -abs(rear_z)],
        [front_x, front_h, abs(front_z)],
        [front_x, front_h, -abs(front_z)],
    ]
    labels += ["crest-rear+z", "crest-rear-z", "crest-front+z", "crest-front-z"]

    points = np.asarray(mount_points + crest_points, dtype=np.float64)
    if points.shape != (7, 3) or not np.isfinite(points).all():
        fail(f"expected seven finite 3D points; got shape {points.shape}")
    normalized = (points - NORMALIZATION_ORIGIN) * IMAGE_AXIS_SIGN
    return normalized, labels, config, rear_h, front_h


def project(params: np.ndarray, points: np.ndarray) -> np.ndarray:
    rotation = Rotation.from_rotvec(params[:3]).as_matrix()
    scale = params[3]
    offset = params[4:6]
    return scale * (points @ rotation[:2, :].T) + offset


def fit_view(points: np.ndarray, view: dict) -> dict:
    target = np.asarray(view["landmarks_px"], dtype=np.float64)
    if target.shape != (7, 2):
        fail(f"{view['name']}: expected seven 2D landmarks")

    def residual(params: np.ndarray) -> np.ndarray:
        return (project(params, points) - target).ravel()

    candidates = []
    # Deterministic multi-start avoids depending on a lucky initial orientation.
    for rotation_seed in Rotation.random(48, random_state=51).as_rotvec():
        initial = np.r_[rotation_seed, 2.0, 215.0, 225.0]
        result = least_squares(residual, initial, max_nfev=700)
        matrix = Rotation.from_rotvec(result.x[:3]).as_matrix()
        if result.x[3] > 0 and matrix[2, 1] < 0:
            candidates.append(result)
    if not candidates:
        fail(f"{view['name']}: no valid positive-scale camera fit")

    best = min(candidates, key=lambda result: result.cost)
    prediction = project(best.x, points)
    delta = prediction - target
    point_error = np.linalg.norm(delta, axis=1)
    rms = float(np.sqrt(np.mean(np.sum(delta * delta, axis=1))))
    coordinate_rms = float(np.sqrt(np.mean(delta * delta)))
    return {
        "name": view["name"],
        "rms_px": rms,
        "coordinate_rms_px": coordinate_rms,
        "max_point_error_px": float(np.max(point_error)),
        "scale_px_per_normalized_unit": float(best.x[3]),
        "translation_px": [float(v) for v in best.x[4:6]],
        "rotation_matrix": Rotation.from_rotvec(best.x[:3]).as_matrix().tolist(),
        "landmark_errors_px": [float(v) for v in point_error],
        "prediction_px": prediction.tolist(),
        "thresholds": {
            "max_rms_px": float(view["max_rms_px"]),
            "max_point_error_px": float(view["max_point_error_px"]),
        },
        "passed": rms <= view["max_rms_px"] and float(np.max(point_error)) <= view["max_point_error_px"],
    }


def donor_view(points, name, underside, marks):
    target = np.array(marks, dtype=float)
    mid = np.array([302., 302.])
    def predict(p):
        xyz = points @ Rotation.from_rotvec(p[:3]).as_matrix().T
        depth = 1 + xyz[:, 2:3] * p[3] / p[6]
        return mid + (p[3] * xyz[:, :2] + p[4:6] - mid) / depth

    def residual(p):
        return (predict(p) - target).ravel()

    fits = []
    for seed in Rotation.random(20, random_state=53).as_rotvec():
        fit = least_squares(residual, np.r_[seed, 3, mid, 850],
                            bounds=([-7]*3+[1, 0, 0, 440], [7]*3+[5, 604, 604, 1600]))
        if (Rotation.from_rotvec(fit.x[:3]).as_matrix()[2, 1] > 0) == underside:
            fits.append(fit)
    if not fits:
        fail(name + ": no camera on the required side of the shell")
    p = min(fits, key=lambda f: f.cost).x
    errors = np.linalg.norm(predict(p) - target, axis=1)
    rms = np.sqrt(np.mean(errors**2))
    return dict(name=name, rms_px=float(rms), max_point_error_px=float(errors.max()),
                landmark_errors_px=errors.tolist(), prediction_px=predict(p).tolist(),
                rotation_matrix=Rotation.from_rotvec(p[:3]).as_matrix().tolist(),
                scale_px_per_normalized_unit=float(p[3]), translation_px=p[4:6].tolist(),
                focal_px=float(p[6]), underside=underside)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--save-cameras",
        metavar="PATH",
        help="optionally save fitted camera parameters and residuals as JSON",
    )
    args = parser.parse_args()

    points, labels, config, rear_h, front_h = load_points(CONFIG)
    results = [fit_view(points, view) for view in VIEWS]
    crest = config["crest"]
    print("Hugger 2D projection check (approximate plot only; not real-part accuracy).")
    print(f"Geometry: {CONFIG.relative_to(BASE)}; confidence={config.get('confidence', 'unspecified')}")
    print(f"Normalization origin={NORMALIZATION_ORIGIN.tolist()}, sign={IMAGE_AXIS_SIGN.tolist()}")
    print(f"Points: {', '.join(labels)}")
    print(
        "Crest anchors use first/last JSON [x,z] entries and annotated h: "
        f"rear=({crest[0][0]}, h={rear_h:.0f}, +/-{abs(crest[0][1])}), "
        f"front=({crest[-1][0]}, h={front_h:.0f}, +/-{abs(crest[-1][1])})"
    )

    passed = True
    for result in results:
        status = "PASS" if result["passed"] else "FAIL"
        passed &= result["passed"]
        print(
            f"{status} {result['name']}: RMS={result['rms_px']:.2f}px "
            f"(limit {result['thresholds']['max_rms_px']:.1f}), "
            f"max point={result['max_point_error_px']:.2f}px "
            f"(limit {result['thresholds']['max_point_error_px']:.1f}), "
            f"scale={result['scale_px_per_normalized_unit']:.4f}"
        )
        print("  point residuals: " + ", ".join(f"{value:.2f}" for value in result["landmark_errors_px"]))

    for name, underside, marks in DONOR:
        # The bore centre is on the formed seat, the lower face is a
        # skin thickness underneath. The raised ridge heights are datums.
        sample = points.copy()
        if underside:
            sample[:, 1] -= config["thicknessMm"] * 845 / 1375
        donor = donor_view(sample, name, underside, marks)
        print(f"{name} independent check, RMS={donor['rms_px']:.2f}px, "
              f"peak={donor['max_point_error_px']:.2f}px, f={donor['focal_px']:.1f}px")
        results.append(donor)

    if args.save_cameras:
        output = Path(args.save_cameras)
        if not output.is_absolute():
            output = Path.cwd() / output
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps({"results": results}, indent=2), encoding="utf-8")
        print(f"Saved optional camera fit report: {output}")

    if not passed:
        print("FAIL: one or more approximate 2D projection limits were exceeded.", file=sys.stderr)
        return 1
    print("PASS: both 2D projections remain within the stated approximate limits.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
