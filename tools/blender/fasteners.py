"""Estimated inner-face reinforcement around the two side-fairing frame screws.

The Service Manual (3856909, 16.28) confirms two fairing-to-frame fixings on
each side. Their exact molded reinforcements are not dimensioned in the manual
or verified on a loose OEM panel. This adds restrained annular pads around the
existing schematic holes only; it deliberately does not create studs, hooks,
frame grommets, indicator hardware, or wiring, which already exist elsewhere
in the master model.

Blender axes are X forward, Y rider-left, Z up. Input profile coordinates are
the project's side-view projection units (x, h, d) and map as
((x-260), -d, (533-h))*1.375/845. All dimensions below are visual estimates,
not manufacturing measurements.
"""

from math import cos, pi, sin
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"media"))
from panel_surface import lateral as _panel_depth, UNIT_M, THICKNESS_MM, FRAME_HOLE_RADIUS

import bmesh
import bpy
from mathutils import Vector


SCALE = UNIT_M
SHEET_MM = THICKNESS_MM  # estimated shell thickness used by fairings.py
OUTER_RADIUS_MM = 12.5  # estimated local molded reinforcement radius
INNER_RADIUS_MM = FRAME_HOLE_RADIUS * SCALE * 1000 + .6
PAD_DEPTH_MM = 1.5  # estimated proud height on the inner face
RING_SEGMENTS = 40

# These are the two existing frame-fixing hole centers in the side-view model.
# The upper hole is in the upper white shell; the lower hole is in the lower
# black belly panel. Their placement is schematic and must be checked on a bike.
MOUNTS = (
    ("upper", 784.0, 379.0, "upper frame screw"),
    ("lower", 682.0, 570.0, "lower frame screw"),
)


def _inner_frame(panel, x, h, side):
    """Return inner-face center and tangent frame for a modeled shell surface."""
    step = 0.25
    depth = _panel_depth(panel, x, h)
    ddx = (_panel_depth(panel, x + step, h) - _panel_depth(panel, x - step, h)) / (2.0 * step)
    ddh = (_panel_depth(panel, x, h + step) - _panel_depth(panel, x, h - step)) / (2.0 * step)

    center = Vector(((x - 260.0) * SCALE, -side * depth * SCALE, (533.0 - h) * SCALE))
    tangent_x = Vector((1.0, -side * ddx, 0.0)).normalized()
    tangent_h = Vector((0.0, -side * ddh, -1.0)).normalized()
    inward = tangent_x.cross(tangent_h).normalized() * side
    tangent_v = inward.cross(tangent_x).normalized()
    center += inward * (SHEET_MM / 1000)
    return center, tangent_x, tangent_v, inward


def _material():
    name = "Estimated fairing inner reinforcement"
    material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    material.diffuse_color = (0.075, 0.083, 0.095, 1.0)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.075, 0.083, 0.095, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.72
        bsdf.inputs["Metallic"].default_value = 0.0
    return material


def _annular_pad(name, center, tangent_x, tangent_v, inward, material):
    outer = OUTER_RADIUS_MM / 1000
    inner = INNER_RADIUS_MM / 1000
    depth = PAD_DEPTH_MM / 1000
    rings = ((outer, 0.0), (outer, depth), (inner, depth), (inner, 0.0))
    vertices = []
    for radius, offset in rings:
        base = center + inward * offset
        for i in range(RING_SEGMENTS):
            angle = 2.0 * pi * i / RING_SEGMENTS
            point = base + tangent_x * (radius * cos(angle)) + tangent_v * (radius * sin(angle))
            vertices.append(tuple(point))

    faces = []
    for ring in range(4):
        next_ring = (ring + 1) % 4
        for i in range(RING_SEGMENTS):
            j = (i + 1) % RING_SEGMENTS
            a, b = ring * RING_SEGMENTS + i, ring * RING_SEGMENTS + j
            c, d = next_ring * RING_SEGMENTS + j, next_ring * RING_SEGMENTS + i
            faces.append((a, b, c, d))

    mesh = bpy.data.meshes.new(name + " mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)
    obj["confidence"] = "estimated"
    obj["purpose"] = "schematic inner-face reinforcement around an existing frame screw hole"
    obj["dimensions_verified"] = False
    return obj


def enhance():
    """Add four estimated panel-side pads; return the objects created.

    Names begin with upperR./upperL. or lowerR./lowerL. so the importing model
    can move them with the corresponding fairing. The hole, screw, locating
    stud, hooks, frame-side rubber receiver, and harness remain separate master
    components and are not duplicated here.
    """
    material = _material()
    created = []
    for panel, x, h, label in MOUNTS:
        for side, suffix in ((1.0, "R"), (-1.0, "L")):
            name = f"{panel}{suffix}.frameFixingFlange.{label.split()[0]}"
            if bpy.data.objects.get(name):
                continue
            center, tangent_x, tangent_v, inward = _inner_frame(panel, x, h, side)
            created.append(_annular_pad(name, center, tangent_x, tangent_v, inward, material))
    return created


if __name__ == "__main__":
    objects = enhance()
    print("Estimated fairing reinforcement objects:", ", ".join(obj.name for obj in objects))
