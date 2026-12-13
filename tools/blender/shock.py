"""Estimated Öhlins TTX36-style rear suspension for Daytona 675R.

Reference basis: 2014 profile landmarks plus the Triumph 675 R rear-suspension
service-manual exploded view. Blender units are metres, X forward/Y rider-left/
Z up, rear axle origin. The service figure establishes the layout, not scale;
visible pixel anchors are approximate. Travel (133 mm) is not used as shock
length. Hidden dimensions, mounting stack and exact adjuster details are visual
estimates, not OEM manufacturing specifications.
"""
import math

import bpy
import bmesh
from mathutils import Vector

SCALE = 1.375 / 845.0


def _mat(name, color, metallic=0, roughness=.35):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*color, 1)
        bsdf.inputs['Metallic'].default_value = metallic
        bsdf.inputs['Roughness'].default_value = roughness
    return m


def _px(x): return (x-260)*SCALE
def _pz(h): return (533-h)*SCALE
def _pt(x, h, y=0): return Vector((_px(x), y, _pz(h)))


def _finish(name, collection, verts, faces, material, smooth=True):
    mesh = bpy.data.meshes.new(name + ' mesh')
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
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


def _cylinder(name, collection, start, end, radius, material, sides=32, radius_end=None):
    a, b = Vector(start), Vector(end)
    axis = (b-a).normalized()
    seed = Vector((0,1,0)) if abs(axis.y)<.9 else Vector((1,0,0))
    u = axis.cross(seed).normalized()
    v = axis.cross(u).normalized()
    verts, faces = [], []
    for center, r in ((a,radius),(b,radius if radius_end is None else radius_end)):
        for j in range(sides):
            t = 2*math.pi*j/sides
            verts.append(tuple(center+r*(u*math.cos(t)+v*math.sin(t))))
    for j in range(sides):
        k=(j+1)%sides
        faces.append((j,k,sides+k,sides+j))
    faces += [tuple(reversed(range(sides))),tuple(sides+j for j in range(sides))]
    return _finish(name,collection,verts,faces,material)


def _torus(name, collection, center, axis, major, minor, material, segments=64, sides=12):
    c=Vector(center); n=Vector(axis).normalized()
    seed=Vector((0,1,0)) if abs(n.y)<.9 else Vector((1,0,0))
    u=n.cross(seed).normalized(); v=n.cross(u).normalized()
    verts=[]; faces=[]
    for i in range(segments):
        a=2*math.pi*i/segments
        radial=u*math.cos(a)+v*math.sin(a)
        for j in range(sides):
            b=2*math.pi*j/sides
            verts.append(tuple(c+radial*(major+minor*math.cos(b))+n*(minor*math.sin(b))))
    for i in range(segments):
        for j in range(sides):
            faces.append((i*sides+j,((i+1)%segments)*sides+j,
                          ((i+1)%segments)*sides+(j+1)%sides,
                          i*sides+(j+1)%sides))
    return _finish(name,collection,verts,faces,material)


def _tube(name, collection, points, radius, material, sides=10):
    pts=[Vector(p) for p in points]
    verts=[]; faces=[]
    for i,p in enumerate(pts):
        tangent=(pts[min(i+1,len(pts)-1)]-pts[max(0,i-1)]).normalized()
        seed=Vector((0,1,0)) if abs(tangent.y)<.9 else Vector((1,0,0))
        u=tangent.cross(seed).normalized(); v=tangent.cross(u).normalized()
        r=radius[i] if isinstance(radius,(list,tuple)) else radius
        for j in range(sides):
            a=2*math.pi*j/sides
            verts.append(tuple(p+r*(u*math.cos(a)+v*math.sin(a))))
    for i in range(len(pts)-1):
        for j in range(sides):
            k=(j+1)%sides
            faces.append((i*sides+j,i*sides+k,(i+1)*sides+k,(i+1)*sides+j))
    faces += [tuple(reversed(range(sides))),tuple((len(pts)-1)*sides+j for j in range(sides))]
    return _finish(name,collection,verts,faces,material)


