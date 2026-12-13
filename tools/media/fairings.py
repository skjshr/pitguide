"""Parametric side shells. Reference pixels, not manufacturing dimensions.
Run with --master for the denser local master. The *.glb axes are metres, Y up.
"""
from pathlib import Path
from registration import DATA, UNIT_M, X0, H0
from returns import returns
from panel_surface import THICKNESS_MM, FRAME_HOLE_RADIUS, JOINT_HOLE_RADIUS, SEATS, lateral
import sys, struct, json
import numpy as np
import shapely as sh
from shapely.geometry import LineString, Point, Polygon

master = '--master' in sys.argv
pitch = 2.25 if master else 7.0
scale = UNIT_M
# Side view fitted to the wheel centres in the 2014 1000PS right profile.
# Occluded contours and normal depth are artistic estimates.
from contours import upper as top, lower, slot, duct, rib, sill
def rounded(points, r):
    return Polygon(points).buffer(-r,quad_segs=4).buffer(r,quad_segs=4)
def panel(points, holes):
    p = rounded(points,.8)
    for x,y,r in holes:
        p=p.difference(Point(x,y).buffer(r,quad_segs=7))
    return p
shells = {
    # Two separate openings beneath the stalk: the circular fixing and
    # oblong wiring exit are visible on a bare RH panel. Sizes estimated.
    'upper':panel(top,[(784,379,FRAME_HOLE_RADIUS),(1007,336,2.4)])
        .difference(LineString([(1014.2,336),(1019,336)]).buffer(3.3,quad_segs=9)),
    'lower':panel(lower,[(682,570,FRAME_HOLE_RADIUS)]).difference(rounded(slot,1.4)),
    'duct':rounded(duct,.75),
    'rib':rounded(rib,.85),
    'sill':rounded(sill,.8),
    'ventBack':rounded([(688,596),(859,539),(830,579),(781,605)],1.6),
}
# Dark return visible on the removed RH panel. The narrow inner lip and
# its leading cheek follow the same surface as the upper. Keep the back
# open around the wiring and leave all unconfirmed fixing bosses out.
backing=rounded([
    (833,255),(858,256),(930,265),(997,275),(1066,285),(1127,293),
    (1110,310),(1076,337),(1054,349),(1030,364),(1000,389),(967,420),
    (944,445),(924,495),(918,497),(911,487),(919,444),(940,407),
    (949,376),(957,347),(968,326),(999,309),(1013,296),(988,286),
    (930,276),(860,263)],3.1)
shells['backing']=backing.difference(LineString([(1003,336),(1023,336)]).buffer(11,quad_segs=10))
# A separate, nearly horizontal return under the cockpit. Register the
# outer edge to the same curve as the painted wing. Only the count of
# fixings is documentary; the plan, slope and hole sizes are model fits.
cockpit = json.loads((DATA/'cockpit.json').read_text('utf8'))
top_x,top_h = zip(*top[:1+np.argmax(np.array(top)[:,0])])
def flange_h(x):
    return np.interp(x,top_x,top_h)+1

edge=[(x,lateral('upper',x,flange_h(x))-.94) for x in range(831,1112,3)]
plan=[*edge,(1111,110),(1090,107),(1076,107),(1068,110),(1036,114),
      (982,122),(960,122),(946,123),(914,126),(868,126),(850,124),
      (840,124),(832,131)]
shells['flange']=panel(plan,[(x,z,2.34) for x,h,z in cockpit['fixings']])

# The undertray is authored in plan, using the same skin and thickness
# model as the sides. R and L overlap at the two documented joining screws.
# Overlap order and cross sections are estimates. No extra screws inferred.
tray=json.loads((DATA/'undertray.json').read_text('utf8'))
for side in ('R','L'):
    outer=[(x,lateral('lower',x,624)-.5) for x in range(502,904,4)]
    plan=[(502,outer[0][1]),*tray['innerEdge'],*reversed(outer)]
    shells['belly'+side]=panel(plan,[(x,z,JOINT_HOLE_RADIUS) for x,_,z in tray['fixings']])
# Illustrative locating geometry. The tongue is integral with the moving
# flange. Its short mating ledge stays with the nose; it is not a third lug.
def lugs(outline,r):
    return sh.union_all([rounded([(a+x,b+h) for x,h in outline],r)
                         for a,b,_ in cockpit['lugs']])
