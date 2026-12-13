"""Offline fit diagnostics for the Daytona Blender assembly.

Thresholds below are internal model-screening estimates in millimetres. They
are not Triumph manufacturing tolerances, service limits, or proof of physical
fit. Source anchor coordinates are the project's current schematic projection.
Run in Blender with the rev3 .blend loaded:
  blender -b render/Daytona-675R.blend --python tools/blender/check_fit.py
"""
from __future__ import annotations

import ast
import json
import math
import sys
import re
from collections import defaultdict
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
SCALE = 1.375 / 845.0  # m per handbook projection unit; estimated mesh mapping
ANCHOR_MM_TOL = 0.25   # internal transform consistency only
HOLE_CENTER_MM_TOL = 1.0  # raster/profile-to-mesh reconstruction estimate
SCREW_STANDOFF_MM = 10.0  # review threshold, not service clearance
HOLE_RIM_MM = 9.0      # outside modeled aperture radius (~5.7 mm)


def _split_args(text):
    parts, start, depth, quote = [], 0, 0, None
    for i, ch in enumerate(text):
        if quote:
            if ch == quote and (i == 0 or text[i-1] != '\\'):
                quote = None
        elif ch in "'\"":
            quote = ch
        elif ch in '([':
            depth += 1
        elif ch in ')]':
            depth -= 1
        elif ch == ',' and depth == 0:
            parts.append(text[start:i].strip())
            start = i + 1
    parts.append(text[start:].strip())
    return parts


def _numeric(expr, s):
    # Permit only numeric constants and +,-,*,/ with the side sign variable.
    tree = ast.parse(expr, mode='eval')
    allowed = (ast.Expression, ast.Constant, ast.Name, ast.Load, ast.UnaryOp,
               ast.UAdd, ast.USub, ast.BinOp, ast.Add, ast.Sub, ast.Mult, ast.Div)
    if any(not isinstance(node, allowed) for node in ast.walk(tree)):
        raise ValueError('unsupported anchor expression: ' + expr)
    return float(eval(compile(tree, '<anchor>', 'eval'), {'__builtins__': {}}, {'s': s}))


def _anchors():
    source = (ROOT / 'src/catalog/vehicle.ts').read_text(encoding='utf-8')
    rows, counts = [], defaultdict(int)
    for line in source.splitlines():
        match = re.match(r"\s*anchor\((.*)\)\s*$", line)
        if not match:
            continue
        args = _split_args(match.group(1))
        if len(args) < 5:
            continue
        motion = ast.literal_eval(args[0])
        side_arg = args[1]
        sides = (('R', 1.0), ('L', -1.0)) if side_arg == 'side' else ((ast.literal_eval(side_arg), 1.0 if ast.literal_eval(side_arg) == 'R' else -1.0 if ast.literal_eval(side_arg) == 'L' else 0.0),)
        label = ast.literal_eval(args[2])
        kind = ast.literal_eval(args[5]) if len(args) > 5 else 'screw'
        # Guidance points are not fasteners. They may use computed positions
        # (e.g. the shared stud location) instead of literal coordinate arrays.
        if kind == 'point':
            continue
        pos_expr = args[3].strip()[1:-1].split(',')
        for side, sign in sides:
            pos = tuple(_numeric(v.strip(), sign) for v in pos_expr)
            key = f'{motion}-{side}-{counts[(motion, side)]}'
            counts[(motion, side)] += 1
            rows.append({'motion': motion, 'side': side, 'label': label,
                         'key': key, 'projection': pos, 'kind': kind})
    cockpit = json.loads((ROOT/'vehicles/daytona-675r-2014/cockpit.json').read_text('utf8'))
    assert len(cockpit['fixings']) == 3
    for side, sign in (('R', 1), ('L', -1)):
        for i, (x, h, d) in enumerate(cockpit['fixings']):
            rows.append(dict(motion='three', side=side, key=f'three-{side}-{i}',
                             projection=(x,h,sign*d), kind='screw'))
    tray = json.loads((ROOT/'vehicles/daytona-675r-2014/undertray.json').read_text('utf8'))
    if len(tray['fixings']) != 2:
        raise ValueError('Expected a forward and an aft fixing at the undertray joint')
    for i, point in enumerate(tray['fixings']):
        rows.append(dict(motion='both', side='C', key=f'both-C-{i}',
                         projection=tuple(point), kind='screw'))
    return rows