def enhance():
    scene=bpy.context.scene
    cname='Daytona 675R rear suspension detail'
    old=bpy.data.collections.get(cname)
    if old:
        for obj in list(old.objects): bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.collections.remove(old)
    collection=bpy.data.collections.new(cname)
    scene.collection.children.link(collection)

    black=_mat('Öhlins | black anodized body',(.025,.031,.038),.72,.24)
    steel=_mat('Öhlins | machined steel',(.42,.46,.49),.9,.2)
    chrome=_mat('Öhlins | polished piston rod',(.78,.80,.82),.94,.14)
    gold=_mat('Öhlins | spring gold',(.66,.43,.15),.78,.23)
    gold_dark=_mat('Öhlins | adjustment gold',(.45,.27,.075),.83,.24)
    rubber=_mat('Öhlins | bushing rubber',(.035,.039,.042),.12,.72)

    # Side-view installed geometry is mostly occluded by the frame. Approximate
    # pivot anchors: top under the red subframe, bottom near the swingarm pivot.
    upper=_pt(563,318,-.014)
    lower=_pt(588,480,-.018)
    axis=(lower-upper).normalized()
    length=(lower-upper).length
    def along(t): return upper.lerp(lower,t)

    # Upper clevis, bushing and transverse mounting shaft.
    _cylinder('rearSuspension.upper_bolt',collection,
              (upper.x,-.092,upper.z),(upper.x,.032,upper.z),.006,steel,20)
    _cylinder('rearSuspension.upper_bushing',collection,
              (upper.x,-.079,upper.z),(upper.x,.019,upper.z),.011,rubber,24)
    _torus('rearSuspension.upper_eyelet',collection,(upper.x,-.081,upper.z),(0,1,0),.010,.003,steel)
    # Twin clevis ears rise from the top yoke around the bushing.
    for y in (-.069,.003):
        _cylinder('rearSuspension.upper_clevis_boss',collection,
                  (upper.x,y,upper.z),(upper.x,y+.008,upper.z),.015,black,24)
    _cylinder('rearSuspension.upper_yoke',collection,
              along(-.045),along(.11),.020,steel,28,.017)

    # TTX36 cylinder body and threaded preload collar, all coaxial with stroke.
    body_a,body_b=along(.12),along(.74)
    _cylinder('rearSuspension.damper_body',collection,body_a,body_b,.015,black,40,.013)
    _cylinder('rearSuspension.body_cap',collection,along(.10),along(.17),.018,steel,36,.016)
    _cylinder('rearSuspension.preload_collar',collection,along(.70),along(.79),.020,gold_dark,40,.018)
    _cylinder('rearSuspension.lock_ring',collection,along(.78),along(.82),.019,gold,40,.018)
    # Polished piston rod and lower clevis/eyelet are separate from the spring.
    _cylinder('rearSuspension.piston_rod',collection,along(.73),along(.94),.0065,chrome,24,.006)
    _cylinder('rearSuspension.lower_yoke',collection,along(.91),along(1.02),.017,steel,28,.019)
    _cylinder('rearSuspension.lower_bushing',collection,
              (lower.x,-.080,lower.z),(lower.x,.035,lower.z),.011,rubber,24)
    _cylinder('rearSuspension.lower_bolt',collection,
              (lower.x,-.104,lower.z),(lower.x,.054,lower.z),.0065,steel,20)
    _torus('rearSuspension.lower_eyelet',collection,(lower.x,-.083,lower.z),(0,1,0),.011,.003,steel)
    # Side plates of the lower eye support, estimated where occluded in the photo.
    for y in (-.073,.006):
        _cylinder('rearSuspension.lower_ear',collection,
                  (lower.x,y,lower.z),(lower.x,y+.008,lower.z),.017,black,24)

    # Gold coil spring, eight turns in the visible central stroke.
    t0,t1=.23,.70
    turns=8.2
    steps=int(turns*32)
    spring_points=[]
    radial_u=axis.cross(Vector((0,1,0))).normalized()
    radial_v=axis.cross(radial_u).normalized()
    spring_radius=.023
    for i in range(steps+1):
        t=i/steps
        angle=t*turns*2*math.pi
        center=along(t0+(t1-t0)*t)
        spring_points.append(tuple(center+spring_radius*(radial_u*math.cos(angle)+radial_v*math.sin(angle))))
    _tube('rearSuspension.coil_spring',collection,spring_points,.0031,gold,8)
    # Spring seats, separated from the wire so the coil ends read as supported.
    for t in (t0-.012,t1+.012):
        _torus('rearSuspension.spring_seat',collection,along(t),axis,.020,.0028,steel,48,10)

    # Side-mounted piggyback reservoir: gold circular end is anchored at the
    # observed x≈510,h≈373 side-view landmark. Can axis is transverse Y.
    res=_pt(518,368,-.035)
    _cylinder('rearSuspension.reservoir_can',collection,
              (res.x,-.156,res.z),(res.x,-.037,res.z),.023,black,36)
    _cylinder('rearSuspension.reservoir_collar',collection,
              (res.x,-.158,res.z),(res.x,-.151,res.z),.024,steel,36)
    _cylinder('rearSuspension.reservoir_end_cap',collection,
              (res.x,-.164,res.z),(res.x,-.158,res.z),.022,gold,40)
    _torus('rearSuspension.reservoir_cap_rim',collection,
           (res.x,-.165,res.z),(0,1,0),.0195,.0022,gold_dark,48,10)
    _cylinder('rearSuspension.reservoir_adjuster',collection,
              (res.x,-.168,res.z),(res.x,-.164,res.z),.0045,steel,16)
    _cylinder('rearSuspension.reservoir_center',collection,
              (res.x,-.170,res.z),(res.x,-.168,res.z),.0018,gold_dark,12)
    # Small connecting neck and hose route back to the main shock head.
    _cylinder('rearSuspension.reservoir_neck',collection,
              _pt(524,374,-.112),_pt(537,365,-.112),.006,steel,20,.005)
    _tube('rearSuspension.reservoir_line',collection,
          [_pt(537,365,-.112),_pt(543,369,-.105),_pt(544,378,-.096)],
          .0028,black,10)

    _cylinder('rearSuspension.piggyback_bridge',collection,
              (res.x,-.044,res.z),along(.165),.014,black,28,.019)
    _cylinder('rearSuspension.clevis_support',collection,
              (upper.x,-.076,upper.z),_pt(584,336,-.13),.013,black,20,.016)
    # Compact top-side adjuster band/knob distinct from the remote can.
    _cylinder('rearSuspension.rebound_adjuster',collection,
              along(.12),along(.16),.019,gold,32,.018)
    _cylinder('rearSuspension.adjuster_head',collection,
              along(.10),along(.12),.010,black,24,.009)
    for i in range(8):
        angle=2*math.pi*i/8
        p=along(.145)+radial_u*(.018*math.cos(angle))+radial_v*(.018*math.sin(angle))
        _cylinder('rearSuspension.adjuster_notch',collection,
                  p-axis*.0015,p+axis*.0015,.0018,gold_dark,8)
    return collection
