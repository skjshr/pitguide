"""Daytona stock low silencer, T2202081 visual references in docs/visual-evidence.md.
Right side only. Blender metres, X forward, Y rider-left, Z up. Profile points
are estimates from the registered image. Depths, joints, sections, outlet
direction, materials and hidden connections are illustrative.
"""
import math

import bpy
import bmesh
from mathutils import Vector


SCALE = 1.375 / 845.0  # approx px-to-m from registered wheelbase


def _mat(name, color, metallic, roughness):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*color, 1)
        bsdf.inputs['Metallic'].default_value = metallic
        bsdf.inputs['Roughness'].default_value = roughness
    return mat


def _px(x):
    return (x - 260.0) * SCALE


def _pz(h):
    return (533.0 - h) * SCALE


def _object_mesh(name, collection, vertices, faces, materials, face_mats=None):
    mesh = bpy.data.meshes.new(name + ' mesh')
    mesh.from_pydata(vertices, [], faces)
    for material in materials:
        mesh.materials.append(material)
    if face_mats:
        for polygon, index in zip(mesh.polygons, face_mats):
            polygon.material_index = index
            polygon.use_smooth = True
    mesh.validate(verbose=False, clean_customdata=False)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    mesh.set_sharp_from_angle(angle=math.radians(53))
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def _loft(name, collection, stations, materials, lateral=-.192, sides=40,
          material_for_segment=None):
    """Loft elliptical rings along (x,h) centerline, with Y as width axis.

    Each station is (x_px, h_px, profile_radius_px, lateral_radius_m).
    Segment material assignment is per quad band.
    """
    vertices, faces, mids = [], [], []
    centers = [Vector((_px(x), lateral, _pz(h))) for x, h, _, _ in stations]
    for si, (x, h, rpx, ry) in enumerate(stations):
        prev = centers[max(0, si - 1)]
        nxt = centers[min(len(centers) - 1, si + 1)]
        tangent = (nxt - prev).normalized()
        profile = Vector((-tangent.z, 0, tangent.x)).normalized()
        center = centers[si]
        rp = rpx * SCALE
        for j in range(sides):
            a = 2 * math.pi * j / sides
            p = center + profile * (rp * math.sin(a)) + Vector((0, ry * math.cos(a), 0))
            vertices.append(tuple(p))
    for si in range(len(stations) - 1):
        mi = material_for_segment(si) if material_for_segment else 0
        for j in range(sides):
            j1 = (j + 1) % sides
            faces.append((si*sides+j, si*sides+j1,
                          (si+1)*sides+j1, (si+1)*sides+j))
            mids.append(mi)
    faces.append(tuple(reversed(range(sides))))
    mids.append(0)
    base = (len(stations)-1)*sides
    faces.append(tuple(base+j for j in range(sides)))
    mids.append(0)
    return _object_mesh(name, collection, vertices, faces, materials, mids)


def _pipe(name, collection, points, radii_px, material, lateral=-.192, sides=20):
    stations = [(x, h, r, max(.003, r*SCALE*.86))
                for (x, h), r in zip(points, radii_px)]
    return _loft(name, collection, stations, [material], lateral, sides)


def _shield(collection, titanium, edge, dark, black):
    """Connect the registered shield sections directly to the rolled exit."""
    # Top, outer ridge, bottom (registered pixels), estimated half-depth in m.
    # The closely spaced stations are the transverse shield joint and its rim.
    sections = [
        ((367,457),(373,486),(348,513),.050),
        ((389,460),(405,495),(369,529),.055),
        ((391,461),(407,496),(371,530),.055),
        ((392,461),(408,496),(372,531),.054),
        ((394,462),(410,497),(374,532),.056),
        ((417,469),(431,504),(410,553),.060),
        ((429,476),(451,515),(450,574),.061),
        ((430,477),(452,515.5),(451,575),.060),
        ((431,478),(453,516),(452,576),.061),
        ((450,488),(475,526),(470,586),.056),
        ((487,512),(500,536),(489,581),.052),
        ((515,539),(524,550),(520,575),.048),
        ((548,561),(551,563),(549,569),.042),
        ((558,565),(560,567),(558,569),.038),
    ]
    # Rearward, outboard and rising at the angle of the photographed lip.
    # A dark recessed tube meets the rounded trapezoidal rolled edge. Joining
    # the rings here avoids a separate front cap obscuring the mouth.
    center = Vector((_px(348),-.186,_pz(483)))
    axis = Vector((-.812,-.50,.362)).normalized()
    up = Vector((axis.z,0,-axis.x)).normalized()
    outboard = up.cross(axis).normalized()
    n=64
    v, faces, mids = [], [], []
    def link(points, material):
        start=len(v)
        v.extend(points)
        if start:
            for j in range(n):
                p=start+j
                q=start+(j+1)%n
                faces.append((p-n,q-n,q,p))
                mids.append(material(j) if callable(material) else material)
    def power(a, b):
        return math.copysign(abs(a)**b,a)
    angles=[math.tau*j/n for j in range(n)]
    for depth, width, height, exponent, mat in [
        (-.068,.023,.023,1,3), (-.010,.023,.023,1,3),
        (-.009,.0234,.0234,1,2), (-.009,.0244,.0244,1,1),
        (-.023,.0244,.0244,1,2), (-.024,.027,.027,1,3),
        (-.014,.030,.036,.75,2), (-.003,.033,.041,.68,0),
        (-.0004,.035,.043,.65,1), (0,.037,.045,.66,1),
        (-.0015,.040,.046,.71,0),(-.004,.041,.046,.75,0)]:
        def point(a):
            z=power(math.cos(a),exponent)
            taper=1+(.145*z if exponent<1 else 0)
            return center + axis*depth + up*(z*height) + outboard*(width*power(math.sin(a),exponent)*taper)
        link([tuple(point(a)) for a in angles],mat)
    faces.append(tuple(reversed(range(n))))
    mids.append(3)
    for i,(top,fold,foot,half) in enumerate(sections):
        ring=[]
        for j,a in enumerate(angles):
            z=power(math.cos(a),1.07)
            end=top if z>0 else foot
            x,h=[a+(b-a)*abs(z) for a,b in zip(fold,end)]
            lateral=power(math.sin(a),.62)
            # Broad lower facet and long ridge. The hidden return is inferred.
            width=1-.34*max(0,-z)-.035*abs(z)
            ring.append((_px(x),-.186-half*lateral*width,_pz(h)))
        def finish(j):
            if i in (3,7): return 2
            if i in (2,4,8): return 1
            return 2 if 33<=j<=35 else 0
        link(ring,finish)
    faces.append(tuple(range(len(v)-n,len(v))))
    mids.append(0)
    return _object_mesh('exhaust.silencer',collection,v,faces,[titanium,edge,dark,black],mids)