def check_seat_animation(tracks):
    """Compare both saved shape curves with the independent pad samples."""
    morph = tracks['morphs']
    key_data = bpy.data.objects['seat'].data.shape_keys
    anim = key_data.animation_data
    if getattr(anim.action, 'layers', None):
        curves = [f for layer in anim.action.layers for strip in layer.strips
                  if (bag := strip.channelbag(anim.action_slot)) for f in bag.fcurves]
    else:
        curves = list(anim.action.fcurves)
    frames = sum(c['count'] for phase in ('off', 'on') for c in tracks['phases'][phase])
    stride = tracks.get('stride', 3)
    for index, rest in enumerate(morph['rest']['seat']):
        block = key_data.key_blocks[index + 1]
        curve = next(f for f in curves if f.data_path == block.path_from_id("value"))
        previous, value, base = 1, rest, 0
        for phase in ('off', 'on'):
            for chapter in morph['phases'][phase]:
                for offset, changes in chapter['keys']:
                    target = changes['seat'][index]
                    if target == value:
                        continue
                    frame = base + chapter['start'] + offset
                    # An omitted sample holds the previous shape until the new key.
                    for f in range(previous, frame):
                        t = (f - previous) / (frame - previous) if frame - previous <= stride else 0
                        if abs(curve.evaluate(f) - (value + t * (target - value))) > .002:
                            raise ValueError(f'{block.name}: unexpected deformation at frame {f}')
                    previous, value = frame, target
            base += sum(c['count'] for c in tracks['phases'][phase])
        if value != rest or any(abs(curve.evaluate(f) - rest) > .002 for f in range(previous, frames + 1)):
            raise ValueError(f'{block.name}: pad not restored')
    print(f'SEAT_TRACK frames={frames} channels=2')


def _world_from_projection(point):
    x, h, d = point
    return Vector(((x - 260.0) * SCALE, -d * SCALE, (533.0 - h) * SCALE))


def _closest_world(obj, world_point, depsgraph):
    inverse = obj.matrix_world.inverted_safe()
    local = inverse @ world_point
    ok, local_point, _normal, _face = obj.closest_point_on_mesh(local, depsgraph=depsgraph)
    if not ok:
        return None
    return obj.matrix_world @ local_point


def _ray_object(obj, world_origin, world_direction, depsgraph, distance=5.0):
    inverse = obj.matrix_world.inverted_safe()
    local_origin = inverse @ world_origin
    local_direction = (inverse.to_3x3() @ world_direction).normalized()
    scale = max(abs(value) for value in obj.matrix_world.to_scale())
    hit, location, _normal, _face = obj.ray_cast(local_origin, local_direction,
                                                  distance=distance / max(scale, 1e-9))
    return (obj.matrix_world @ location) if hit else None


def _mesh_bvh(obj, depsgraph):
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.transform(obj.matrix_world)
        bm.normal_update()
        return BVHTree.FromBMesh(bm, epsilon=0.0), bm
    except Exception:
        bm.free()
        evaluated.to_mesh_clear()
        raise


def _shells(depsgraph):
    """Use the actual two exports. Coarser triangles can cut across a bend."""
    result = {}
    for key in ('upperR', 'upperL', 'lowerR', 'lowerL', 'backingR', 'backingL', 'ductR', 'ductL'):
        obj = bpy.data.objects[key]
        tree, bm = _mesh_bvh(obj, depsgraph)
        result['master/' + key] = tree
        bm.free()
        obj.evaluated_get(depsgraph).to_mesh_clear()
    # The browser instances one positive-Z shell on both sides. Blender's
    # glTF importer maps that direction to -Y. Do not save the audit scene.
    known = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/'public/cad/fairing.glb'))
    added = set(bpy.data.objects) - known
    try:
        depsgraph.update()
        for name in ('upper', 'lower', 'backing', 'duct'):
            obj, = [o for o in added if o.type == 'MESH' and o.name.partition('.')[0] == name]
            tree, bm = _mesh_bvh(obj, depsgraph)
            try:
                result['web/' + name + 'R'] = tree
                bm.transform(Matrix.Diagonal((1, -1, 1, 1)))
                result['web/' + name + 'L'] = BVHTree.FromBMesh(bm)
            finally:
                bm.free()
                obj.evaluated_get(depsgraph).to_mesh_clear()
    finally:
        for obj in added:
            bpy.data.objects.remove(obj, do_unlink=True)
        depsgraph.update()
    return result


