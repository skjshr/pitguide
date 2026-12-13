"""Fine Daytona cockpit geometry for the assembled web model.

Coordinates are Blender metres: X forward, Y rider-left, Z up; rear axle is
the origin. The private registered profile is used only for projected X/Z
placement (registration.txt explicitly says it is silhouette QA, not metrology).
The 2014 product image and `.local/qa/rev4/pair.jpg` support the bilateral
clip-ons, grip/lever silhouettes and upper clamp arrangement. Small hardware,
switch layout and hose routing are modeled as restrained visual estimates.
"""
import math

import bpy
from fork_geometry import fork_point, AXIS, yoke_top, LIP_H, HALF_SPAN
from mathutils import Vector


def _mat(name, color, metallic=0.0, roughness=0.42):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    if p:
        p.inputs['Base Color'].default_value = (*color, 1)
        p.inputs['Metallic'].default_value = metallic
        p.inputs['Roughness'].default_value = roughness
    return m


def _cylinder(name, a, b, radius, material, vertices=16, radius2=None):
    a, b = Vector(a), Vector(b)
    d = b - a
    if d.length < 1e-6:
        return None
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius,
        radius2=radius if radius2 is None else radius2, depth=d.length,
        location=(a+b)*0.5)
    o = bpy.context.object
    o.name = name
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    o.data.materials.append(material)
    return o


def _sphere(name, location, scale, material, segments=16, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings,
                                         radius=1, location=location)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.data.materials.append(material)
    return o