shells['hooks']=lugs(cockpit['tongueProfile'],.64)
# Return up to the inside of the fixed nose. Leave the rear of each
# channel open so the tongues can clear both lips in the rearward stroke.
shells['slotBridge']=lugs(cockpit['socketProfile'],.46)
def surface(name,x,h):
    if name=='flange':
        # (x, h) are plan coordinates (forward, right). Vertex winding for
        # the side profile also faces upwards after this axis exchange.
        return np.array([x-X0,H0-flange_h(x),h])*scale
    if name.startswith('belly'):
        edge=lateral('lower',x,624)
        ratio=min(1,abs(h)/edge)
        height=624+3.3*(1-ratio**3)
        if name=='bellyL':height-=2.1*max(0,min(1,(32-h)/18))
        return np.array([x-X0,H0-height,h])*scale
    if name in ('hooks','slotBridge'):
        a,b,z=min(cockpit['lugs'],key=lambda lug:abs(lug[0]-x))
        # z is the outer surface of the tab. The socket forms a transverse
        # crosspiece between the painted nose and the locating hook.
        if name=='hooks':
            d=z+.83
        else:
            t=np.clip((x-a-18)/6,0,1)
            # Local nose cheek fitted to the inward side of the mask,
            # sampled in the same projection at each end of the slot.
            cheek=(128.2-.19*(x-1064)-.17*(h-b+6)) if a>1000 else 143.75
            d=(1-t)*(z+3.25)+t*cheek
    elif name=='backing':
        d=lateral('upper',x,h)-2.28 - 3.7*np.exp(-((x-996)/41)**2-((h-322)/49)**2)
    else:
        d=lateral(name,x,h)
    return np.array([x-X0,H0-h,d])*scale
def mesh(name,p):
    xy=[];ids={};faces=[]
    def vid(x,y):
        key=round(x,6),round(y,6)
        if key not in ids:
            ids[key]=len(xy)
            xy.append(key)
        return ids[key]
    x0,y0,x1,y1=p.bounds
    step=min(pitch, 1.65 if master else 3.6) if name in ('upper','rib','duct','flange','hooks','slotBridge') else pitch
    xs,ys=np.arange(x0,x1+step,step),np.arange(y0,y1+step,step)
    if name in SEATS:
        # Retain the flat seating land in the lightweight mesh too.
        x,h,_=SEATS[name]
        cuts=np.arange(-5,6)
        xs,ys=np.union1d(xs,x+cuts),np.union1d(ys,h+cuts)
    xx,yy=np.meshgrid(xs,ys)
    cells=sh.box(xx[:-1,:-1],yy[:-1,:-1],xx[1:,1:],yy[1:,1:]).ravel()
    elements=sh.get_parts(sh.intersection(cells[sh.intersects(cells,p)],p))
    tris=sh.get_parts(sh.constrained_delaunay_triangles(elements[sh.area(elements)>1e-8]))
    for tri in tris:
        a,b,c=list(tri.exterior.coords)[:3]
        if sh.is_ccw(tri.exterior)!=name.startswith('belly'): b,c=c,b
        f=tuple(vid(*v) for v in (a,b,c))
        if len(set(f))==3: faces.append(f)
    outer=np.array([surface(name,*v) for v in xy])
    f=np.array(faces,dtype=int)
    n=normals(outer,f)
    thickness=THICKNESS_MM/1000
    if name=='slotBridge':
        thickness=(outer[:,2:3] - np.where((outer[:,0:1]/scale+X0)>970,
                     cockpit['lugs'][0][2]-4,cockpit['lugs'][1][2]-4)*scale)
    inner=outer-thickness*n
    rim=set()
    for a,b,c in faces:
        for edge in ((a,b),(b,c),(c,a)):
            if edge[::-1] in rim: rim.remove(edge[::-1])
            else: rim.add(edge)
    count=len(outer)
    assert all(np.isfinite(outer.ravel())) and len(rim)>0
    # Separate edge loops keep the shell highlights off the inner wall.
    ri=sorted(set(k for edge in rim for k in edge))
    local={v:2*count+i for i,v in enumerate(ri)}
    ring=[]
    for e in sorted(rim):
        a,b=map(local.get,e)
        ring.extend([[b,a,a+len(ri)],[b,a+len(ri),b+len(ri)]])
    verts=np.vstack([outer,inner,outer[ri],inner[ri]])
    idx=np.vstack([f,f[:,::-1]+count,ring])
    joint=name in ('hooks','slotBridge','bellyR','bellyL')
    if not joint and name not in ('upper','duct','rib','backing','lower'):
        return verts,idx,normals(verts,idx)
    # Round the rim using a quarter circle on either side of the wall.
    # A one-sided fillet advances into the void by less than half a mm.
    # Use profile tangents instead of triangle normals at the tight turns.
    tangent=np.zeros_like(outer)
    for a,b in sorted(rim):
        segment=outer[b]-outer[a]
        unit=segment/max(np.linalg.norm(segment),1e-12)
        tangent[a]+=unit
        tangent[b]+=unit
    edge=np.cross(tangent[ri],n[ri])
    edge/=np.maximum(1e-12,np.linalg.norm(edge,axis=1,keepdims=True))
    width=.00024 if joint else .00043
    steps=4 if master else 2
    theta=np.linspace(0,np.pi/2,steps+1)
    loops=[];directions=[]
    for front,angles in ((True,theta),(False,theta[::-1])):
        base,side=(outer[ri],n[ri]) if front else (inner[ri],-n[ri])
        for angle in angles:
            normal=side*np.cos(angle)+edge*np.sin(angle)
            loops.append(base+width*(normal-side))
            directions.append(normal)
    ring=np.asarray(ring)
    idx=np.vstack([f,f[:,::-1]+count,*[ring+k*len(ri) for k in range(len(loops)-1)]])
    return np.vstack([outer,inner,*loops]),idx,np.vstack([n,-n,*directions])
