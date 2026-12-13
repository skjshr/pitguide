"""Check continuous rivet-pin spin in an already generated Blender file.

Run Blender with the .blend loaded and this file passed via --python. The
script evaluates every integer frame in the keyed spin interval and never
saves or changes the file on disk.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[1]
EXPECTED_DEGREES = 540.0
TOLERANCE_DEGREES = 0.1


def args_after_separator() -> list[str]:
    try:
        return sys.argv[sys.argv.index("--") + 1 :]
    except ValueError:
        return []


def tracks_path() -> Path:
    args = args_after_separator()
    if "--tracks" in args:
        i = args.index("--tracks")
        if i + 1 >= len(args):
            raise ValueError("--tracks requires a path")
        return Path(args[i + 1]).resolve()
    return ROOT / "render" / "tracks.json"


def signed_frame_deltas(obj, start: int, end: int) -> list[tuple[float, float, float]]:
    scene = bpy.context.scene
    rotations = []
    for frame in range(start, end + 1):
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        rotations.append(obj.rotation_quaternion.normalized().copy())

    deltas = []
    for before, after in zip(rotations, rotations[1:]):
        q = before.conjugated() @ after
        q.normalize()
        # Choose the shortest per-frame quaternion arc. A large step is also
        # reported as a failure because it can hide additional full turns.
        if q.w < 0:
            q.negate()
        angle = 2.0 * math.atan2(math.sqrt(q.x*q.x + q.y*q.y + q.z*q.z), q.w)
        sin_half = math.sqrt(q.x*q.x + q.y*q.y + q.z*q.z)
        if sin_half < 1e-10:
            deltas.append((0.0, 0.0, 0.0))
        else:
            scale = math.degrees(angle) / sin_half
            deltas.append((q.x * scale, q.y * scale, q.z * scale))
    return deltas


def pin_intervals(data: dict) -> list[tuple[str, str, str, int, int]]:
    intervals = []
    off_total = sum(ch["count"] for ch in data["phases"]["off"])
    for phase in ("off", "on"):
        base = 0 if phase == "off" else off_total
        for chapter in data["phases"][phase]:
            by_pin: dict[str, list[int]] = {}
            for offset, changes in chapter["keys"]:
                for name in changes:
                    if name.endswith(".pin"):
                        by_pin.setdefault(name, []).append(offset)
            for name, offsets in by_pin.items():
                # Only the radiator infill chapters animate the center pins;
                # other chapters can carry the unchanged state through.
                if "radiator-infill-" not in chapter["id"]:
                    continue
                intervals.append((phase, chapter["id"], name,
                                  base + chapter["start"] + max(0, min(offsets) - 1),
                                  base + chapter["start"] + max(offsets)))
    return intervals


def main() -> int:
    track_file = tracks_path()
    if not track_file.is_file():
        raise FileNotFoundError(f"tracks file not found: {track_file}")
    data = json.loads(track_file.read_text(encoding="utf-8"))
    intervals = pin_intervals(data)
    failures = []
    passed = 0
    if len(intervals) != 16:
        failures.append(f"expected 16 off/on pin intervals, found {len(intervals)}")

    print(f"Read-only pin-spin check: {bpy.data.filepath}")
    print(f"Tracks: {track_file}; intervals: {len(intervals)}")
    for phase, chapter, name, start, end in intervals:
        obj = bpy.data.objects.get(name)
        if obj is None:
            failures.append(f"{phase}/{chapter}/{name}: object missing")
            continue
        deltas = signed_frame_deltas(obj, start, end)
        # Every pin spins around its local +Z in Three.js. The bridge maps
        # that to Blender -Y. The parent, not the pin, orients each fastener.
        travel = sum(d[1] for d in deltas)
        peak_step = max((math.sqrt(sum(v*v for v in d)) for d in deltas), default=0.0)
        magnitude = abs(travel)
        sign = -1 if phase == "off" else 1
        direction_ok = all(sign * y >= -0.001 and math.hypot(x, z) < 0.001 for x, y, z in deltas)
        amount_ok = abs(magnitude - EXPECTED_DEGREES) <= TOLERANCE_DEGREES
        step_ok = peak_step < 170.0
        status = "PASS" if direction_ok and amount_ok and step_ok else "FAIL"
        print(f"{status} {phase}/{chapter}/{name}: frames {start}-{end}, "
              f"axis=Y, travel={travel:.1f} deg, "
              f"largest frame step={peak_step:.1f} deg")
        if status == "FAIL":
            failures.append(
                f"{phase}/{name}: expected {sign * EXPECTED_DEGREES:+.0f}±"
                f"{TOLERANCE_DEGREES:.0f} deg with per-frame steps <170 deg; "
                f"got {travel:.1f} deg, max step {peak_step:.1f} deg"
            )
        else:
            passed += 1

    print(f"Result: {passed} checks passed, {len(failures)} failure(s)")
    for failure in failures:
        print("FAILURE:", failure)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