def run():
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    track_path = ROOT / 'render/tracks.json'
    tracks = json.loads(track_path.read_text(encoding='utf-8')) if track_path.exists() else {'rest': {}}
    issues, checks = [], 0

    def issue(code, detail):
        issues.append((code, detail))
        print('REVIEW', code, detail)

    # Root positions are derived from the same projection formula used by the
    # browser model. This catches exporter drift, not correctness of the source.
    anchors = _anchors()
    # A declaration converted to data or a loop may no longer be captured
    # by the source reader. Reconcile each side-procedure well independently
    # with the keys actually exported. Other exterior guides use ex-* keys.
    expected = [row['key'] for row in anchors if row['kind'] != 'coupler']
    exported = {key[5:] for key in tracks['rest']
                if key.startswith('well-') and not key.startswith('well-ex-')}
    if len(set(expected)) != len(expected) or set(expected) != exported:
        issue('ANCHOR_COVERAGE', f'declarations={len(expected)} wells={len(exported)} '
              f'difference={sorted(set(expected) ^ exported)}')
    print(f'SIDE_FIXING_WELLS={len(exported)}')
    for anchor in anchors:
        obj = bpy.data.objects.get(anchor['key'])
        if obj is None:
            issue('MISSING_ANCHOR', anchor['key'])
            continue
        expected = _world_from_projection(anchor['projection'])
        actual = obj.matrix_world.translation
        error = (actual - expected).length * 1000
        checks += 1
        if error > ANCHOR_MM_TOL:
            issue('ANCHOR_TRANSFORM', f"{anchor['key']} error={error:.2f} mm; threshold {ANCHOR_MM_TOL:.2f} mm estimate")

        marker_key = 'well-' + anchor['key']
        marker_state = tracks.get('rest', {}).get(marker_key)
        if marker_state:
            x, h, d = anchor['projection']
            expected_track = ((x - 260.0) * SCALE * 1000,
                              (533.0 - h) * SCALE * 1000,
                              d * SCALE * 1000)
            marker_error = math.dist(marker_state[:3], expected_track)
            checks += 1
            if marker_error > HOLE_CENTER_MM_TOL:
                issue('HOLE_MARKER_CENTER', f"{anchor['key']} track center error={marker_error:.2f} mm; threshold {HOLE_CENTER_MM_TOL:.1f} mm estimate")

    # The two frame screws correspond to actual circular openings in the upper
    # and lower shell meshes. Check clear centre and material at a 9 mm radius.
    mounts = (
        ('upper', 'upper', 784.0, 379.0, 133.0),
        ('lower', 'lower', 682.0, 570.0, 130.05),
    )
    for panel_part, motion, x, h, d in mounts:
        for suffix, sign in (('R', -1.0), ('L', 1.0)):
            panel = bpy.data.objects.get(panel_part + suffix)
            screw = bpy.data.objects.get(f'two-{suffix}-0' if panel_part == 'upper' else f'two-{suffix}-1')
            flange = bpy.data.objects.get(f'{panel_part}{suffix}.frameFixingFlange.{panel_part}')
            if panel is None or screw is None:
                issue('MISSING_MOUNT', f'{panel_part}{suffix}')
                continue
            point = _world_from_projection((x, h, d * (1 if suffix == 'R' else -1)))
            direction = Vector((0, -sign, 0))  # start outboard, ray toward centreline
            origin = Vector((point.x, sign * 1.0, point.z))
            center_hit = _ray_object(panel, origin, direction, depsgraph)
            checks += 1
            if center_hit is not None:
                issue('HOLE_CENTER_OCCLUDED', f'{panel.name} frame opening center hit at {((center_hit-point).length*1000):.2f} mm from target')
            rim_hits = 0
            for i in range(12):
                angle = 2 * math.pi * i / 12
                sample = point + Vector((math.cos(angle) * HOLE_RIM_MM/1000, 0,
                                         math.sin(angle) * HOLE_RIM_MM/1000))
                hit = _ray_object(panel, Vector((sample.x, sign * 1.0, sample.z)), direction, depsgraph)
                rim_hits += hit is not None
            checks += 1
            if rim_hits < 9:
                issue('HOLE_RIM_MISSING', f'{panel.name}: only {rim_hits}/12 rays hit around nominal opening')

            closest = _closest_world(panel, screw.matrix_world.translation, depsgraph)
            if closest is None:
                issue('PANEL_CLOSEST_POINT', panel.name)
            else:
                distance_mm = (closest - screw.matrix_world.translation).length * 1000
                checks += 1
                if distance_mm > SCREW_STANDOFF_MM:
                    issue('SCREW_STANDOFF', f'{screw.name} to {panel.name} nearest surface={distance_mm:.2f} mm; review threshold {SCREW_STANDOFF_MM:.1f} mm estimate')
            if flange is not None:
                world = [flange.matrix_world @ Vector(corner) for corner in flange.bound_box]
                center = Vector((0.5*(min(v.x for v in world)+max(v.x for v in world)),
                                 0.5*(min(v.y for v in world)+max(v.y for v in world)),
                                 0.5*(min(v.z for v in world)+max(v.z for v in world))))
                planar_error = math.hypot(center.x-point.x, center.z-point.z) * 1000
                checks += 1
                if planar_error > HOLE_CENTER_MM_TOL:
                    issue('FLANGE_CENTER', f'{flange.name} projected offset={planar_error:.2f} mm; threshold {HOLE_CENTER_MM_TOL:.1f} mm estimate')

    # Compare the fitted panel and wheel meshes in their installed positions.
    # Triangle overlaps indicate a modelling problem, not OEM clearances.
    fork = 'Öhlins gold forks and axle hardware'
    pairs = ((fork, 'frontC'), (fork, 'frontWheel'),
             (fork, 'frontEarL'), (fork, 'frontEarR'),
             ('radUpperR', 'upperR'), ('radUpperL', 'upperL'),
             ('radLowerC', 'lowerR'), ('radLowerC', 'lowerL'),
             ('frontC', 'frontWheel'), ('frontEarL', 'frontWheel'), ('frontEarR', 'frontWheel'))
    for inner_name, shell_name in pairs:
        inner, shell = bpy.data.objects.get(inner_name), bpy.data.objects.get(shell_name)
        if not inner or not shell:
            issue('MISSING_PAIR', f'{inner_name} / {shell_name}')
            continue
        a, bm_a = _mesh_bvh(inner, depsgraph)
        b, bm_b = _mesh_bvh(shell, depsgraph)
        try:
            overlap = a.overlap(b)
            checks += 1
            if overlap:
                issue('PANEL_INTERSECTION', f'{inner_name} vs {shell_name}: {len(overlap)} triangle pairs (review candidate; thresholds are geometric only)')
        finally:
            bm_a.free()
            bm_b.free()
            inner.evaluated_get(depsgraph).to_mesh_clear()
            shell.evaluated_get(depsgraph).to_mesh_clear()

    # Validate the animated tracks, not a second, manually copied path.
    # Positions in tracks.json are Three.js millimetres (forward, up, right).
    # This is sampled triangle intersection against the fixed fairings only.
    shells = _shells(depsgraph)
    samples = 0
    for name in ('radUpperR', 'radUpperL', 'radLowerC'):
        obj = bpy.data.objects.get(name)
        if obj is None:
            issue('MISSING_INFILL', name)
            continue
        _, moving = _mesh_bvh(obj, depsgraph)
        previous = Vector((0,0,0))
        try:
            for phase in ('off','on'):
                steps = tracks.get('phases', {}).get(phase, [])
                key = 'radiator-infill-' + ('lower' if name=='radLowerC' else 'upper')
                path = [(frame, values[name]) for step in steps if step['id'] in (key,key+'-on')
                        for frame, values in step['keys'] if name in values and values[name][7]]
                if len(path) < 2:
                    issue('MISSING_INFILL_MOTION', name+' '+phase)
                for frame, values in path:
                    if values[3:7] != [0,0,0,1]:
                        issue('UNSUPPORTED_INFILL_ROTATION',name)
                        break
                    x, up, right = values[:3]
                    position = Vector((x, -right, up)) * .001
                    moving.transform(Matrix.Translation(position - previous))
                    previous = position
                    tree = BVHTree.FromBMesh(moving)
                    samples += 1
                    for shell_name, fixed in shells.items():
                        pairs = tree.overlap(fixed)
                        checks += 1
                        if pairs:
                            issue('INFILL_MOTION_INTERSECTION', f'{phase} {name} frame {frame}, {shell_name}: {len(pairs)} pairs')
        finally:
            moving.free()
            obj.evaluated_get(depsgraph).to_mesh_clear()
    print(f'INFILL_TRACK_SAMPLES={samples}')
    sys.path.insert(0, str(ROOT/'tools/blender'))
    from check_lugs import check_lugs
    checks += check_lugs(depsgraph, tracks, issue)
    check_seat_animation(tracks)
    print(f'FIT_CHECK checks={checks} review_items={len(issues)}')
    print('Thresholds: anchor 0.25 mm; hole/flange center 1.0 mm; screw stand-off 10.0 mm; infill triangle overlap count 0. These are model QA estimates, not OEM or service tolerances.')
    return issues


if __name__ == '__main__':
    result = run()
    if result:
        raise SystemExit(1)
