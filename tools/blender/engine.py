"""Cast covers, hose routes and frame rails traced in the right profile.
Only the image plane is constrained. Casting depth, reliefs, bolt detail and
obscured runs are estimates for recognition, not fastener locations for work.
"""
from math import cos, sin, tau
import bpy
from mathutils import Vector
from running_gear import _Mesh, _material

U=1.375/845

def point(x,h,d):
    return Vector(((x-260)*U,-d*U,(533-h)*U))

def curve(path,n=6,cyclic=False):
    # Cubic interpolation passes through every recorded landmark.
    p=[Vector(v) for v in path]
    for i in range(len(p) if cyclic else len(p)-1):
        a,b=p[i],p[(i+1)%len(p)]
        m=(b-p[i-1])*.5 if cyclic or i else b-a
        k=(p[(i+2)%len(p)]-a)*.5 if cyclic or i+2<len(p) else b-a
        for j in range(n):
            t=j/n
            yield a+(b-a)*t*t*(3-2*t)+t*(1-t)*((1-t)*m-t*k)
    if not cyclic: yield p[-1]

def loft(mesh,rows,mat,close=True):
    n=len(rows[0]);start=len(mesh.vertices)
    for j,row in enumerate(rows):
        idx=len(mesh.vertices)
        mesh.vertices.extend(tuple(p) for p in row)
        if j:
            for k in range(n):
                f=idx+k;g=idx+(k+1)%n
                mesh._face((f-n,g-n,g,f),mat)
    if close:
        mesh._face(range(start+n-1,start-1,-1),mat)
        mesh._face(range(idx,idx+n),mat)

def hose(mesh,path,r,mat,n=10,samples=5):
    centers=list(curve([point(*v) for v in path],samples))
    rows=[]
    up=Vector((0,1,0))
    for i,p in enumerate(centers):
        t=(centers[min(i+1,len(centers)-1)]-centers[max(0,i-1)]).normalized()
        if abs(up.dot(t))>.98:up=Vector((0,0,1))
        a=t.cross(up).normalized()
        up=a.cross(t).normalized()
        rows.append([p+(a*cos(j*tau/n)+up*sin(j*tau/n))*r*U for j in range(n)])
    loft(mesh,rows,mat)

