"""Add fine running-gear geometry to the Daytona scene.

Coordinates are Blender metres: X forward, Y rider-left, Z up; rear axle is
the origin. Geometry supplements the existing wheel/frame meshes. Dimensions
not explicitly supported by the handbook/reference images are visual estimates.
"""
import math

import bpy
from disc import drilled
from fork_geometry import fork_point, AXIS, yoke_top, LIP_H, HALF_SPAN
import bmesh
from mathutils import Vector


def _material(name, color, metallic=0.0, roughness=0.5):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    if shader:
        shader.inputs['Base Color'].default_value = (*color, 1.0)
        shader.inputs['Metallic'].default_value = metallic
        shader.inputs['Roughness'].default_value = roughness
    return mat


class _Mesh:
    """Small context-free mesh builder with material-indexed faces."""
    def __init__(self, name, collection, materials):
        self.name = name
        self.collection = collection
        self.materials = materials
        self.vertices = []
        self.faces = []
        self.material_ids = []

    def _face(self, indices, material):
        self.faces.append(tuple(indices))
        self.material_ids.append(self.materials.index(material))

    def box(self, center, size, material):
        cx, cy, cz = center
        sx, sy, sz = (v * 0.5 for v in size)
        base = len(self.vertices)
        self.vertices.extend([
            (cx-sx, cy-sy, cz-sz), (cx+sx, cy-sy, cz-sz),
            (cx+sx, cy+sy, cz-sz), (cx-sx, cy+sy, cz-sz),
            (cx-sx, cy-sy, cz+sz), (cx+sx, cy-sy, cz+sz),
            (cx+sx, cy+sy, cz+sz), (cx-sx, cy+sy, cz+sz),
        ])
        for face in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
                     (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            self._face([base + i for i in face], material)

    def polygon_xh(self, points, y0, y1, material):
        """Extrude a convex handbook-projection outline along lateral Y."""
        ring = [((x - 260.0) * (1.375/845.0), (533.0 - h) * (1.375/845.0)) for x, h in points]
        cx = sum(p[0] for p in ring) / len(ring)
        cz = sum(p[1] for p in ring) / len(ring)
        n = len(ring)
        base = len(self.vertices)
        for y in (y0, y1):
            self.vertices.extend((x, y, z) for x, z in ring)
            self.vertices.append((cx, y, cz))
        c0, c1 = base+n, base+2*n+1
        for i in range(n):
            j = (i+1) % n
            self._face((c0, base+i, base+j), material)
            self._face((c1, base+n+j, base+n+i), material)
            self._face((base+i, base+n+i, base+n+j, base+j), material)

    def cylinder(self, start, end, radius, material, segments=24, radius_end=None):
        a, b = Vector(start), Vector(end)
        axis = (b - a).normalized()
        seed = Vector((0, 0, 1)) if abs(axis.z) < 0.92 else Vector((1, 0, 0))
        u = axis.cross(seed).normalized()
        v = axis.cross(u).normalized()
        n = segments
        base = len(self.vertices)
        for center, r in ((a, radius), (b, radius if radius_end is None else radius_end)):
            self.vertices.extend(tuple(center + r * (u * math.cos(2*math.pi*i/n) + v * math.sin(2*math.pi*i/n))) for i in range(n))
        for i in range(n):
            j = (i + 1) % n
            self._face((base+i, base+j, base+n+j, base+n+i), material)
        self._face((base + i for i in reversed(range(n))), material)
        self._face((base+n+i for i in range(n)), material)

    def annulus(self, center, axis, inner, outer, depth, material, segments=72):
        c = Vector(center)
        normal = Vector(axis).normalized()
        seed = Vector((0, 0, 1)) if abs(normal.z) < 0.92 else Vector((1, 0, 0))
        u = normal.cross(seed).normalized()
        v = normal.cross(u).normalized()
        base = len(self.vertices)
        for offset, radius in ((-depth/2, outer), (depth/2, outer),
                               (-depth/2, inner), (depth/2, inner)):
            for i in range(segments):
                theta = 2 * math.pi * i / segments
                self.vertices.append(tuple(c + normal*offset + radius*(u*math.cos(theta)+v*math.sin(theta))))
        for i in range(segments):
            j = (i + 1) % segments
            # Two planar ring faces plus inside/outside walls.
            self._face((base+i, base+j, base+2*segments+j, base+2*segments+i), material)
            self._face((base+segments+i, base+3*segments+i, base+3*segments+j, base+segments+j), material)
            self._face((base+i, base+segments+i, base+segments+j, base+j), material)
            self._face((base+2*segments+i, base+2*segments+j, base+3*segments+j, base+3*segments+i), material)

    def torus_y(self, center, major, minor, material, major_segments=96, minor_segments=8):
        cx, cy, cz = center
        base = len(self.vertices)
        for i in range(major_segments):
            theta = 2 * math.pi * i / major_segments
            for j in range(minor_segments):
                phi = 2 * math.pi * j / minor_segments
                radial = major + minor * math.cos(phi)
                self.vertices.append((cx + radial*math.cos(theta), cy + minor*math.sin(phi), cz + radial*math.sin(theta)))
        for i in range(major_segments):
            ii = (i + 1) % major_segments
            for j in range(minor_segments):
                jj = (j + 1) % minor_segments
                self._face((base+i*minor_segments+j, base+ii*minor_segments+j,
                            base+ii*minor_segments+jj, base+i*minor_segments+jj), material)

    def wheel_tire(self, x, outer_radius, half_width, material, segments=128):
        # Convex cross-section follows the black road tire and rounded shoulders.
        profile = [(-half_width, outer_radius-.085), (-half_width*.94, outer_radius-.060),
                   (-half_width*.78, outer_radius-.025), (-half_width*.48, outer_radius-.006),
                   (0, outer_radius), (half_width*.48, outer_radius-.006),
                   (half_width*.78, outer_radius-.025), (half_width*.94, outer_radius-.060),
                   (half_width, outer_radius-.085), (half_width, outer_radius-.118),
                   (-half_width, outer_radius-.118)]
        base = len(self.vertices)
        for y, radius in profile:
            for i in range(segments):
                theta = 2 * math.pi * i / segments
                self.vertices.append((x + radius*math.cos(theta), y, radius*math.sin(theta)))
        for row in range(len(profile)):
            nxt = (row + 1) % len(profile)
            for i in range(segments):
                j = (i + 1) % segments
                self._face((base+row*segments+i, base+row*segments+j,
                            base+nxt*segments+j, base+nxt*segments+i), material)

    def spoke(self, x, z, angle, y0, y1, material, radius=0.235):
        # Broad split Y branch in the cast wheel, based on the visible five-arm
        # pattern. Polygons are intentionally simple and remain inside the rim.
        outline = [(0.038, -.105), (.079, -.082), (.145, -.185), (radius, -.128),
                   (radius, -.061), (.145, -.035), (radius, .061), (radius, .128),
                   (.145, .185), (.079, .082), (.038, .105)]
        c, s = math.cos(angle), math.sin(angle)
        points = [(x+r*math.cos(angle+a), z+r*math.sin(angle+a)) for r, a in outline]
        n = len(points)
        base = len(self.vertices)
        self.vertices.extend((px, y, pz) for y in (y0, y1) for px, pz in points)
        self._face(tuple(base+i for i in range(n)), material)
        self._face(tuple(base+n+i for i in reversed(range(n))), material)
        for i in range(n):
            j = (i+1) % n
            self._face((base+i, base+j, base+n+j, base+n+i), material)

    def finish(self):
        if not self.faces:
            return None
        mesh = bpy.data.meshes.new(self.name + ' mesh')
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.materials.clear()
        for material in self.materials:
            mesh.materials.append(material)
        for poly, mat_id in zip(mesh.polygons, self.material_ids):
            poly.material_index = mat_id
            poly.use_smooth = True
        mesh.validate(verbose=False, clean_customdata=False)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        # A disc needs a flat braking face. Unsplit rim normals give it
        # the silhouette of a rounded pipe in reflections.
        mesh.set_sharp_from_angle(angle=math.radians(42))
        obj = bpy.data.objects.new(self.name, mesh)
        self.collection.objects.link(obj)
        return obj


def fork_badge(mesh, side, enamel, letters):
    """Estimated curved identification patch; only the right profile is traced."""
    centre = fork_point(501, side)
    normal = Vector((0, side, 0))
    tangent = AXIS.cross(normal)
    # Local horizontal goes towards screen right when seen from outside.
    def patch(x0, x1, y0, y1, radius, material):
        segments = max(1, math.ceil((x1-x0)/2))
        base = len(mesh.vertices)
        for j in range(segments+1):
            a = (x0+(x1-x0)*j/segments)/29
            surface = centre + (normal*math.cos(a)+tangent*math.sin(a))*radius*.001
            for y in [y0,y1]:
                mesh.vertices.append(tuple(surface+AXIS*(y*.001)))
        for j in range(segments):
            i = base + j*2
            mesh._face((i,i+2,i+3,i+1),material)

    patch(-20,20,-9.3,9.3,29.16,letters)
    patch(-19.4,19.4,-8.7,8.7,29.29,enamel)
    # Use Blender's own font and bend its tessellated outline around each
    # foot separately. Only the placement, not the typeface, is referenced.
    font = bpy.data.curves.new('Fork foot legend', 'FONT')
    font.body='ÖHLINS'
    font.align_x='CENTER'
    font.align_y='CENTER'
    font.offset=.011
    font.resolution_u=5
    label=bpy.data.objects.new('Fork foot legend',font)
    mesh.collection.objects.link(label)
    try:
        obj=label.evaluated_get(bpy.context.evaluated_depsgraph_get())
        text=obj.to_mesh()
        text.calc_loop_triangles()
        xs,ys=zip(*[(v.co.x,v.co.y) for v in text.vertices])
        base=len(mesh.vertices)
        for v in text.vertices:
            x=(v.co.x-min(xs))/(max(xs)-min(xs))-.5
            y=(v.co.y-min(ys))/(max(ys)-min(ys))-.5
            a=x*33/29
            p=centre+(normal*math.cos(a)+tangent*math.sin(a))*.02955
            mesh.vertices.append(tuple(p+AXIS*(y*.012)))
        for tri in text.loop_triangles:
            mesh._face([base+i for i in tri.vertices],letters)
        obj.to_mesh_clear()
    finally:
        bpy.data.objects.remove(label,do_unlink=True)
        bpy.data.curves.remove(font)


def enhance():
    """Add wheel, brake and fork details to the active Daytona scene.

    The existing `frontWheel`, `rearWheel`, `frontSuspension` and `swingarm`
    meshes are left intact. The additions are grouped in their own collection
    so a parent exporter can include, inspect or selectively hide them.
    """
    scene = bpy.context.scene
    name = 'Daytona 675R running gear details'
    old = bpy.data.collections.get(name)
    if old:
        for obj in list(old.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(old)
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)

    tire = _material('Road tire | satin black', (0.018, 0.021, 0.024), 0.0, 0.9)
    groove = _material('Tire tread recess', (0.009, 0.011, 0.013), 0.0, 0.96)
    wheel = _material('Cast wheel | black', (0.025, 0.029, 0.035), 0.72, 0.34)
    wheel_edge = _material('Rim edge | graphite', (0.13, 0.15, 0.17), 0.78, 0.28)
    steel = _material('Brake rotor | stainless', (0.48, 0.51, 0.53), 0.88, 0.3)
    dark_steel = _material('Brake carrier | dark alloy', (0.11, 0.13, 0.15), 0.76, 0.35)
    gold = _material('Öhlins fork | anodized gold', (.988, .55, .087), .48, .27)
    gold_edge = _material('Fork adjuster | satin brass', (0.72, 0.52, 0.24), 0.82, 0.22)
    chrome = _material('Fork stanchion | hard chrome', (0.58, 0.62, 0.65), 0.9, 0.2)
    caliper = _material('Brembo caliper | aluminium', (0.58, 0.59, 0.59), 0.72, 0.29)
    caliper_dark = _material('Caliper joint | charcoal', (0.08, 0.09, 0.10), 0.58, 0.4)
    red = _material('Brake detail | red', (0.48, 0.015, 0.025), 0.3, 0.32)
    bolt = _material('Axle and rotor fasteners | steel', (0.32, 0.35, 0.37), 0.86, 0.27)

    # Wheel centres use the shared rear-axle origin and 1375 mm wheelbase.
    front_x, rear_x = 1.375, 0.0
    front_r, rear_r = 0.303, 0.313
    front_half, rear_half = 0.060, 0.090

    # Tread and wheel profiles are generated as one assembly by road_wheels.py.
    # Front twin drilled rotors, carrier bobbins, hub ends and radial calipers.
    front_brakes = _Mesh('Front twin discs and cast Brembo calipers', collection,
                         [steel, dark_steel, bolt, caliper, caliper_dark, red])
    for side in (-1, 1):  # Blender Y positive is rider-left.
        face_y = side * 0.067
        drilled(front_brakes,front_x,face_y,.127,.155,.0045,steel,dark_steel,60,.0031)
        front_brakes.annulus((front_x,side*.06,0),(0,1,0),.045,.058,.005,steel,72)
        for i in range(10):
            a = 2*math.pi*i/10 + .13
            x, z = front_x+.116*math.cos(a), .116*math.sin(a)
            for shift in (-.16,.16):
                front_brakes.cylinder((front_x+.045*math.cos(a+shift),side*.055,.045*math.sin(a+shift)),
                                     (front_x+.130*math.cos(a),side*.065,.130*math.sin(a)),.0065,dark_steel,10,.0045)
            front_brakes.cylinder((x,side*.06,z),(x,side*.068,z),.008,steel,18)
            front_brakes.cylinder((x, side*.067, z), (x, side*.071, z), .0037, bolt, 10)

        # Irregular cast body follows the actual profile silhouette instead of
        # a rectangular block. Registered 1280x720 view anchors the outline;
        # hidden depths and piston centers remain estimates.
        # Tapered monobloc, casting relief, radial lugs and central face.
        body=[(992,516),(998,500),(1003,486),(1017,472),(1025,467),
              (1043,478),(1052,489),(1049,503),(1032,548),(1017,551),
              (1001,544),(993,535)]
        front_brakes.polygon_xh(body,side*.073,side*.112,caliper)
        face=[(1015,476),(1032,479),(1041,487),(1035,516),(1023,545),(1001,538)]
        front_brakes.polygon_xh(face,side*.109,side*.124,caliper)
        for x,h in [(1008,487),(1002,503),(996,521),(1000,539),(1027,475),(1031,543)]:
            a,b=(x-260)*1.375/845,(533-h)*1.375/845
            for z0,z1,r,m in [(.091,.116,.011,caliper),(.116,.118,.008,bolt),(.118,.119,.004,caliper_dark)]:
                front_brakes.cylinder((a,side*z0,b),(a,side*z1,b),r,m,16)
        # Separate red type cast into each side, read from the outside.
        font=bpy.data.curves.new('Caliper embossing','FONT')
        font.body='brembo'
        font.align_x='CENTER'
        font.align_y='CENTER'
        font.size=.020
        font.offset=.00042
        font.extrude=.0003
        font.bevel_depth=.00022
        font.bevel_resolution=1
        font.materials.append(red)
        mark=bpy.data.objects.new('Front twin caliper embossing',font)
        collection.objects.link(mark)
        mark.location=((1021-260)*1.375/845,side*.125,(533-512)*1.375/845)
        from mathutils import Matrix
        mark.rotation_euler=(Matrix.Rotation(math.radians(-72),3,'Y') @ Matrix.Rotation(math.pi/2,3,'X') @ Matrix.Rotation(0 if side<0 else math.pi,3,'Y')).to_euler()
        # Hose coupling on the visible shoulder. Its hidden return is inferred.
        u = 1.375/845
        bx, bz = (1017-260)*u, (533-476)*u
        front_brakes.cylinder((bx,side*.085,bz),(bx,side*.125,bz),.009,bolt,24)
        front_brakes.cylinder((bx,side*.125,bz),(bx,side*.131,bz),.006,caliper_dark,6)
        front_brakes.cylinder((bx,side*.119,bz),(bx+.007,side*.119,bz+.021),.0055,bolt,18,.0042)
        # Keep the hose with its caliper when the fender procedure excludes
        # the supported brake assembly. The connection is never opened.
        from engine import hose
        hose(front_brakes,[(971,240,-66*side),(982,301,-68*side),(1004,364,-72*side),
                           (1013,414,-73*side),(1027,438,-73*side),(1028,450,-73*side),
                           (1021,464,-73*side)],2.1,bolt,14)
    front_brakes.finish()

    # Rear single disc on rider-right, with a carrier, visible drill pattern and
    # compact floating caliper. The sprocket/chain remain in the base mesh.
    rear_brake = _Mesh('Rear disc and caliper detail', collection,
                       [steel, dark_steel, bolt, caliper, caliper_dark])
    side = -1
    drilled(rear_brake,rear_x,side*.101,.084,.110,.004,steel,dark_steel,42,.00275)
    rear_brake.annulus((rear_x,side*.095,0),(0,1,0),.043,.054,.006,dark_steel,64)
    for i in range(8):
        a = 2*math.pi*i/8
        x, z = rear_x+.073*math.cos(a), .073*math.sin(a)
        rear_brake.cylinder((rear_x+.045*math.cos(a+.14),side*.081,.045*math.sin(a+.14)),
                            (rear_x+.088*math.cos(a),side*.101,.088*math.sin(a)),.006,dark_steel,10)
        rear_brake.cylinder((x, side*.101, z), (x, side*.106, z), .003, bolt, 10)
    # The right caliper is part of the detailed, hose-connected swingarm.
    rear_brake.finish()

    # Fork silhouette is placed from the registered 1280x720 side reference.
    # The gold outer tube ends at the visible gold/silver transition; the
    # lower sliding leg and cast axle foot are separate so the gold stays clear.
    forks = _Mesh('Öhlins gold forks and axle hardware', collection,
                  [gold, gold_edge, chrome, caliper_dark, bolt, dark_steel, wheel, red])
    px = lambda x: (x - 260.0) * (1.375 / 845.0)
    pz = lambda h: (533.0 - h) * (1.375 / 845.0)
    # See docs/fork-evidence.md. The 43 mm stanchion and 12 mm lip refer
    # to the R. The widths of the gold tube, flutes, hoses and cast foot
    # below are illustrative and must not be used to machine or fit parts.
    # Entire fork remains coaxial up to the yoke. Trace registration
    # constrains the axle, gold-to-chrome shoulder and crown, independently
    # of the part of the tube which is hidden by the side fairings.
    blue = _material('Fork foot label', (.021,.155,.45), .08,.44)
    black = _material('Fork wiper seal', (.005,.004,.004),.07,.54)
    forks.materials.extend([blue,black,caliper])
    for side in (-1, 1):
        y = side*HALF_SPAN
        def shaft(height): return fork_point(height,side)
        def turn(h1,h2,r1,r2,m):
            forks.cylinder(shaft(h1),shaft(h2),r1/1000,m,48,r2/1000)
        for h1,h2,r1,r2,m in (
            (LIP_H,148,25,25,gold_edge),(148,151,25,26,black),
            (151,165,26,26,chrome),(165,221,26,26,gold),
            (221,249,27.5,27.5,dark_steel),(249,261,27.5,27.5,gold),
            (261,403,27,27.7,gold),(403,404,27.7,28.6,gold),
            (404,432.8,28.6,28.6,gold),(432.8,433.6,28.6,28,gold),
            (433.6,435.4,28,27,black),(435.4,436.6,24.4,23.7,black),
            (436.6,488,21.5,21.5,chrome),(488,490,27,30,caliper),
            (490,492,30,30,caliper),(492,493,30,29,bolt),
            (493,508.5,29,29,caliper),(508.5,510,29,30,chrome),
            (510,521,30,30,caliper),(521,536,29,23,caliper)):
            turn(h1,h2,r1,r2,m)
        fork_badge(forks,side,blue,caliper)
        # Raised cast ribs surround a recessed web. The depth is estimated
        # from the right silhouette, with no inferred through-hole.
        def pad(contour, depth, radius):
            # Build a filleted trim on the projected alloy web. Inset every
            # convex section in the casting plane, keeping the rear face flat.
            cx=sum(p[0] for p in contour)/len(contour)
            ch=sum(p[1] for p in contour)/len(contour)
            # A single inset distance at every edge avoids knife edges.
            normals=[]
            for i,p in enumerate(contour):
                a,b=contour[i-1],p
                n=Vector((a[1]-b[1],b[0]-a[0])).normalized()
                if n.dot(Vector((cx-p[0],ch-p[1])))<0: n.negate()
                normals.append(n)
            offsets=[]
            for i,n in enumerate(normals):
                v=normals[(i+1)%len(normals)]
                offsets.append((n+v)/max(.23,1+n.dot(v)))
            layers=[(0,.086)]
            for i in range(6):
                a=math.pi*i/10
                layers.append((radius*(1-math.cos(a)),depth-radius*(1-math.sin(a))*.001627))
            base=len(forks.vertices)
            count=len(contour)
            for j,(inset,level) in enumerate(layers):
                for p,n in zip(contour,offsets):
                    forks.vertices.append((px(p[0]+inset*n.x),side*level,pz(p[1]+inset*n.y)))
                if j==0:continue
                for i in range(count):
                    a=base+(j-1)*count+i
                    b=base+(j-1)*count+(i+1)%count
                    forks._face((a,b,b+count,a+count),caliper)
            cap=base+(len(layers)-1)*count
            forks._face(reversed(range(base,base+count)),caliper)
            forks._face(range(cap,cap+count),caliper)

        pad([(1031,541),(1054,484),(1082,492),(1107,519),
             (1107,533),(1042,545)],.108,2.3)
        pad([(1031,541),(1054,484),(1063,488),(1057,515),(1041,542)],.117,2)
        pad([(1037,541),(1061,532),(1094,522),(1100,534),(1040,545)],.116,1.6)
        pad([(1052,485),(1060,482),(1085,492),(1082,500),(1054,495)],.116,2.6)
        # Shallow diagonal flutes stay in the back wall of the recess.
        for start,end in [((1067,518),(1083,511)),((1063,525),(1086,516))]:
            forks.cylinder((px(start[0]),side*.108,pz(start[1])),(px(end[0]),side*.108,pz(end[1])),.0022,caliper,16,.0034)
        for a,b,r,m,n in [(74,117,24,caliper,32),(117,120,18,chrome,32),
                            (120,122,15,black,32),(122,124,11,bolt,24),(124,125,8,black,6)]:
            forks.cylinder((front_x,side*a/1000,0),(front_x,side*b/1000,0),r/1000,m,n)
        for h in (166,237):
            x,_,z=shaft(h)
            forks.cylinder((x,side*.122,z),(x,side*.13,z),.005,bolt,12)
        # Place the upper clamp perpendicular to the steering axis.
        top=yoke_top(side)
        forks.annulus(top-AXIS*.011,AXIS,.025,.035,.022,bolt,48)
    for h in (237,):
        x,_,z=shaft(h)
        forks.box((x,0,z),(.05,.196,.021),dark_steel)
    forks.finish()

    # Axle collars, hub faces and wheel valve stems add close-up scale cues.
    hubs = _Mesh('Wheel hubs and axle collars', collection, [wheel, wheel_edge, bolt, dark_steel])
    for axle_x, half in ((front_x, front_half), (rear_x, rear_half)):
        hubs.cylinder((axle_x, -half*.74, 0), (axle_x, half*.74, 0), .050, wheel, 48)
        for side in (-1, 1):
            hubs.annulus((axle_x, side*(half*.74), 0), (0, 1, 0), .025, .052, .006, wheel_edge, 48)
            hubs.cylinder((axle_x, side*(half*.75), 0), (axle_x, side*(half*.88), 0), .015, bolt, 24)
            hubs.cylinder((axle_x, side*(half*.88), 0), (axle_x, side*(half*.91), 0), .008, dark_steel, 16)
        # Valve at the rim near the upper-front quadrant; mirrored only if visible.
        angle = math.radians(52)
        radius = .235
        p = (axle_x+radius*math.cos(angle), half*.66, radius*math.sin(angle))
        q = (p[0]+.012, p[1], p[2]+.016)
        hubs.cylinder(p, q, .0028, bolt, 10, .0023)
        hubs.cylinder(q, (q[0]+.003, q[1], q[2]+.004), .0038, dark_steel, 10, .0032)
    hubs.finish()

    # The master wheel mesh already supplies broad five-way cast spokes and
    # red rim pinstripes; this collection adds the close mechanical evidence.
    return collection
