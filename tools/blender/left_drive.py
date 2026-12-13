"""Left-side engine case, chain drive and shift detail for Daytona 675R.

Blender metres, X forward/Y rider-left/Z up, rear axle origin. The left oblique
dealer photo gives broad cover and control placement; hidden casting depths,
minor fasteners and sprocket tooth counts are visual estimates. Objects are
meshes named engine.* or drivetrain.* for selective GLB integration.
"""
import math

import bpy
import bmesh
from mathutils import Vector

SCALE=1.375/845.0

def _x(px): return (px-260.0)*SCALE
def _z(h): return (533.0-h)*SCALE
def _p(x,h,y): return Vector((_x(x),y,_z(h)))


def _mat(name,color,metallic=.2,roughness=.4):
    m=bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    m.use_nodes=True
    bsdf=m.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value=(*color,1)
        bsdf.inputs['Metallic'].default_value=metallic
        bsdf.inputs['Roughness'].default_value=roughness
    return m


def _finish(name,collection,verts,faces,materials,indices=None,smooth=False):
    mesh=bpy.data.meshes.new(name+' mesh')
    mesh.from_pydata(verts,[],faces)
    for m in materials: mesh.materials.append(m)
    if indices:
        for p,i in zip(mesh.polygons,indices): p.material_index=i
    for p in mesh.polygons: p.use_smooth=smooth
    mesh.validate(verbose=False,clean_customdata=False)
    bm=bmesh.new();bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    bm.to_mesh(mesh);bm.free();mesh.update()
    obj=bpy.data.objects.new(name,mesh);collection.objects.link(obj)
    return obj


def _outline(cx,hcenter,hx,hy,n=44,phase=0.0,shape=None):
    pts=[]
    for i in range(n):
        a=2*math.pi*i/n+phase
        mod=shape(a) if shape else (1+.055*math.sin(3*a+.4)+.028*math.cos(5*a-.2))
        pts.append((cx+hx*mod*math.cos(a),hcenter+hy*mod*math.sin(a)))
    return pts