def _box(name, location, scale, material, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    o = bpy.context.object
    o.name = name
    o.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(material)
    if bevel:
        mod = o.modifiers.new('Soft molded edges', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
    return o


def _tube(name, points, radius, material, resolution=3):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.resolution_u = 12
    cu.bevel_depth = radius
    cu.bevel_resolution = resolution
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(points)-1)
    for p, co in zip(sp.bezier_points, points):
        p.co = co
        p.handle_left_type = 'AUTO'
        p.handle_right_type = 'AUTO'
    ob = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(ob)
    cu.materials.append(material)
    return ob


def enhance():
    """Add bilateral clip-ons, controls, curved levers, hoses and fork caps."""
    black = _mat('Cockpit | satin black elastomer', (.011,.01,.011), .02, .62)
    dark = _mat('Cockpit | black anodized alloy', (.024,.022,.025), .68, .3)
    steel = _mat('Cockpit | brushed steel', (.43,.48,.52), .78, .27)
    gold = _mat('Cockpit | Öhlins gold cap', (.84,.42,.056), .76, .24)
    blue = _mat('Cockpit | adjuster blue', (.025,.53,.82), .72, .22)
    rubber = _mat('Cockpit | hose rubber', (.018,.023,.027), .02, .72)
    switch = _mat('Cockpit | switch charcoal', (.014,.013,.015), .08, .55)
    ivory = _mat('Cockpit | control markings', (.78,.81,.80), .08, .45)
    rubber_rib = _mat('Cockpit | grip microtexture', (.027,.028,.03), .01, .66)
    black_detail = _mat('Cockpit | switch and fastener detail', (.006,.007,.008), .24, .4)

    # Steering head / top yoke follows the registered profile's fork crown;
    upper=_box('Cockpit | upper triple clamp', yoke_top(0)-AXIS*.011, (.067,.204,.022),dark,.009)
    upper.rotation_euler=AXIS.to_track_quat('Z','Y').to_euler()
    _box('Cockpit | lower clamp visible bridge', (1.164,0,.482), (.082,.20,.018), dark, .006)
    _cylinder('Cockpit | steering stem nut', (1.103,0,.611), (1.103,0,.620), .016, steel, 12)
    _cylinder('Cockpit | stem nut center', (1.103,0,.620), (1.103,0,.623), .006, dark, 10)

    # Both fork caps: gold outer adjuster, blue center, concentric screws.
    for side, label in ((-1,'R'),(1,'L')):
        y=side*HALF_SPAN
        p=fork_point(LIP_H,side)
        normal=AXIS
        for label_part,a,b,r,m in [('fork cap',-.004,.006,.024,steel),
                                   ('cap seat',.005,.008,.022,dark),
                                   ('gold flange',.007,.015,.020,gold),
                                   ('gold adjuster rim',.014,.018,.013,gold),
                                   ('adjuster',.017,.022,.009,blue),
                                   ('adjuster centre',.022,.024,.0032,steel)]:
            _cylinder(f'Cockpit | {label} {label_part}',p+normal*a,p+normal*b,r,m,24)
        # Six shallow cap fasteners make the Öhlins crown read as machined
        # hardware while keeping the adjuster scale restrained.
        cap_center = p + normal*.010
        radial_x = Vector((-normal.z, 0, normal.x)).normalized()
        radial_y = Vector((0, 1, 0))
        for j in range(6):
            angle = 2*math.pi*j/6
            at = cap_center + radial_x*(.017*math.cos(angle)) + radial_y*(.017*math.sin(angle))
            _cylinder(f'Cockpit | {label} cap fastener {j+1}',
                      at+normal*.004, at+normal*.006, .0018, steel, 8)
        # Clamp pinch bolts sit at the outboard edges of the top bridge.
        _cylinder(f'Cockpit | {label} clamp bolt', (1.103,side*.078,.607),
                  (1.103,side*.091,.607), .0048, steel, 12)

        # Clip-on bar rises slightly toward the outer end, then carries grip.
        pivot = (1.116, side*.098, .603)
        bend = (1.124, side*.145, .6)
        grip_in = (1.12, side*.192, .585)
        grip_out = (1.07, side*.308, .529)
        _tube(f'Cockpit | {label} clip-on bar', [pivot,bend,grip_in], .0085, steel, 2)
        _cylinder(f'Cockpit | {label} grip sleeve', grip_in, grip_out, .017, black, 24, .015)
        # Fine raised grip bands and end cap, kept shallow for clean GLB shading.
        for i in range(16):
            t = (i+.5)/16
            center = Vector(grip_in).lerp(Vector(grip_out),t)
            _cylinder(f'Cockpit | {label} grip rib {i+1:02}',
                      center-(Vector(grip_out)-Vector(grip_in)).normalized()*.00075,
                      center+(Vector(grip_out)-Vector(grip_in)).normalized()*.00075,
                      .0177-t*.002,rubber_rib,24,.0174-t*.002)
        # Fine opposing helical relief breaks up the plain rubber cylinder.
        grip_axis = (Vector(grip_out)-Vector(grip_in)).normalized()
        groove_u = grip_axis.cross(Vector((1, 0, 0))).normalized()
        groove_v = grip_axis.cross(groove_u).normalized()
        for hand in (-1, 1):
            for k in range(8):
                pts=[]
                for j in range(5):
                    t=j/4
                    angle=2*math.pi*k/8 + hand*t*.68
                    radial=groove_u*math.cos(angle)+groove_v*math.sin(angle)
                    center=Vector(grip_in).lerp(Vector(grip_out),t)
                    pts.append(tuple(center+radial*.01735))
                _tube(f'Cockpit | {label} grip knurl {hand}_{k+1}',pts,.00055,switch,1)
        _cylinder(f'Cockpit | {label} bar-end', grip_out,
                  (grip_out[0]-.004, grip_out[1]+side*.010, grip_out[2]), .014, dark, 20, .010)

        end=Vector(grip_out)
        tip=(end-Vector(grip_in)).normalized()
        _cylinder(f'Cockpit | {label} bar end plug',end,end+tip*.018,.015,dark,32,.014)
        _cylinder(f'Cockpit | {label} bar end screw',end+tip*.017,end+tip*.019,.005,steel,12)
        _cylinder(f'Cockpit | {label} bar end socket',end+tip*.019,end+tip*.0196,.0026,black,6)
        _cylinder(f'Cockpit | {label} thumb flange',grip_in,Vector(grip_in)+tip*.005,.025,black,32,.022)
        # The switch pod is a compact stepped casting with a sloped lid and
        # distinct rocker/buttons; it should not read as a plain rectangular box.
        pod_center = (1.128, side*.18, .592)
        _box(f'Cockpit | {label} switch pod base', pod_center,
             (.043,.064,.041), dark, .011)
        _box(f'Cockpit | {label} switch pod lid',
             (pod_center[0]-.002,side*.18,pod_center[2]+.017),
             (.035,.052,.018), switch, .008)
        face_y = side*.214
        # Outer face controls sit in a shallow bezel. The white marks are
        # generic icon strokes, not a claim about the exact market switch map.
        _box(f'Cockpit | {label} switch bezel',
             (pod_center[0],side*.209,pod_center[2]+.002),
             (.029,.006,.027), black_detail, .004)
        _sphere(f'Cockpit | {label} upper rocker',
                (pod_center[0]-.001,face_y,pod_center[2]+.008),
                (.004,.009,.006), ivory, 12, 8)
        _box(f'Cockpit | {label} lower rocker',
             (pod_center[0]+.001,side*.216,pod_center[2]-.006),
             (.009,.006,.008), switch, .002)
        _cylinder(f'Cockpit | {label} mode button',
                  (pod_center[0]+.011,side*.214,pod_center[2]-.005),
                  (pod_center[0]+.014,side*.214,pod_center[2]-.005),
                  .0038, ivory, 12)
        # Lever pivot is a layered boss with a visible pin head and lock ring.
        pivot = (1.134,side*.174,.591)
        _cylinder(f'Cockpit | {label} lever pivot boss',
                  (pivot[0],side*.168,pivot[2]),(pivot[0],side*.178,pivot[2]),
                  .012, dark, 20)
        _cylinder(f'Cockpit | {label} lever pivot washer',
                  (pivot[0],side*.178,pivot[2]),(pivot[0],side*.181,pivot[2]),
                  .009, steel, 20)
        _cylinder(f'Cockpit | {label} lever pivot pin',
                  (pivot[0],side*.181,pivot[2]),(pivot[0],side*.184,pivot[2]),
                  .0055, black_detail, 12)
        _cylinder(f'Cockpit | {label} pivot socket',
                  (pivot[0],side*.184,pivot[2]),(pivot[0],side*.185,pivot[2]),
                  .0022, steel, 6)
        _box(f'Cockpit | {label} lever root',
             (1.142,side*.181,.591),(.022,.009,.014),steel,.004)
        # Clutch/brake lever sweeps forward from the pivot, then curls down.
        lever_pts = [(1.127,side*.178,.595),(1.171,side*.225,.585),
                     (1.185,side*.278,.556),(1.16,side*.322,.507),
                     (1.169,side*.343,.485)]
        _tube(f'Cockpit | {label} curved lever', lever_pts, .0048, steel, 3)
        _sphere(f'Cockpit | {label} lever ball', lever_pts[-1], (.008,.007,.008), steel)

        # Braided hydraulic hose/cable follows a relaxed loop toward the nose.
        # Routes are qualitative; tuck close to the clip-ons to avoid loose loops.
        _tube(f'Cockpit | {label} control hose',
              [(1.151,side*.163,.605),(1.173,side*.158,.619),
               (1.193,side*.139,.603),(1.196,side*.119,.566),
               (1.184,side*.104,.527),(1.162,side*.101,.492)], .0025, rubber, 3)
        # Hose collar and retaining clips stop the line looking disconnected.
        _cylinder(f'Cockpit | {label} hose ferrule',
                  (1.15,side*.16,.604),(1.157,side*.16,.608),.0048,steel,12)
        _cylinder(f'Cockpit | {label} hose clip',
                  (1.193,side*.122,.572),(1.199,side*.122,.572),.0042,dark,12)
        _tube(f'Cockpit | {label} switch loom',
              [(1.12,side*.19,.583),(1.104,side*.194,.548),
               (1.068,side*.158,.51),(.976,side*.093,.483)], .0034, black, 3)
        _cylinder(f'Cockpit | {label} banjo bolt', (1.15,side*.151,.605),
                  (1.15,side*.166,.605), .006, steel, 14)
        _cylinder(f'Cockpit | {label} banjo washer', (1.15,side*.166,.605),
                  (1.15,side*.169,.605), .009, dark, 16)
        _box(f'Cockpit | {label} master cylinder', (1.153,side*.16,.607),(.046,.06,.028), dark,.009)
        _box(f'Cockpit | {label} master cylinder lid',
             (1.153,side*.16,.623),(.038,.048,.006), black_detail,.003)
        _cylinder(f'Cockpit | {label} master cylinder lid screw',
                  (1.153,side*.16,.626),(1.153,side*.16,.628),.0027,steel,8)
        if side<0:
            _tube('Cockpit | reservoir link',[(1.15,-.153,.611),(1.161,-.156,.637),(1.169,-.119,.65)],.005,black)
            _cylinder('Cockpit | reservoir',(1.17,-.123,.647),(1.17,-.123,.686),.023,ivory,32)
            _cylinder('Cockpit | reservoir cap',(1.17,-.123,.686),(1.17,-.123,.694),.026,black,32)
            _cylinder('Cockpit | reservoir cap lip',(1.17,-.123,.693),(1.17,-.123,.696),.023,dark,32)
            _cylinder('Cockpit | reservoir cap screw',
                      (1.17,-.123,.696),(1.17,-.123,.698),.003,steel,8)

    # Steering-axis clamp fasteners, two per visible face.
    for side in (-1,1):
        for x in (1.075,1.131):
            _cylinder('Cockpit | yoke face bolt', (x,side*.076,.612),
                      (x,side*.081,.612), .0038, steel, 10)