def normals(points,faces):
    a,b,c=points[faces].transpose(1,0,2)
    vec=np.cross(b-a,c-a)
    n=np.zeros_like(points)
    for k in faces.T: np.add.at(n,k,vec)
    return n/np.maximum(1e-18,np.linalg.norm(n,axis=1,keepdims=True))

doc={'asset':{'version':'2.0','generator':'Pit Guide / estimated fairings'},
     'scenes':[{'nodes':[]}],'scene':0,'nodes':[],'meshes':[],'accessors':[],'bufferViews':[]}
buf=bytearray()
def add(data,idx=False):
    a=data.astype('<u4' if idx else '<f4')
    view=dict(buffer=0,byteOffset=len(buf),byteLength=a.nbytes,target=34963 if idx else 34962)
    doc['bufferViews'].append(view)
    acc=dict(bufferView=len(doc['bufferViews'])-1,componentType=5125 if idx else 5126,
             count=a.size if idx else len(a),type='SCALAR' if idx else 'VEC3')
    if not idx:acc.update(min=a.min(axis=0).tolist(),max=a.max(axis=0).tolist())
    doc['accessors'].append(acc)
    buf.extend(a.tobytes())
    return len(doc['accessors'])-1
for name,p in shells.items():
    v,i,n=mesh(name,p)
    for web,cells in returns(name,surface,master):
        n=np.vstack([n,normals(web,cells)])
        i=np.vstack([i,cells+len(v)])
        v=np.vstack([v,web])
    print(name,len(v),len(i),flush=True)
    primitive=dict(attributes={'POSITION':add(v),'NORMAL':add(n)},indices=add(i,True))
    doc['meshes'].append(dict(name=name,primitives=[primitive]))
    doc['scenes'][0]['nodes'].append(len(doc['nodes']))
    doc['nodes'].append(dict(name=name,mesh=len(doc['meshes'])-1))
doc['buffers']=[dict(byteLength=len(buf))]
header=json.dumps(doc,separators=(',',':')).encode()
header+=b' '*(-len(header)%4)
data=struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(buf),len(header),b'JSON')
path=Path('render/master.glb' if master else 'public/cad/fairing.glb')
path.parent.mkdir(exist_ok=True)
path.write_bytes(data+header+struct.pack('<I4s',len(buf),b'BIN\0')+buf)
