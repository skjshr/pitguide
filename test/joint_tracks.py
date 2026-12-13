"""Read-only Blender checks for the saved side-fairing joint tracks.

Run against an already generated render/Daytona-675R.blend. This script only
evaluates frames; it never saves or changes the .blend file on disk.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]


def tracks_path() -> Path:
    try:
        args = sys.argv[sys.argv.index("--") + 1 :]
    except ValueError:
        args = []
    if "--tracks" in args:
        index = args.index("--tracks")
        if index + 1 >= len(args):
            raise ValueError("--tracks requires a path")
        return Path(args[index + 1]).resolve()
    return ROOT / "render" / "tracks.json"


def chapter(data: dict, phase: str, step_id: str) -> dict:
    for item in data["phases"][phase]:
        if item["id"] == step_id:
            return item
    raise AssertionError(f"{phase}/{step_id}: chapter missing from tracks")


def frame_for(data: dict, phase: str, item: dict, t: float) -> float:
    base = 0 if phase == "off" else sum(c["count"] for c in data["phases"]["off"])
    return base + item["start"] + t * (item["count"] - 1)


def set_frame(frame: float) -> None:
    whole = int(frame)
    bpy.context.scene.frame_set(whole, subframe=frame - whole)
    bpy.context.view_layer.update()


def world_position(name: str) -> Vector:
    obj = bpy.data.objects.get(name)
    if obj is None:
        raise AssertionError(f"Blender object missing: {name}")
    return obj.matrix_world.translation.copy()


def visible_meshes(root) -> list:
    return [obj for obj in [root, *root.children_recursive]
            if obj.type == "MESH" and not obj.hide_render and not obj.hide_viewport]


def main() -> int:
    blend = Path(bpy.data.filepath)
    track_file = tracks_path()
    if not track_file.is_file():
        raise FileNotFoundError(f"tracks file not found: {track_file}")
    data = json.loads(track_file.read_text(encoding="utf-8"))
    failures: list[str] = []
    checks = 0
    print(f"Read-only joint-track check: {blend}")
    print(f"Tracks: {track_file}")

    join = chapter(data, "on", "fairing-join-two-on")
    joint_names = ["both-C-0", "both-C-1"]
    driver_names = ["driver-both-C-0", "driver-both-C-1"]
    total_on = sum(c["count"] for c in data["phases"]["on"])
    if join["count"] < 3:
        failures.append("lower fairing join chapter is too short to inspect")
    if total_on + sum(c["count"] for c in data["phases"]["off"]) != bpy.context.scene.frame_end:
        failures.append("track frame count differs from saved Blender scene")

    for name in joint_names + driver_names:
        if bpy.data.objects.get(name) is None:
            failures.append(f"lower-joint object missing: {name}")

    # Both screws must be almost seated from the hand-start phase, before the
    # driver meshes appear. Measure progress along the saved endpoint stroke.
    for screw_name, driver_name in zip(joint_names, driver_names):
        screw = bpy.data.objects.get(screw_name)
        driver = bpy.data.objects.get(driver_name)
        if screw is None or driver is None:
            continue
        set_frame(frame_for(data, "on", join, 0))
        start = world_position(screw_name)
        set_frame(frame_for(data, "on", join, 1))
        end = world_position(screw_name)
        stroke = end - start
        length2 = stroke.length_squared
        if length2 < 1e-12:
            failures.append(f"{screw_name}: no saved tightening stroke")
            continue
        set_frame(frame_for(data, "on", join, .5))
        halfway = world_position(screw_name)
        progress = (halfway - start).dot(stroke) / length2
        checks += 1
        if not .85 < progress < 1.0:
            failures.append(f"{screw_name}: at t=.5 expected hand-started near-seat progress, got {progress:.3f}")

        meshes = [obj for obj in [driver, *driver.children_recursive] if obj.type == "MESH"]
        if not meshes:
            failures.append(f"{driver_name}: no Blender tool mesh to show")
            continue
        for t in (.1, .3, .49):
            set_frame(frame_for(data, "on", join, t))
            checks += 1
            if visible_meshes(driver):
                failures.append(f"{driver_name}: tool visible before both screws are hand-started (t={t})")
                break
        later_visible = False
        for t in (.51, .56, .62, .7, .8, .9, .98):
            set_frame(frame_for(data, "on", join, t))
            later_visible |= bool(visible_meshes(driver))
        checks += 1
        if not later_visible:
            failures.append(f"{driver_name}: tool mesh never becomes visible after hand-starting")
        print(f"{'PASS' if later_visible else 'FAIL'} {screw_name}/{driver_name}: t=.5 stroke={progress:.3f}; post-hand tool={'visible' if later_visible else 'missing'}")

    # During t=.42-.65 of each locating-stud chapter, the saved cowl pose must
    # hold at the forward hook-aligned position; the stud then seats later.
    for side in ("R", "L"):
        hook = chapter(data, "on", f"fairing-hookin-{side.lower()}")
        stud = chapter(data, "on", f"fairing-stud-on-{side.lower()}")
        hold_frames = [frame_for(data, "on", stud, t) for t in (.42, .65)]
        set_frame(frame_for(data, "on", hook, 0))
        hook_start = {name: (world_position(name), bpy.data.objects[name].matrix_world.to_quaternion().copy())
                      for name in (f"upper{side}", f"lower{side}", f"stud{side}")}
        set_frame(frame_for(data, "on", hook, 1))
        hook_pose = {name: (world_position(name), bpy.data.objects[name].matrix_world.to_quaternion().copy())
                     for name in hook_start}
        if any(hook_pose[name][0].x <= hook_start[name][0].x + .005 for name in hook_start):
            failures.append(f"{side}: locating hooks do not advance before the stud chapter")
        held_poses = []
        for frame in hold_frames:
            set_frame(frame)
            held_poses.append({name: (world_position(name), bpy.data.objects[name].matrix_world.to_quaternion().copy())
                               for name in hook_pose})
        checks += 1
        if any((held_poses[0][name][0] - held_poses[1][name][0]).length > .001 or
               held_poses[0][name][1].rotation_difference(held_poses[1][name][1]).angle > .002
               for name in hook_pose):
            failures.append(f"{side}: hook/stud pose changes between t=.42 and t=.65")
        checks += 1
        if any(held[name][0].x <= hook_start[name][0].x + .005 for held in held_poses for name in hook_start):
            failures.append(f"{side}: cowl has not advanced forward before the stud is seated")

        receiver = bpy.data.objects.get(f"receiver{side}")
        if receiver is None:
            failures.append(f"{side}: frame-side stud receiver missing")
        else:
            set_frame(hold_frames[1])
            before_seating = (world_position(f"stud{side}") - world_position(f"receiver{side}")).length
            set_frame(frame_for(data, "on", stud, 1))
            seated = (world_position(f"stud{side}") - world_position(f"receiver{side}")).length
            checks += 1
            if before_seating <= seated + .005:
                failures.append(f"{side}: stud was not held outward before its later seating motion")
        print(f"{'PASS' if not any(f.startswith(side + ':') for f in failures) else 'FAIL'} {side}: hook-aligned hold through t=.65 before later stud seating")

    print(f"Result: {checks} checks, {len(failures)} failure(s)")
    for failure in failures:
        print("FAILURE:", failure)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