def _extrude(name,collection,outline,y0,y1,material,bevel=0):
    n=len(outline)
    verts=[(_x(x),y,_z(h)) for y in (y0,y1) for x,h in outline]
    faces=[tuple(range(n)),tuple(reversed(range(n,2*n)))]
    faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    obj=_finish(name,collection,verts,faces,[material])
    if bevel:
        mod=obj.modifiers.new('soft cast edge estimate','BEVEL')
        mod.width=bevel;mod.segments=3;mod.limit_method='ANGLE'
        obj.modifiers.new('weighted normals','WEIGHTED_NORMAL')
        bpy.context.view_layer.objects.active=obj;obj.select_set(True)
        for m in list(obj.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
        obj.select_set(False)
    return obj


def _frame_plate(name,collection,outer,inner,y0,y1,material,bevel=.0015):
    """Make an open hollow rearset/casting bracket, not a filled face plate."""
    if len(outer)!=len(inner): raise ValueError('frame loops must match')
    n=len(outer);verts=[]
    for y in (y0,y1):
        verts.extend((_x(x),y,_z(h)) for x,h in outer)
        verts.extend((_x(x),y,_z(h)) for x,h in inner)
    ob,ib,of,inf=0,n,2*n,3*n
    faces=[]
    for i in range(n):
        j=(i+1)%n
        faces.extend(((ob+i,ob+j,ib+j,ib+i),
                      (of+i,inf+i,inf+j,of+j),
                      (ob+i,of+i,of+j,ob+j),
                      (ib+i,ib+j,inf+j,inf+i)))
    obj=_finish(name,collection,verts,faces,[material],smooth=False)
    if bevel:
        mod=obj.modifiers.new('rounded machined bracket window','BEVEL')
        mod.width=bevel;mod.segments=3;mod.limit_method='ANGLE'
        obj.modifiers.new('weighted corner normals','WEIGHTED_NORMAL')
        bpy.context.view_layer.objects.active=obj;obj.select_set(True)
        for m in list(obj.modifiers):bpy.ops.object.modifier_apply(modifier=m.name)
        obj.select_set(False)
    return obj


def _cylinder_y(name,collection,x,h,y0,y1,r,material,n=24,r2=None):
    center=_p(x,h,0);verts=[];faces=[]
    for y,rr in ((y0,r),(y1,r if r2 is None else r2)):
        for i in range(n):
            a=2*math.pi*i/n
            verts.append((center.x+rr*math.cos(a),y,center.z+rr*math.sin(a)))
    faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    faces += [tuple(reversed(range(n))),tuple(n+i for i in range(n))]
    return _finish(name,collection,verts,faces,[material],smooth=True)


def _annulus_y(name,collection,x,h,y0,y1,outer,inner,material,n=96):
    # Ring centres and radii use the registered side photograph. Convert the
    # radii once to metres, just like the adjacent sprocket tooth profiles.
    outer,inner=outer*SCALE,inner*SCALE
    c=_p(x,h,0);verts=[]
    # near/far outer and inner loops
    for y,r in ((y0,outer),(y1,outer),(y0,inner),(y1,inner)):
        for i in range(n):
            a=2*math.pi*i/n
            verts.append((c.x+r*math.cos(a),y,c.z+r*math.sin(a)))
    faces=[]
    for i in range(n):
        j=(i+1)%n
        faces += [(i,j,2*n+j,2*n+i),
                  (n+i,3*n+i,3*n+j,n+j),
                  (i,n+i,n+j,j),
                  (2*n+i,2*n+j,3*n+j,3*n+i)]
    return _finish(name,collection,verts,faces,[material],smooth=True)


def _toothed_ring(name,collection,cx,ch,cy,root,tip,inner,teeth,thickness,material):
    """A simple extruded tooth profile with root/crest flats, not round dots."""
    n=teeth*4; profile=[]
    for tooth in range(teeth):
        base=2*math.pi*tooth/teeth
        for k,r in enumerate((root,tip,tip,root)):
            a=base+(k/4)*2*math.pi/teeth
            profile.append((cx+r*math.cos(a),ch+r*math.sin(a)))
    outer_verts=[(_x(x),y,_z(h)) for y in (cy-thickness/2,cy+thickness/2) for x,h in profile]
    # Ring core creates an annular band; toothed outer wall is connected to a
    # smaller circular bore by quads, preserving a real open center.
    verts=outer_verts[:]
    for y in (cy-thickness/2,cy+thickness/2):
        for i in range(n):
            a=2*math.pi*i/n
            verts.append((_x(cx+inner*math.cos(a)),y,_z(ch+inner*math.sin(a))))
    faces=[]
    off=2*n
    for i in range(n):
        j=(i+1)%n
        faces += [(i,j,off+j,off+i),
                  (n+i,3*n+i,3*n+j,n+j),
                  (i,n+i,n+j,j),
                  (off+i,off+j,3*n+j,3*n+i)]
    return _finish(name,collection,verts,faces,[material],smooth=False)


def _tube(name,collection,points,r,material,sides=12):
    pts=[Vector(p) for p in points];verts=[];faces=[]
    for i,p in enumerate(pts):
        tangent=(pts[min(i+1,len(pts)-1)]-pts[max(0,i-1)]).normalized()
        seed=Vector((0,1,0)) if abs(tangent.y)<.9 else Vector((1,0,0))
        u=tangent.cross(seed).normalized();v=tangent.cross(u).normalized()
        rad=r[i] if isinstance(r,(tuple,list)) else r
        for j in range(sides):
            a=2*math.pi*j/sides
            verts.append(tuple(p+rad*(u*math.cos(a)+v*math.sin(a))))
    for i in range(len(pts)-1):
        for j in range(sides):
            k=(j+1)%sides
            faces.append((i*sides+j,i*sides+k,(i+1)*sides+k,(i+1)*sides+j))
    faces += [tuple(reversed(range(sides))),tuple((len(pts)-1)*sides+j for j in range(sides))]
    return _finish(name,collection,verts,faces,[material],smooth=True)


def _chain_path(rear,front,rrear,rfront,pitch):
    """Create equally spaced 3D links around both sprockets' common tangents."""
    dx=front[0]-rear[0];dz=front[1]-rear[1]
    dist=math.hypot(dx,dz);phi=math.atan2(dz,dx)
    alpha=math.acos((rrear-rfront)/dist)
    atop=phi+alpha;abottom=phi-alpha
    def point(c,r,a):return (c[0]+r*math.cos(a),c[1]+r*math.sin(a))
    rt=point(rear,rrear,atop);ft=point(front,rfront,atop)
    fb=point(front,rfront,abottom);rb=point(rear,rrear,abottom)
    dense=[]
    def line(a,b,steps):
        for i in range(steps):
            t=i/steps;dense.append((a[0]*(1-t)+b[0]*t,a[1]*(1-t)+b[1]*t))
    def arc(c,r,a0,a1,steps):
        for i in range(steps):
            a=a0+(a1-a0)*i/steps;dense.append(point(c,r,a))
    line(rt,ft,max(32,int(math.dist(rt,ft)/1.0)))
    arc(front,rfront,atop,abottom+2*math.pi,max(24,int(rfront*(abottom+2*math.pi-atop))))
    line(fb,rb,max(32,int(math.dist(fb,rb)/1.0)))
    arc(rear,rrear,abottom,atop,max(24,int(rrear*(atop-abottom))))
    dense.append(dense[0])
    lengths=[0.0]
    for a,b in zip(dense,dense[1:]):lengths.append(lengths[-1]+math.dist(a,b))
    count=max(1,round(lengths[-1]/pitch));out=[]
    step=lengths[-1]/count
    seg=0
    for i in range(count):
        target=i*step
        while seg+1<len(lengths) and lengths[seg+1]<target:seg+=1
        den=lengths[seg+1]-lengths[seg]
        t=(target-lengths[seg])/den if den else 0
        out.append((dense[seg][0]*(1-t)+dense[seg+1][0]*t,
                    dense[seg][1]*(1-t)+dense[seg+1][1]*t))
    return out


def _chain_mesh(collection,points,ycenter,pitch,metal,shadow):
    """Two side plates and rollers per chain pitch in combined meshes."""
    verts=[];faces=[];mids=[]
    rroller=.0052
    for i,(x,h) in enumerate(points):
        prev=points[(i-1)%len(points)];nxt=points[(i+1)%len(points)]
        # _chain_path stores conventional X/Z-up pixel pairs. Convert Z-up
        # pixels back through the X/h projection before placing the link.
        p=_p(x,533-h,ycenter)
        tangent=(_p(nxt[0],533-nxt[1],ycenter)-_p(prev[0],533-prev[1],ycenter)).normalized()
        across=Vector((-tangent.z,0,tangent.x)).normalized()
        # Inner and outer plates are offset on each lateral face of the chain.
        for y in (ycenter-.006,ycenter+.004):
            lt=pitch*.47;wn=.0038
            corners=[Vector((p.x,y,p.z))-tangent*lt-across*wn,
                     Vector((p.x,y,p.z))+tangent*lt-across*wn,
                     Vector((p.x,y,p.z))+tangent*lt+across*wn,
                     Vector((p.x,y,p.z))-tangent*lt+across*wn]
            b=len(verts)
            verts.extend(tuple(v) for v in corners)
            verts.extend(tuple(v+Vector((0,.002,0))) for v in corners)
            faces += [(b,b+3,b+2,b+1),(b+4,b+5,b+6,b+7)]
            mids += [0 if i%2==0 else 1]*2
            for k in range(4):
                faces.append((b+k,b+(k+1)%4,b+4+(k+1)%4,b+4+k))
                mids.append(0 if i%2==0 else 1)
        # Roller barrel and two visible pin heads, packed into a combined mesh.
        n=10;start=len(verts)
        for y in (ycenter-.008,ycenter+.008):
            for j in range(n):
                a=2*math.pi*j/n
                verts.append((p.x+rroller*math.cos(a),y,p.z+rroller*math.sin(a)))
        for j in range(n):
            k=(j+1)%n;faces.append((start+j,start+k,start+n+k,start+n+j));mids.append(0)
        faces.extend((tuple(reversed(range(start,start+n))),
                      tuple(start+n+j for j in range(n))))
        mids.extend((1,1))
        for y,r in ((ycenter-.010,.0026),(ycenter+.010,.0026)):
            base=len(verts)
            for yy in (y,y+(.001 if y<ycenter else -.001)):
                for j in range(8):
                    a=2*math.pi*j/8
                    verts.append((p.x+r*math.cos(a),yy,p.z+r*math.sin(a)))
            for j in range(8):
                k=(j+1)%8;faces.append((base+j,base+k,base+8+k,base+8+j));mids.append(1)
            faces.extend((tuple(reversed(range(base,base+8))),
                          tuple(base+8+j for j in range(8))))
            mids.extend((1,1))
    _finish('drivetrain.chain_links',collection,verts,faces,[metal,shadow],mids,smooth=False)


def _chain_core(collection,points,ycenter,radius,material,sides=10):
    """Continuous dark roller core prevents the long chain runs reading dotted."""
    pts=[_p(x,533-z,ycenter) for x,z in points]
    verts=[];faces=[];n=len(pts)
    for i,p in enumerate(pts):
        tangent=(pts[(i+1)%n]-pts[(i-1)%n]).normalized()
        seed=Vector((0,1,0)) if abs(tangent.y)<.9 else Vector((1,0,0))
        u=tangent.cross(seed).normalized();v=tangent.cross(u).normalized()
        for j in range(sides):
            a=2*math.pi*j/sides
            verts.append(tuple(p+radius*(u*math.cos(a)+v*math.sin(a))))
    for i in range(n):
        for j in range(sides):
            k=(j+1)%sides
            faces.append((i*sides+j,i*sides+k,((i+1)%n)*sides+k,((i+1)%n)*sides+j))
    return _finish('drivetrain.chain_core',collection,verts,faces,[material],smooth=True)


def enhance():
    scene=bpy.context.scene
    cname='Daytona 675R left engine and drive detail'
    old=bpy.data.collections.get(cname)
    if old:
        for obj in list(old.objects):bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.collections.remove(old)
    collection=bpy.data.collections.new(cname);scene.collection.children.link(collection)

    case=_mat('Engine | dark cast alloy',(.075,.085,.095),.66,.36)
    case_edge=_mat('Engine | machined perimeter',(.27,.29,.31),.84,.24)
    case_face=_mat('Engine | cover graphite',(.12,.135,.15),.72,.31)
    black=_mat('Engine | deep recess',(.025,.031,.037),.30,.45)
    bolt=_mat('Engine | stainless fastener',(.57,.60,.62),.9,.22)
    chain_metal=_mat('Drive chain | steel links',(.36,.39,.41),.86,.25)
    chain_shadow=_mat('Drive chain | roller shadows',(.12,.135,.15),.72,.32)
    sprocket=_mat('Sprocket | hardened steel',(.31,.34,.36),.88,.27)
    sprocket_dark=_mat('Sprocket | relieved alloy',(.10,.12,.14),.78,.33)
    linkage=_mat('Shift linkage | brushed aluminium',(.61,.64,.66),.9,.23)
    rubber=_mat('Shift toe pad | rubber',(.025,.03,.032),.04,.8)

    # Broad asymmetrical left crankcase casting. The separate lip and face
    # panels avoid the old stack of full circular flat disks.
    shell=[(602,405),(615,382),(639,365),(662,359),(687,362),(708,374),
           (725,393),(733,415),(730,435),(720,449),(725,465),(715,480),
           (693,490),(670,493),(649,484),(631,474),(613,457),(602,438)]
    _extrude('engine.left_case',collection,shell,.045,.108,case,bevel=.003)
    cover=_outline(670,421,46,43,52,shape=lambda a: 1+.075*math.sin(3*a+.25)+.035*math.cos(2*a-.6))
    _extrude('engine.stator_cover_lip',collection,cover,.108,.126,case_edge,bevel=.002)
    face=_outline(671,421,41,38,52,shape=lambda a: 1+.06*math.sin(3*a+.25)+.028*math.cos(2*a-.6))
    _extrude('engine.stator_cover_face',collection,face,.126,.132,case_face,bevel=.0012)
    inner=_outline(670,421,26,24,48,shape=lambda a: 1+.045*math.sin(4*a+.5))
    _extrude('engine.stator_center',collection,inner,.132,.137,black,bevel=.001)
    boss=_outline(670,421,14,13,40,shape=lambda a: 1+.04*math.sin(3*a))
    _extrude('engine.stator_center_boss',collection,boss,.137,.141,case_edge,bevel=.0008)
    # Offset inspection plug and lower case lobe produce the left-specific
    # stepped profile visible in the real oblique photo.
    lobe=_outline(718,450,25,24,40,phase=.18,shape=lambda a: 1+.10*math.cos(2*a-.4)+.035*math.sin(3*a))
    _extrude('engine.lower_case_lobe',collection,lobe,.105,.128,case,bevel=.0015)
    lobe_face=_outline(719,450,19,18,40,phase=.18,shape=lambda a: 1+.08*math.cos(2*a-.4))
    _extrude('engine.lower_lobe_face',collection,lobe_face,.128,.134,case_face,bevel=.001)
    plug=_outline(718,450,10,9,32,phase=.18,shape=lambda a: 1+.08*math.cos(2*a))
    _extrude('engine.lower_inspection_plug',collection,plug,.134,.139,black,bevel=.0007)

    # Cover ribs and a small offset circular plug, kept shallow and asymmetrical.
    for i in range(5):
        x0=635+i*12
        _extrude('engine.cover_rib',collection,
                 [(x0,383),(x0+3,381),(x0+7,412),(x0+4,415)],
                 .132,.135,case_edge,bevel=.0005)
    _cylinder_y('engine.inspection_bolt',collection,646,455,.132,.139,.008,bolt,20)
    _cylinder_y('engine.sensor_boss',collection,708,389,.128,.139,.009,black,24)
    _cylinder_y('engine.sensor_head',collection,708,389,.139,.144,.0055,bolt,16)

    # Uneven perimeter bolt pattern on the stator cover follows the casting
    # ear locations rather than a generic evenly spaced wheel pattern.
    bolt_points=[(633,389),(650,371),(679,368),(704,386),(715,411),
                 (711,437),(691,457),(662,459),(640,445),(624,424)]
    for x,h in bolt_points:
        _cylinder_y('engine.cover_fastener_seat',collection,x,h,.132,.135,.0054,black,16)
        _cylinder_y('engine.cover_fastener',collection,x,h,.135,.140,.0036,bolt,12)
    _cylinder_y('engine.cover_center_fastener',collection,670,421,.141,.145,.0045,bolt,12)

    # Small recessed case screws and inspection ports along the lower perimeter.
    for x,h in ((616,432),(630,463),(660,482),(694,479),(724,456),(729,425)):
        _cylinder_y('engine.case_bolt',collection,x,h,.109,.114,.0032,bolt,10)

    # Front countershaft sprocket and rear 44T sprocket occupy the left chain
    # plane. Tooth count is approximate; open center and carrier steps are real.
    rear_center=(260,533);front_center=(584,482)
    # Sprocket plane sits just outside the rear tire (half-width ≈90 mm),
    # not 160 mm away. Chain outer side is about 130 mm from centerline.
    chain_y=.108
    _cylinder_y('drivetrain.rear_carrier_spacer',collection,*rear_center,
                .052,chain_y-.008,.026,sprocket_dark,32,.022)
    _toothed_ring('drivetrain.rear_sprocket_teeth',collection,*rear_center,chain_y,
                  57,62,35,44,.012,sprocket)
    _annulus_y('drivetrain.rear_sprocket_carrier',collection,*rear_center,
               chain_y-.008,chain_y+.008,55,31,sprocket_dark,96)
    _annulus_y('drivetrain.rear_carrier_lip',collection,*rear_center,
               chain_y+.008,chain_y+.011,39,30,sprocket,80)
    for j in range(6):
        a=2*math.pi*j/6+.18
        bx=260+43*math.cos(a);bh=533+43*math.sin(a)
        _cylinder_y('drivetrain.rear_sprocket_bolt',collection,bx,bh,
                    chain_y+.010,chain_y+.015,.0046,bolt,12)
    _toothed_ring('drivetrain.front_sprocket_teeth',collection,*front_center,chain_y,
                  22,26,11,15,.012,sprocket)
    _annulus_y('drivetrain.front_sprocket_carrier',collection,*front_center,
               chain_y-.008,chain_y+.008,21,8,sprocket_dark,72)
    _cylinder_y('drivetrain.countershaft_spacer',collection,*front_center,
                .092,chain_y-.008,.014,case_edge,32)
    _cylinder_y('drivetrain.countershaft_cap',collection,*front_center,
                chain_y+.008,chain_y+.015,.010,bolt,20)
    for j in range(3):
        a=2*math.pi*j/3
        _cylinder_y('drivetrain.front_sprocket_bolt',collection,
                    front_center[0]+15*math.cos(a),front_center[1]+15*math.sin(a),
                    chain_y+.009,chain_y+.014,.0034,bolt,10)

    # Individual plate links and rollers follow tangent lines and wrap around
    # both sprockets. The exact chain pitch and tooth counts can vary by kit;
    # installed closed-loop length is estimated from visible geometry.
    pitch=12.7/1000.0
    points=_chain_path((260.0,0.0),(584.0,51.0),57,22,pitch/SCALE)
    _chain_mesh(collection,points,chain_y+.013,pitch,chain_metal,chain_shadow)
    _chain_core(collection,points,chain_y+.013,.0045,chain_shadow,12)

    # Chain slider/guide over the swingarm and compact rear axle adjuster tabs.
    _extrude('drivetrain.chain_guide',collection,
             [(283,466),(392,441),(458,450),(475,459),(443,463),(389,454),(304,484)],
             .072,.094,black,bevel=.0015)
    _extrude('drivetrain.chain_tensioner_plate',collection,
             [(239,517),(273,510),(279,520),(276,541),(244,548)],
             .088,.107,sprocket_dark,bevel=.001)
    _cylinder_y('drivetrain.chain_adjuster',collection,269,527,.105,.116,.006,bolt,16)

    # Left rearset and shift linkage: shaft, forward toe lever and rubber toe pad.
    # The registered side profile places the rider peg near (500,491). The
    # dealer's left-oblique view supports the peg/bracket/forward-shift-lever
    # relationship, but its perspective does not establish exact left-side
    # coordinates. Translate this estimated rearset assembly to that profile
    # landmark; keep the engine-side shift spindle fixed and re-route the rod.
    # Rearset mount locations and hidden bracket geometry remain approximate.
    rearset_dx,rearset_dh=56.0,40.0
    def rearset_point(x,h):return (x+rearset_dx,h+rearset_dh)
    plate=[rearset_point(x,h) for x,h in
           [(438,408),(475,409),(495,422),(497,440),(483,457),(452,456),(438,443)]]
    inset=[rearset_point(x,h) for x,h in
           [(449,418),(472,419),(484,427),(486,440),(474,450),(454,449),(447,438)]]
    _frame_plate('drivetrain.left_rearset_plate',collection,plate,inset,.139,.166,case_edge,.002)
    # Two estimated mounting sleeves tie the translated bracket inward.
    for x,h in ((475,417),(492,443)):
        _cylinder_y('drivetrain.rearset_mount_sleeve',collection,*rearset_point(x,h),.103,.141,.008,case_edge,18)
    for x,h in ((449,420),(481,426),(467,445)):
        _cylinder_y('drivetrain.rearset_fastener',collection,*rearset_point(x,h),.170,.176,.0046,bolt,12)
    _tube('drivetrain.footpeg_stalk',collection,
          [(_x(504),.163,_z(489)),(_x(500),.208,_z(491))],.0055,linkage,14)
    _cylinder_y('drivetrain.footpeg',collection,500,491,.205,.245,.011,rubber,20)
    for j in range(5):
        y0=.209+j*.007
        _cylinder_y('drivetrain.footpeg_ridge',collection,500,491,y0,y0+.002,.0115,black,16)

    # Case-mounted shift spindle and rod terminate at the rearset pivot.
    # The separate toe lever rotates around the rearset, so no axis floats.
    _cylinder_y('drivetrain.shift_spindle_boss',collection,617,485,.103,.139,.010,black,24)
    _cylinder_y('drivetrain.shift_spindle',collection,617,485,.139,.176,.0055,case_edge,24)
    _cylinder_y('drivetrain.shift_spindle_cap',collection,617,485,.176,.182,.0035,bolt,16)
    _tube('drivetrain.shift_crank',collection,
          [(_x(617),.174,_z(485)),(_x(608),.181,_z(478)),
           (_x(602),.184,_z(477))],[.005,.0045,.004],linkage,12)
    _tube('drivetrain.shift_linkage',collection,
          [(_x(602),.184,_z(477)),(_x(584),.183,_z(479)),
           (_x(565),.179,_z(482)),(_x(549),.175,_z(484))],
          [.0032,.003,.003,.003],linkage,12)
    _cylinder_y('drivetrain.shift_linkage_engine_joint',collection,602,477,.178,.188,.0055,case_edge,14)
    _cylinder_y('drivetrain.shift_linkage_rearset_joint',collection,549,484,.170,.181,.0055,case_edge,14)
    _cylinder_y('drivetrain.shift_pedal_pivot',collection,549,484,.171,.197,.008,case_edge,20)
    _tube('drivetrain.shift_pedal',collection,
          [(_x(549),.190,_z(484)),(_x(566),.197,_z(490)),
           (_x(587),.203,_z(502))],[.0055,.0048,.004],linkage,12)
    _cylinder_y('drivetrain.shift_toe_pad',collection,591,503,.199,.229,.007,rubber,16)

    return collection