def enhance():
    # Separate the subdued crankcase casting from its machined covers. The
    # registered profile shows a dark graphite cover face with only narrow
    # reflections on its cast lip. Relief depth and hidden casting features
    # remain estimates; the frame and hose materials stay independent.
    cast=_material('Satin die casting',(.065,.067,.070),.58,.43)
    # Restore directional metal response on the machined cover faces. The
    # graphite base remains dark; lower roughness brings back narrow studio
    # reflections rather than the broad pale discs in the earlier model.
    lid=_material('Warm graphite covers',(.040,.041,.043),.78,.27)
    inset=_material('Shadowed gasket',(.004,.005,.006),.20,.48)
    coated=_material('Painted spar',(.010,.011,.013),.48,.38)
    hose_mat=_material('Hose rubber',(.006,.008,.010),.03,.62)
    steel=_material('Bright plated bolts',(.34,.36,.38),.82,.24)
    collar=_material('Machined shoulder',(.125,.120,.114),.72,.27)
    cover_cast=_material('Graphite cast cover',(.030,.032,.035),.60,.40)
    cover_edge=_material('Machined cover edge',(.092,.097,.103),.78,.23)
    cover_fastener=_material('Dark cover fastener',(.085,.089,.094),.78,.23)
    cover_shoulder=_material('Graphite cover shoulder',(.039,.041,.045),.68,.30)
    cover_face=_material('Satin aluminum cover face',(.067,.071,.077),.76,.30)
    cover_bolt=_material('Cover bolt steel',(.30,.32,.34),.84,.22)
    mats=[cast,lid,inset,coated,hose_mat,steel,collar,
          cover_cast,cover_edge,cover_fastener,cover_shoulder,cover_face,cover_bolt]
    engine=_Mesh('engine.Crankcase and looms',bpy.context.scene.collection,mats)
    frame=_Mesh('frame.Spars and gussets',bpy.context.scene.collection,mats)
    def head(mesh,x,h,z,r=3.2):
        sign=1 if z>0 else -1
        tiers=((-3,3,1.70,cover_cast,16),
               (0,1,1.12,cover_shoulder,16),
               (1,1.3,.92,cover_bolt,12),
               (2.3,.2,.36,cover_fastener,6)) if mesh is engine else (
               (-3,3,1.85,coated,16),(0,1,1.17,collar,16),
               (1,2,1,steel,12),(3,.2,.46,inset,6))
        for offset,length,scale,mat,n in tiers:
            mesh.cylinder(point(x,h,z+sign*offset),point(x,h,z+sign*(offset+length)),r*scale*U,mat,n)
    def cover(cx,ch,d,shape,bolts,radius,mat,cap_offset=(0,0)):
        # Interpolate the asymmetrical gasket line into the circular crown,
        # then roll over into a gently dished cap. Different rings create
        # highlights along the lip without a stack of flat concentric discs.
        xy=list(curve(shape,4,True))
        c=Vector((cx,ch))
        rows=[]
        # Keep the cover shell shallow against the crankcase. The former
        # 45 px projection depth made the assembled cover read like a sphere.
        root=d-29
        for depth,scale,blend in [(root,1,0),(d-11,1,0),(d-9,.985,0),(d-8,.95,.04),(d-7,.927,.19),(d-4,.94,.68),(d-1,.95,.94),(d,1,1)]:
            row=[]
            for v in xy:
                ray=v-c
                q=c+ray.lerp(ray.normalized()*radius,blend)*scale
                row.append(point(q.x,q.y,depth))
            rows.append(row)
        loft(engine,rows,cover_cast)
        for boss in bolts:head(engine,*boss,d-7)
        capx,caph=cx+cap_offset[0],ch+cap_offset[1]
        # Low, stepped cast transitions lead to a broad, nearly flat face.
        # The smaller covers keep distinct shoulders instead of tapering to
        # sphere-like points. Relief shape and depth are visual estimates.
        if radius>25:
            profile=[(0,.30,1.02,.99,cover_cast),
                     (.30,.54,.99,.965,cover_edge),
                     (.54,.72,.965,.93,inset),
                     (.72,1.08,.93,.90,cover_shoulder),
                     (1.08,1.30,.90,.875,cover_edge),
                     (1.30,1.46,.875,.86,cover_cast),
                     (1.46,2.15,.86,.86,cover_face)]
        else:
            profile=[(0,.22,1.01,.98,cover_cast),
                     (.22,.42,.98,.94,cover_edge),
                     (.42,.54,.94,.91,inset),
                     (.54,.78,.91,.88,cover_shoulder),
                     (.78,.90,.88,.87,cover_edge),
                     (.90,1.25,.87,.87,cover_face)]
        for z0,z1,r0,r1,m in profile:
            engine.cylinder(point(capx,caph,d+z0),point(capx,caph,d+z1),r0*radius*U,m,64,r1*radius*U)
        if radius>25:
            # The observed large cover has a broad recessed face and a distinct
            # inner circular shoulder. Keep the face plain: logo and hidden
            # casting marks are not inferred from this low-resolution profile.
            engine.torus_y(point(capx,caph,d+2.10),radius*.61*U,radius*.013*U,cover_edge,96,8)
    cover(677,424,113,[(626,402),(634,382),(657,368),(684,365),(709,373),(732,395),(731,416),(734,441),(721,464),(706,478),(684,482),(657,476),(625,460),(621,436)],
          [(631,385),(659,366),(707,376),(732,399),(733,441),(707,477),(625,460)],34,cover_face,cap_offset=(-1,-8))
    cover(742,477,103,[(710,473),(719,461),(740,435),(771,438),(781,454),(774,481),(765,505),(754,520),(733,518),(710,503)],
          [(710,499),(737,439),(769,440),(775,463),(766,488),(753,516)],19,lid)
    cover(796,487,92,[(771,476),(784,461),(802,459),(817,471),(818,486),(804,503),(785,512),(772,501)],
          [(787,462),(818,474),(781,499)],14,lid)
    # Fluted skirt, coolant, clutch cable and cast reinforcing beads.
    for j in range(4):
        hose(engine,[(654+20*j,496,77),(649+19*j,521,80),(642+18*j,548,73)],4.3,cast,12)
    for path,r,m in [
        ([(604,417,88),(617,382,82),(642,356,82),(697,355,82),(761,368,78),(816,404,71)],4.2,inset),
        ([(617,480,107),(649,495,109),(708,518,110),(754,533,107),(803,526,88),(831,503,80)],2.5,hose_mat),
        ([(636,483,110),(651,479,118),(661,456,121),(673,445,120)],2.7,collar),
        ([(618,479,107),(640,487,112),(650,485,116)],1.25,steel),
        ([(684,547,82),(674,534,82),(669,523,85),(659,520,87),(650,535,86),(647,554,83)],3.3,inset),
        ([(731,390,59),(791,360,60),(846,336,54),(877,338,62),(900,360,64)],9,cast),
        ([(697,364,61),(734,340,61),(789,332,68),(835,346,61),(865,367,66)],2.5,collar),
        ([(827,379,65),(846,405,70),(854,442,67),(869,463,58)],6.3,collar)]:
        hose(engine,path,r,m)
    for x,h,z in [(643,489,111),(689,511,109),(764,532,105),(654,470,119),(617,480,108),(831,503,81)]:
        engine.cylinder(point(x-2,h-1,z),point(x+2,h+1,z),3.7*U,cover_fastener,14)
    for s in (-1,1):
        def rail(coords,d,r,m):
            hose(frame,[(x,h,s*d) for x,h in coords],r,m,14)
        rail([(586,380),(631,353),(684,334),(751,321),(858,293),(930,273)],81,14,coated)
        rail([(617,365),(629,360),(669,346),(737,327),(845,302)],96,1.65,cast)
        rail([(752,321),(770,287),(793,264),(820,254),(898,235)],86,7.8,coated)
        rail([(616,340),(703,287),(774,245),(852,215),(899,197)],87,11,coated)
        rail([(638,351),(714,303),(790,255),(847,228),(907,201)],97,2.15,inset)
        rail([(666,347),(735,380),(796,419),(829,440),(840,464)],93,6,coated)
        rail([(644,347),(693,344),(753,336),(809,342),(869,360)],100,4.2,inset)
        rail([(798,276),(827,285),(891,305),(913,328),(925,381)],83,3.1,hose_mat)
        rail([(778,303),(799,285),(841,296),(903,317)],72,3.6,hose_mat)
        rail([(741,307),(778,308),(820,318),(846,339),(851,350)],67,1.6,collar)
        head(frame,757,321,s*101,5.5)
    engine.finish()
    frame.finish()
