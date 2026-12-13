"""Measure actual Blender hook motion against the estimated fixed slot lips.

Use the saved animation curves, including held intervals, so this also
checks the GLB-to-Blender axis conversion. No test here is an OEM tolerance.
"""
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree


def _curves(obj):
    anim = obj.animation_data
    action = anim.action
    if getattr(action, 'layers', None):
        curves = [f for layer in action.layers for strip in layer.strips
                  if (bag := strip.channelbag(anim.action_slot)) for f in bag.fcurves]
    else:
        curves = action.fcurves
    return {(f.data_path, f.array_index): f for f in curves}


def _poses(obj, tracks, side, issue):
    curves = _curves(obj)
    parent = obj.matrix_world @ obj.matrix_basis.inverted()
    base = 0
    for phase, steps in [('off', ['stud-off','hook-off']), ('on', ['hookin','stud-on'])]:
        ids = {f'fairing-{step}-{side.lower()}' for step in steps}
        chapters = tracks['phases'][phase]
        for chapter in chapters:
            if chapter['id'] not in ids:
                continue
            ids.remove(chapter['id'])
            keys = {i: values[obj.name] for i, values in chapter['keys'] if obj.name in values}
            if len(keys) < 2:
                issue('LUG_TRACK_MISSING', chapter['id'])
            for i in range(chapter['count']):
                frame = base + chapter['start'] + i
                location = Vector([curves['location', j].evaluate(frame) for j in range(3)])
                q = Quaternion([curves['rotation_quaternion', j].evaluate(frame) for j in range(4)])
                q.normalize()
                if i in keys:
                    x, up, right, qx, qy, qz, qw, visible = keys[i]
                    if (not visible or (location-Vector((x,-right,up))).length > .001
                            or abs(q.dot(Quaternion((qw,qx,-qz,qy)))) < .99999):
                        issue('LUG_TRACK_DRIFT', f'{obj.name} frame {frame}')
                yield frame, parent @ Matrix.LocRotScale(location, q, obj.scale)
        if ids:
            issue('LUG_CHAPTER_MISSING', ', '.join(sorted(ids)))
        base += sum(step['count'] for step in chapters)


def check_lugs(depsgraph, tracks, issue):
    checks = 0
    for side in 'RL':
        moving = bpy.data.objects.get('hooks'+side)
        fixed = bpy.data.objects.get('slotBridge'+side)
        if not all(obj and obj.type=='MESH' and obj.data.polygons for obj in (moving,fixed)):
            issue('LUG_MESH_MISSING', side)
            continue
        def geometry(obj):
            mesh = obj.evaluated_get(depsgraph).data
            return [v.co.copy() for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons]
        points, faces = geometry(moving)
        wall, surface = geometry(fixed)
        bridge = BVHTree.FromPolygons([fixed.matrix_world @ p for p in wall], surface)
        for frame, pose in _poses(moving, tracks, side, issue):
            hooks = BVHTree.FromPolygons([pose @ p for p in points], faces)
            checks += 1
            hits = hooks.overlap(bridge)
            if hits:
                issue('LUG_SLOT_INTERSECTION', f'{moving.name} frame {frame}: {len(hits)} triangle pairs')
    print(f'LUG_SLOT_FRAMES={checks}')
    return checks
