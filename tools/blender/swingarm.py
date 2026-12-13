"""Right-side swingarm, rearset and rear-brake detail for Daytona 675R.

Blender coordinates are metres: X forward, Y rider-left, Z up, rear axle at
origin. Side contours are traced from registered 2014 catalog imagery; hidden
wall thickness, inner casting and routing are visual estimates, not OEM CAD.
All returned objects are meshes named swingarm.*.
"""
import math

import bpy
import bmesh
from mathutils import Vector

SCALE = 1.375 / 845.0


def _material(name, color, metallic=0.0, roughness=.4):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*color, 1)
        bsdf.inputs['Metallic'].default_value = metallic
        bsdf.inputs['Roughness'].default_value = roughness
    return m


def _x(px): return (px - 260) * SCALE
def _z(h): return (533 - h) * SCALE


def _finish(name, collection, verts, faces, materials, indices=None, smooth=False):
    mesh = bpy.data.meshes.new(name + ' mesh')
    mesh.from_pydata(verts, [], faces)
    for mat in materials:
        mesh.materials.append(mat)
    if indices:
        for poly, idx in zip(mesh.polygons, indices):
            poly.material_index = idx
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    mesh.validate(verbose=False, clean_customdata=False)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def _extrude(name, collection, outline, y0, y1, material, bevel=0):
    """Extrude a projected X/h outline; side is rider-right (negative Y)."""
    ring = [(_x(x), _z(h)) for x, h in outline]
    n = len(ring)
    verts = [(x, y, z) for y in (y0, y1) for x, z in ring]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
    faces += [(i, (i+1)%n, (i+1)%n+n, i+n) for i in range(n)]
    obj = _finish(name, collection, verts, faces, [material], smooth=False)
    if bevel:
        mod = obj.modifiers.new('soft cast edges | estimated', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
        mod.profile = .5
        mod.limit_method = 'ANGLE'
        obj.modifiers.new('weighted corner normals', 'WEIGHTED_NORMAL')
        # Apply modifiers so downstream GLB consumers only receive stable mesh.
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        for m in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
        obj.select_set(False)
    return obj


def _frame_plate(name, collection, outer, inner, y0, y1, material, bevel=.0015):
    """Extruded cast bracket with a real open window, rather than a flat inset."""
    if len(outer) != len(inner):
        raise ValueError('frame plate loops must have matching vertices')
    n=len(outer);verts=[]
    for y in (y0,y1):
        verts.extend((_x(x),y,_z(h)) for x,h in outer)
        verts.extend((_x(x),y,_z(h)) for x,h in inner)
    ob,ib=0,n;of,inf=2*n,3*n
    faces=[]
    for i in range(n):
        j=(i+1)%n
        faces.extend(((ob+i,ob+j,ib+j,ib+i),
                      (of+i,inf+i,inf+j,of+j),
                      (ob+i,of+i,of+j,ob+j),
                      (ib+i,ib+j,inf+j,inf+i)))
    obj=_finish(name,collection,verts,faces,[material],smooth=False)
    if bevel:
        mod=obj.modifiers.new('rounded cast window edges','BEVEL')
        mod.width=bevel;mod.segments=3;mod.limit_method='ANGLE'
        obj.modifiers.new('weighted corner normals','WEIGHTED_NORMAL')
        bpy.context.view_layer.objects.active=obj;obj.select_set(True)
        for m in list(obj.modifiers):bpy.ops.object.modifier_apply(modifier=m.name)
        obj.select_set(False)
    return obj


def _tube(name, collection, points, radius, material, sides=12, lateral=None,
          smooth=True):
    """Circular tube through 3D meter points, including a gentle faceted bend."""
    pts = [Vector(p) for p in points]
    verts, faces = [], []
    for i, p in enumerate(pts):
        tangent = (pts[min(i+1, len(pts)-1)] - pts[max(0, i-1)]).normalized()
        seed = Vector((0, 1, 0)) if abs(tangent.y) < .90 else Vector((0, 0, 1))
        u = tangent.cross(seed).normalized()
        v = tangent.cross(u).normalized()
        r = radius[i] if isinstance(radius, (tuple, list)) else radius
        for j in range(sides):
            a = 2*math.pi*j/sides
            verts.append(tuple(p + r*(u*math.cos(a)+v*math.sin(a))))
    for i in range(len(pts)-1):
        for j in range(sides):
            k = (j+1)%sides
            faces.append((i*sides+j, i*sides+k, (i+1)*sides+k, (i+1)*sides+j))
    # Small end caps keep each generated feature self-contained.
    faces += [tuple(reversed(range(sides))),
              tuple((len(pts)-1)*sides+j for j in range(sides))]
    return _finish(name, collection, verts, faces, [material], smooth=smooth)


def _cylinder_y(name, collection, x, h, y0, y1, radius, material, sides=24):
    """Cylinder whose axis is lateral Y, centered at projected (x,h)."""
    cx, cz = _x(x), _z(h)
    verts = []
    for y in (y0, y1):
        for j in range(sides):
            a = 2*math.pi*j/sides
            verts.append((cx+radius*math.cos(a), y, cz+radius*math.sin(a)))
    faces = [tuple(reversed(range(sides))), tuple(range(sides, 2*sides))]
    faces += [(j, (j+1)%sides, (j+1)%sides+sides, j+sides) for j in range(sides)]
    return _finish(name, collection, verts, faces, [material], smooth=True)


def _cylinder_z(name, collection, x, h0, h1, y, radius, material, sides=24):
    """Vertical Z-axis cylinder at a projected side-view point."""
    cx = _x(x)
    z0, z1 = _z(h0), _z(h1)
    verts = []
    for z in (z0, z1):
        for j in range(sides):
            a = 2*math.pi*j/sides
            verts.append((cx+radius*math.cos(a), y+radius*math.sin(a), z))
    faces = [tuple(reversed(range(sides))), tuple(range(sides,2*sides))]
    faces += [(j,(j+1)%sides,(j+1)%sides+sides,j+sides) for j in range(sides)]
    return _finish(name, collection, verts, faces, [material], smooth=True)


def enhance():
    scene = bpy.context.scene
    cname = 'Daytona 675R swingarm and rear controls'
    old = bpy.data.collections.get(cname)
    if old:
        for obj in list(old.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(old)
    collection = bpy.data.collections.new(cname)
    scene.collection.children.link(collection)

    # The right arm reads as a dark satin graphite casting in the registered
    # profile. Keep enough metallic response for broad soft highlights without
    # turning the side face into a bright silver truss.
    casting = _material('Swingarm | satin cast graphite', (.034,.038,.045),.58,.40)
    edge = _material('Swingarm | cast highlight', (.070,.078,.091),.66,.34)
    black = _material('Rear brake | graphite', (.021,.020,.024),.58,.44)
    steel = _material('Rear controls | stainless steel', (.27, .30, .32), .86, .27)
    bright = _material('Rear controls | polished edges', (.54, .57, .59), .9, .20)
    rubber = _material('Footrest | black rubber', (.025, .03, .032), .05, .82)
    hose = _material('Rear brake hose | black rubber', (.025, .029, .031), .08, .68)
    reservoir_mat = _material('Brake reservoir | translucent smoke', (.43, .48, .49), .16, .26)
    gold = _material('Rear adjuster | anodized gold', (.63, .43, .17), .78, .24)
    rearset_black = _material('Rearset carrier | satin graphite', (.035,.039,.046),.62,.34)
    heel_guard_white = _material('Rearset heel guard | light alloy', (.64,.66,.68),.68,.30)

    # One continuous, thick side casting replaces the separated upper/lower
    # rails. The trace follows the visible upper silhouette from the registered
    # profile. It stops short of the axle center, leaving the block/cap exposed;
    # depth and the hidden inner wall are estimated, not measured.
    _extrude('swingarm.cast_shell', collection,
             [(268,507),(284,492),(312,474),(345,453),(379,436),(411,421),
              (441,410),(468,407),(489,412),(511,425),(529,445),(551,461),
              (572,469),(585,477),(577,484),(549,481),(518,472),(487,464),
              (456,461),(426,466),(395,480),(362,498),(330,519),(304,539),
              (286,549),(273,551),(264,544),(267,528)],
             -.106, -.066, casting, bevel=.006)
    # Shallow, cast-in reliefs follow the arm's bent face. Their restrained
    # contrast gives the surface a continuous highlight instead of two bright
    # tube rails and a large empty gap.
    _tube('swingarm.cast_relief_upper', collection,
          [(_x(286),-.108,_z(489)),(_x(332),-.109,_z(464)),
           (_x(382),-.109,_z(439)),(_x(431),-.108,_z(420)),
           (_x(473),-.107,_z(419)),(_x(512),-.106,_z(436))],
          .0024, edge, sides=12)
    _tube('swingarm.cast_relief_lower', collection,
          [(_x(295),-.108,_z(540)),(_x(337),-.109,_z(514)),
           (_x(382),-.109,_z(489)),(_x(423),-.108,_z(475)),
           (_x(459),-.107,_z(470)),(_x(498),-.106,_z(477))],
          .0018, edge, sides=12)

    # Rear axle block, adjuster slot, axle end and lock hardware.
    _extrude('swingarm.axle_block', collection,
             [(235,510),(267,504),(281,519),(278,548),(260,558),(238,547)],
             -.132,-.098,edge,bevel=.002)
    _extrude('swingarm.adjuster_plate', collection,
             [(238,519),(273,514),(274,537),(240,543)],-.140,-.132,black,bevel=.001)
    _cylinder_y('swingarm.axle_cap', collection, 260, 533, -.151, -.118, .024, steel)
    _cylinder_y('swingarm.axle_center', collection, 260, 533, -.154, -.151, .010, black)
    _cylinder_y('swingarm.adjuster_bolt', collection, 269, 527, -.151, -.143, .007, gold, 12)

    # Inner crossmember and tapered gusset are intentionally shallow to avoid
    # covering the rim, chain run or rear rotor in the assembled view.
    _extrude('swingarm.inner_gusset', collection,
             [(291,505),(384,444),(432,425),(465,427),(426,450),(344,511)],
             -.058,-.035,black,bevel=.0015)

    # Right rider rearset. The profile supports the rider peg center near
    # (500,491) and the light triangular guard around x=467..535,h=455..485.
    # Replace the open cage-like ring and twin exposed stays with one visibly
    # thick carrier plate that reaches its frame-side mounting point. Projection
    # is photograph-based; thickness, bends and Y offsets remain estimates.
    _extrude('swingarm.rearset_carrier', collection,
             [(489,454),(504,447),(527,447),(549,455),(568,463),
              (597,461),(599,469),(574,477),(555,480),(538,488),
              (518,494),(501,490),(490,479),(485,466)],
             -.160,-.143,rearset_black,bevel=.0025)
    # A raised mounting boss and fastener distinguish the carrier-to-frame
    # attachment from the brake pedal linkage below it.
    _cylinder_y('swingarm.rearset_frame_mount', collection,
                597,467,-.176,-.158,.012,edge,20)
    _cylinder_y('swingarm.rearset_frame_bolt', collection,
                597,467,-.182,-.176,.0055,bright,16)
    # The alloy heel guard is a thin outer plate, not a thick block or a window
    # frame. Its visible silhouette follows the registered side photograph.
    _extrude('swingarm.right_heel_guard', collection,
             [(467,459),(485,452),(509,455),(532,467),(535,474),
              (523,482),(510,478),(495,470),(480,467)],
             -.176,-.171,heel_guard_white,bevel=.0012)
    # Illustrative guard fasteners: their count/positions are estimates from the
    # oblique views, not confirmed service dimensions.
    for x,h,r in ((494,461,.0045),(522,474,.0045)):
        _cylinder_y('swingarm.guard_boss', collection,
                    x,h,-.171,-.159,r*1.34,rearset_black,24)
        _cylinder_y('swingarm.rearset_fastener', collection,
                    x,h,-.181,-.176,r,bright,16)
    # Rider peg stays at the clearly visible profile datum. The stalk begins at
    # the carrier edge and the rubberized peg projects outward from the plate.
    _tube('swingarm.footpeg_stalk', collection,
          [(_x(506),-.158,_z(489)),(_x(500),-.198,_z(491))], .0065, steel, 16)
    _cylinder_y('swingarm.footpeg', collection, 500, 491, -.252,-.198,.014,rubber,24)
    for j in range(6):
        y0 = -.251 + j*.007
        _cylinder_y('swingarm.footpeg_ridge', collection, 500, 491,
                    y0,y0+.0027,.0146,black,20)

    # Passenger footrests sit below the red subframe on separate dark holders.
    # Dealer right/left/rear obliques show the holders, folding pivots and short
    # alloy pegs, but do not establish exact pivot coordinates or bracket depth.
    # This is deliberately a paired estimate; it is not a measured OEM drawing.
    for side, s in (('R', -1), ('L', 1)):
        y_outer = -.139 if s < 0 else .105
        y_inner = -.105 if s < 0 else .139
        y_hinge0 = -.158 if s < 0 else .119
        y_hinge1 = -.137 if s < 0 else .158
        y_peg0 = -.204 if s < 0 else .156
        y_peg1 = -.158 if s < 0 else .204
        y_pin0 = -.164 if s < 0 else .158
        y_pin1 = -.158 if s < 0 else .164
        # Dark, compact hanger attached under the red subframe; the open center
        # suggests the folded support without inventing a through-hole location.
        _frame_plate(f'swingarm.pillion_holder_{side}', collection,
             [(414,438),(441,437),(458,447),(464,461),(459,478),
              (448,488),(432,482),(421,467)],
             [(423,446),(441,446),(451,452),(456,462),(452,473),
              (446,479),(436,474),(428,463)],
             y_outer,y_inner,rearset_black,bevel=.0015)
        # Short support leg and hinge barrel meet the holder face.
        _tube(f'swingarm.pillion_support_{side}', collection,
              [(_x(452), (y_outer+y_inner)/2, _z(446)),
               (_x(443), (y_outer+y_inner)/2, _z(460)),
               (_x(439), (y_outer+y_inner)/2, _z(474))],
              [.0048,.0043,.004], steel, 12)
        _cylinder_y(f'swingarm.pillion_hinge_{side}', collection,
                    439,474,y_hinge0,y_hinge1,.010,edge,20)
        _cylinder_y(f'swingarm.pillion_hinge_pin_{side}', collection,
                    439,474,y_pin0,y_pin1,.0048,bright,16)
        # OEM peg body is represented as a compact folding metal footrest with
        # a dark grip strip. It is kept distinct from the rider's main peg.
        _cylinder_y(f'swingarm.pillion_peg_{side}', collection,
                    422,485,y_peg0,y_peg1,.0095,steel,20)
        _cylinder_y(f'swingarm.pillion_grip_{side}', collection,
                    422,485,(y_peg0+y_peg1)/2-.006,
                    (y_peg0+y_peg1)/2+.006,.008,rubber,20)

    # Rear brake caliper is a shaped casting around the right rotor face.
    # Its exact make and hidden piston layout are not established by the photo.
    _extrude('swingarm.rear_caliper', collection,
             [(232,461),(244,454),(260,456),(275,465),(282,478),(278,491),
              (266,498),(251,495),(240,486),(232,475)],-.132,-.102,black,bevel=.0015)
    _extrude('swingarm.rear_caliper_bridge', collection,
             [(239,466),(247,460),(261,462),(271,470),(273,481),(265,488),
              (252,488),(243,481)],-.137,-.133,casting,bevel=.001)
    for x,h in ((239,468),(273,485)):
        _cylinder_y('swingarm.caliper_mount', collection, x,h,-.146,-.132,.0055,bright,16)
    # Subtle unbranded inspection/fastener detail; no unsupported logo.
    _cylinder_y('swingarm.caliper_bleeder', collection, 270, 462, -.143,-.132,.0038,steel,12)

    # Brake pedal, toe pad, master cylinder and reservoir near the rearset.
    _tube('swingarm.brake_pedal', collection,
          [(_x(539),-.183,_z(477)),(_x(557),-.184,_z(484)),
           (_x(577),-.185,_z(501)),(_x(601),-.184,_z(502))],
          [.0045,.004,.0035,.0035], steel, 12)
    _cylinder_y('swingarm.brake_pedal_pivot', collection, 539,477,-.194,-.143,.010,black,20)
    _cylinder_y('swingarm.brake_pedal_pivot_cap', collection, 539,477,-.197,-.194,.006,bright,16)
    _cylinder_y('swingarm.brake_toe_pad', collection, 603,502,-.205,-.184,.008,rubber,18)
    _tube('swingarm.master_cylinder', collection,
          [(_x(544),-.13,_z(477)),(_x(561),-.13,_z(466)),
           (_x(575),-.13,_z(457))], [.006,.005,.004], steel, 16)
    # Compact translucent bottle and dark cap. The short feed hose terminates
    # at the relocated master-cylinder body instead of hanging at the old peg.
    _cylinder_z('swingarm.reservoir_body', collection, 568, 420, 440, -.138,.010,reservoir_mat,24)
    _cylinder_z('swingarm.reservoir_cap', collection, 568, 418, 421, -.138,.008,black,20)
    _tube('swingarm.reservoir_hose', collection,
          [(_x(568),-.132,_z(440)),(_x(561),-.137,_z(466)),
           (_x(544),-.14,_z(477))], .0025, hose, 10)

    # Flexible brake line runs along the outer swingarm and descends to caliper.
    _tube('swingarm.brake_hose', collection,
          [(_x(575),-.148,_z(457)),(_x(531),-.150,_z(434)),
           (_x(489),-.148,_z(423)),(_x(438),-.147,_z(435)),
           (_x(372),-.145,_z(451)),(_x(318),-.144,_z(462)),
           (_x(282),-.143,_z(467)),
           (_x(268),-.142,_z(467))],
          [.0026,.0025,.0024,.0024,.0026,.003,.003,.003], hose, sides=10)
    # Small hose retaining clips along exposed arm edge.
    for x,h in ((420,430),(350,450),(300,461)):
        _tube('swingarm.hose_clip', collection,
              [(_x(x-3),-.147,_z(h-2)),(_x(x),-.151,_z(h)),(_x(x+3),-.147,_z(h+1))],
              .002, bright, sides=8)
    return collection