def _shield_caps(collection, shield, edge, dark):
    """Place visible cap centres on the reconstructed surface, never in air."""
    bpy.context.view_layer.update()
    for i,(x,h,r) in enumerate(((378,522,2),(393,507,2),(400,482,2),(391,467,2),
                                (467,567,5),(456,500,4))):
        hit,point,normal,_=shield.ray_cast(Vector((_px(x),-.45,_pz(h))),Vector((0,1,0)))
        if not hit:
            raise ValueError(f'Heat shield seat off surface at {x}, {h}')
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=10,radius=r*SCALE,location=point)
        obj=bpy.context.object
        obj.rotation_euler=normal.to_track_quat('Z','Y').to_euler()
        obj.scale.z=.33
        obj.name=f'exhaust.shield_fixing_{i}'
        for col in list(obj.users_collection):
            col.objects.unlink(obj)
        collection.objects.link(obj)
        obj.data.materials.append(edge)
        obj.data.materials.append(dark)
        for face in obj.data.polygons:
            face.use_smooth=True
            face.material_index=int(face.center.z>.92*r*SCALE)


def enhance():
    """Add separately named exhaust meshes to the active scene."""
    scene = bpy.context.scene
    cname = 'Daytona 675R exhaust detail'
    old = bpy.data.collections.get(cname)
    if old:
        for obj in list(old.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(old)
    collection = bpy.data.collections.new(cname)
    scene.collection.children.link(collection)

    titanium = _mat('Exhaust | brushed titanium', (.59,.556,.51),.61,.34)
    titanium_light = _mat('Exhaust | polished edge', (.76,.725,.68),.79,.22)
    titanium_dark = _mat('Exhaust | seam and shadow', (.12, .13, .14), .84, .28)
    black = _mat('Exhaust | interior', (.005, .005, .006), .09, .73)
    steel = _mat('Exhaust | stainless pipe', (.34, .37, .39), .91, .21)
    clamp = _mat('Exhaust | mounting strap', (.12, .14, .15), .78, .29)

    shield = _shield(collection, titanium, titanium_light, titanium_dark, black)
    _shield_caps(collection, shield, titanium_light, titanium_dark)

    # T2202081 photos show a short, slightly rising connection neck into the
    # under-engine chamber. Only the visible transition is modeled here;
    # hidden pipe route and chamber interface are estimates, not measured.
    _pipe('exhaust.inlet_neck', collection,
          [(510,556),(535,564),(552,568)], [17,16,15], steel,lateral=-.151)
    _pipe('exhaust.collector', collection,
          [(552,568),(568,570),(584,566),(598,555),(607,543)],
          [15,15,14,13,12],steel,lateral=-.151)
    # A short hanger/support tongue is visible in detached photos. Its body
    # attachment point and orientation are not unambiguously shown, so stop
    # at the can-side tab and avoid inventing a frame hole or long free bracket.
    _pipe('exhaust.inlet_weld', collection,
          [(535,563),(540,566),(546,568)], [16,16,14], titanium_light,
          lateral=-.151,sides=32)
    _pipe('exhaust.hanger', collection,
          [(421,510),(426,516),(431,520)], [4.8,4.2,3.2], clamp,
          lateral=-.186, sides=16)
    return collection
