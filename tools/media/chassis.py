"""Chassis and detail geometry for the assembled view. Coordinates in handbook projection units."""
from pathlib import Path
from scipy.interpolate import PchipInterpolator
import numpy as np, math, json, gzip, struct
from math import sin,cos,pi
G={'base':{},'archR':{},'archL':{}}; section='base'; part='base'
def tri(a,b,c,col): G[section].setdefault(part,[]).append([a,b,c,col])
def quad(a,b,c,d,col):tri(a,b,c,col);tri(a,c,d,col)
def mult(c,r):return [v*r for v in c]
dark=(38,46,55);black=(22,27,34);steel=(145,161,173);gray=(78,90,103);light=(201,211,221);white=(236,242,248);gold=(218,161,69);red=(246,60,38);aqua=(27,184,161)
def rod(a,b,r,c,n=16,r2=None):
 if r2==None:r2=r
 a,b=np.array(a),np.array(b);v=b-a;v=v/np.linalg.norm(v);u=np.cross(v,[0,0,1] if abs(v[2])<.9 else [1,0,0]);u/=np.linalg.norm(u);k=np.cross(v,u)
 for i in range(n+1):
  j=2*pi*i/n;w=u*cos(j)+k*sin(j);p=a+w*r;q=b+w*r2
  if i:quad(p,q,y,x,c);tri(a,p,x,c);tri(b,y,q,c)
  x,y=p,q
def cyl(x,y,z,z2,r,c,n=24,r2=None):rod([x,y,z],[x,y,z2],r,c,n,r2)
def ring(x,y,z,prof,c,N=72):
 for i in range(N+1):
  t=2*pi*i/N;a=[(x+r*cos(t),y+r*sin(t),z+b) for r,b in prof]
  if i:
   for j in range(1,len(a)):quad(last[j-1],a[j-1],a[j],last[j],c)
  last=a
def tube_collar(a,b,outer,inner,c,N=24):
 # Thin open exhaust lip framed normal to the muffler axis; coordinates are
 # still handbook projection units so it joins the existing can exactly.
 a,b=np.array(a,dtype=float),np.array(b,dtype=float);axis=b-a;axis/=np.linalg.norm(axis)
 seed=np.array([0.,0.,1.]) if abs(axis[2])<.9 else np.array([0.,1.,0.])
 u=np.cross(axis,seed);u/=np.linalg.norm(u);v=np.cross(axis,u)
 loops=[]
 for center,r in ((a,outer),(b,outer),(a,inner),(b,inner)):
  loops.append([center+r*(u*cos(2*pi*j/N)+v*sin(2*pi*j/N)) for j in range(N)])
 for j in range(N):
  k=(j+1)%N
  quad(loops[0][j],loops[0][k],loops[1][k],loops[1][j],c)
  quad(loops[2][j],loops[3][j],loops[3][k],loops[2][k],black)
  quad(loops[0][j],loops[1][j],loops[3][j],loops[2][j],c)
  quad(loops[0][k],loops[2][k],loops[3][k],loops[1][k],c)
def poly(points,z,h,c):
 a=[(x,y,z) for x,y in points];b=[(x,y,z+h) for x,y in points]
 def cross(p,q,t):return (q[0]-p[0])*(t[1]-p[1])-(q[1]-p[1])*(t[0]-p[0])
 for i in range(len(a)):quad(a[i-1],b[i-1],b[i],a[i],c)
 s=1 if sum(cross((0,0),a[i-1],a[i]) for i in range(len(a)))>0 else -1
 ids=list(range(len(a)))
 while len(ids)>2:
  for k,v in enumerate(ids):
   u,w=ids[k-1],ids[(k+1)%len(ids)]
   if cross(a[u],a[v],a[w])*s<=0:continue
   if any(all(cross(a[j],a[l],a[o])*s>=0 for j,l in ((u,v),(v,w),(w,u))) for o in ids if o not in (u,v,w)):continue
   tri(a[u],a[v],a[w],c);tri(b[u],b[v],b[w],c);ids.pop(k);break
  else:break
def pipe(P,z,r,c):
 for a,b in zip(P,P[1:]):rod([*a,z],[*b,z],r,c)
def bolt(x,y,z,r=6):
 cyl(x,y,z,z+2,r,dark,16);cyl(x,y,z+2,z+4,r*.75,light,12);cyl(x,y,z+4,z+5,r*.41,black,6)
dark=(26,24,29);black=(14,13,16);steel=(161,166,172);gray=(57,55,59);light=(210,213,220);white=(239,241,244);gold=(222,163,60);red=(183,6,15)
tire=(24,25,27);rubber=(14,15,18);carbon=(39,42,47);alloy=(133,137,142)
def skin(profile,col,res=46,n=32,ex=.77):
 X=np.linspace(profile[0][0],profile[-1][0],res)
 top,bot,width=PchipInterpolator(np.array(profile)[:,0],np.array(profile)[:,1:])(X).T
 def pw(u):return math.copysign(abs(u)**ex,u)
 for i,(x,y,b,d) in enumerate(zip(X,top,bot,width)):
  row=[(x,(y+b)/2+(b-y)/2*pw(cos(2*pi*j/n)),d*pw(sin(2*pi*j/n))) for j in range(n)]
  if i:
   for j in range(n):quad(last[j-1],row[j-1],row[j],last[j],col)
  last=row
def sweep(points,r,c,n=9):
 for a,b in zip(points,points[1:]):rod(a,b,r,c,n)
from road_wheels import wheel
part='rearWheel';wheel(260,55,ring,quad,tri,rod,poly)
part='frontWheel';wheel(1105,37,ring,quad,tri,rod,poly)
# Detailed fork, axle and calipers are exported into detail.glb.
part='swingarm'
# The rider-right casting is reconstructed in blender/swingarm.py.
for s in [-1]:
 poly([(242,518),(391,424),(469,381),(598,411),(591,478),(466,430),(413,445),(274,552),(239,548)],s*66,s*18,dark)
 pipe([(258,526),(400,439),(464,404),(586,433)],s*84,4,gray)
 cyl(260,533,s*54,s*91,17,gray,16)
 poly([(243,518),(302,504),(305,532),(253,547)],s*83,s*6,alloy)
 pipe([(248,533),(297,520)],s*90,6,black)
 pipe([(310,533),(436,480),(556,457)],s*66,10,dark)
 pipe([(423,486),(460,412)],s*68,10,dark)
 cyl(580,438,s*58,s*91,21,gray,16)
# Engine cases follow the inner fairing recess, closing the lower silhouette.
part='engine'
poly([(622,394),(673,359),(727,354),(779,329),(827,323),(906,294),(900,348),(855,396),(798,494),(762,531),(709,553),(642,562),(615,531)],-59,118,black)
part='engine'
for s in [-1,1]:
 poly([(555,436),(604,403),(693,406),(709,446),(806,452),(787,523),(702,540),(646,530),(579,556)],s*62,s*11,dark)
 pipe([(578,541),(646,517),(690,529),(756,533),(791,506)],s*76,4,gray)
 # Rider controls are part of the rearsets in swingarm.py and left_drive.py.
 # A second pad here would sit below each lever with no supporting shaft.
 for k in range(4):
  poly([(623+k*36,513),(631+k*36,508),(645+k*36,556),(638+k*36,556)],s*64,s*12,gray)
 for x,y in [(596,529),(627,520),(668,522),(723,538),(756,521),(779,504),(804,480),(796,418)]:
  cyl(x,y,s*68,s*89,5,alloy,8);cyl(x,y,s*89,s*90,2,black,6)

for s in [-1,1]:
 part='subframe'
 # Cast side webs taper beneath the seat. The central battery bay stays clear.
 poly([(351,239),(417,240),(508,247),(556,267),(630,312),(625,326),(585,350),(533,324),(393,265)],s*76,s*12,red)
 pipe([(359,241),(431,246),(507,252),(556,271),(622,315),(586,345),(517,313),(407,263),(359,241)],s*88,5,red)
 poly([(409,248),(464,253),(508,262),(483,272),(445,264)],s*88,s*3,black)
 poly([(507,280),(535,271),(577,306),(523,290)],s*88,s*3,black)
 pipe([(409,250),(474,257),(507,263),(484,274),(439,262),(409,250)],s*91,2,dark)
 pipe([(509,280),(534,273),(570,302),(509,280)],s*91,2,dark)
 for a,b in [(588,338),(624,317)]:cyl(a,b,s*86,s*96,7,light,12);cyl(a,b,s*95,s*97,3,dark,6)
 part='frame'
 pipe([(580,343),(768,245),(913,186)],s*59,18,dark)
 pipe([(581,345),(769,248),(914,189)],s*77,2.4,black)
 pipe([(838,374),(872,461),(856,524),(785,584),(510,598),(438,562)],s*25,15,(48,53,60))
part='engine'
poly([(469,597),(652,552),(842,578),(813,621),(492,628)],-49,96,dark)
# Cylinder block, airbox and rear wall of the intake duct, separately
# recessed within the perimeter frame. The spar and hose run in front.
skin([(638,355,382,1),(694,316,419,31),(758,283,443,48),(809,257,470,63),(878,239,397,53),(926,248,349,47),(967,280,331,36),(993,288,312,9)],black,63,32)
skin([(754,402,457,15),(798,385,513,53),(831,414,533,43),(845,434,514,35)],dark)
skin([(604,395,463,34),(654,379,563,60),(725,416,555,59),(785,478,542,54),(830,481,509,32)],black)
# The intake below the spar is dark. The crosswise bars in the early
# blockout projected through the airbox and looked like unattached fixings.
# tank, saddle
# Tank shoulders, seat, filler and independent passenger pad
part='tank'
skin([(553,213,226,5),(568,184,258,61),(589,158,274,85),(617,139,281,103),(663,120,276,119),(699,115,257,122),(729,117,239,122),(771,124,226,118),(816,139,214,108),(878,164,191,68),(895,179,183,5)],white,114,72,.79)
part='seat'
skin([(339,176,180,9),(363,181,206,48),(401,193,236,78),(433,201,247,88),(488,212,248,87),(536,216,263,81),(557,210,269,73),(600,244,250,16)],rubber,82,48)
part='tank'
skin([(547,222,225,2),(592,230,272,76),(632,246,294,91),(668,252,270,72),(705,241,245,4)],black)
part='passenger'
skin([(154,116,121,6),(164,114,126,16),(190,112,132,58),(230,114,145,76),
      (275,120,153,70),(310,127,160,42),(344,165,170,6)],black)
part='tailBody'
skin([(204,141,149,46),(250,145,176,65),(305,146,204,78),(348,164,208,72)],black)
# Curved seat-base bridge closes the open wedge between the two pads without
# changing either cushion's silhouette. Width tapers under the seat edges.
skin([(292,138,158,18),(305,140,166,34),(318,145,174,48),(331,152,185,55),
      (344,163,195,53),(358,174,205,40),(372,184,212,25)],dark,30,24)
# Tank seam to frame
part='tank'
for s in (-1,1):
 sweep([(565,251,s*56),(589,271,s*64),(630,282,s*77),(685,248,s*90),(780,215,s*94),(848,202,s*74)],3,dark)
 poly([(565,261),(611,275),(701,219),(789,214),(894,183),(888,205),(809,219),(755,241),(638,310)],s*76,s*14,black)

part='tank'
rod([700,119,0],[700,115,0],27,alloy,40)
rod([700,115,0],[700,114,0],19,dark,36)
for j in range(6):rod([700+22*cos(j*pi/3),116,22*sin(j*pi/3)],[700+22*cos(j*pi/3),114,22*sin(j*pi/3)],2,black,6)
# Left drivetrain is part of the Blender detail layer.
part='engine'
for s in (-1,1):
 def Z(a):return s*a
 poly([(560,386),(590,359),(628,341),(648,354),(614,391),(618,456),(634,523),(609,560),(589,522),(575,443)],Z(75),Z(14),dark)
 # Tapered mount where the upper casting meets the diagonal spar.
 cyl(629,360,Z(69),Z(91),11,dark,32,8)
 for x,y,r in [(597,467,12),(623,524,7),(629,360,5),(260,532,11)]:
  for h,q,col in [(90,1.18,black),(94,1,alloy),(98,.74,steel),(102,.45,dark)]:cyl(x,y,Z(h-4),Z(h),q*r,col,16)
 pipe([(490,284),(408,276),(363,322),(412,277)],Z(65),5,alloy)
 pipe([(490,284),(364,322)],Z(68),5,alloy)
 cyl(363,322,Z(63),Z(109),7,dark)
 for j in range(5):cyl(363,322,Z(79+j*6),Z(81+j*6),7,alloy,10)
 poly([(574,381),(634,320),(832,221),(926,184),(949,216),(839,249),(795,259),(748,296),(625,362)],Z(60),Z(22),black)
 poly([(423,242),(526,244),(649,294),(607,344),(514,301),(391,263)],Z(45),Z(28),black)
 # The hollow fairing stay around the intake is generated in headlamp-back.ts.
# Rear suspension is modelled separately from the radiator and header pipes.
# A dedicated core keeps repeated transparent fins off the wiring closeups.
# Inclined perimeter and tube spacing are estimates; no fin count inferred.
part='radiator'
# Keep the heat-exchanger core open across its width. Thin side tanks at
# either lateral edge carry the transverse tubes; a full-depth slab hid the
# tube ends and made the fins read as detached rods. Envelope remains within
# the former approx. +/-100 profile-unit width (mounts are still estimated).
core=[(890,347),(908,347),(867,576),(849,576)]
poly(core,-100,4,(30,32,35))
poly(core,96,4,(30,32,35))
# Transverse tubes run across the radiator width and terminate inside both
# side tanks. The face is dark graphite; exact material and fin pitch are
# not established by the available front photo.
for j in range(70):
 x=906.3-j*.581;y=349+3.26*j
 rod((x,y,-98),(x,y,98),.96,(52,55,59),8)
# Subtle diagonal ties connect the repeated channels inside the core outline.
for j in range(13):
 z=15*j-90
 rod((906.3,349,z),(866.2,574,z),1.05,(45,48,52),8)
for z in (-100,100):
 # Paired perimeter rails sit over the two side-tank edges and stay within
 # the existing longitudinal/width envelope.
 rod((904,347,z),(863,576,z),3.8,dark,10)
 rod((894,347,z),(853,576,z),3.8,dark,10)
# Upper/lower cross-width headers pass through and join both side tanks.
for x,y in ((899,347),(858,576)):
 rod((x,y,-100),(x,y,100),4.5,dark,10)
part='engine'
for j in [0,1,2]:
 sweep([(813,352,-33+j*34),(883,390,-33+j*34),(882,456,-33+j*34),(850,535,-33+j*34),(774,585,-33+j*34)],12,(144,119,89))
# External muffler is a separate assembly in blender/exhaust.py.
part='tailLamp'
pipe([(240,162),(223,181),(155,202),(103,228),(69,263)],0,5,black)
pipe([(69,263),(43,349)],0,4,black)
# The slim main arm meets the plate carrier at its upper corner. These
# projected corners come from the registered right profile; depth remains
# estimated from the dealer oblique view.
poly([(215,168),(247,179),(218,197),(72,265),(66,256)],-18,36,dark)
poly([(69,263),(80,269),(54,350),(43,345)],-50,100,black)
poly([(70,270),(77,274),(55,343),(48,339)],-40,80,gray)
poly([(70,277),(76,280),(72,290),(66,287)],-24,48,red)
# The two signal bodies are shared with the diagonally opposite front
# indicators in indicator.ts. Only the estimated transverse support stays here.
rod((103,228,-42),(103,228,42),4.5,dark)
part='tailLens'
# Rear three-quarter silhouette and the oblique MCN rear view constrain the
# visible lens, not the mounting dimensions. A narrowing lower rim, shallow
# central notch and swept corners replace the large exposed oval extrusion.
# Index the same perimeter on every row so the face, lip and return meet.
def lamp_row(x,h,wide,deep,bow):
 out=[]
 for k in range(64):
  angle=k*pi/32
  lateral,vertical=cos(angle),sin(angle)
  z=math.copysign(abs(lateral)**.46,lateral)
  v=math.copysign(abs(vertical)**.5,vertical)
  d=wide*z*(.835-.165*v)
  y=h+deep*(v-.18*max(v,0)**3*math.exp(-18*z*z)-.065*z*z)
  out.append((x+bow*z*z+v*deep*.40,y,d))
 return out
def ring_join(previous,row,col):
 for k in range(64):
  quad(previous[k-1],previous[k],row[k],row[k-1],col)
def cap(row,centre,col):
 for k in range(64):tri(row[k-1],row[k],centre,col)
# Shaded optical bands suggest the refracting surface. They do not represent
# a measured LED layout. The return is mostly hidden under the bodywork.
wine=(99,6,19);ruby=(155,5,26);rim=(71,6,16)
last=lamp_row(129,127,3,1,0)
cap(last,(128.9,127,0),wine)
for x,h,w,b,z,c in [
 (129.3,127,13,4,1,wine),(129.9,127,22,7,3,(129,5,26)),
 (130.4,127,27,9,5,ruby),(130.8,127,29,10,6,(199,14,35)),
 (131.6,127,30,11,7,wine),(132.5,127,32,12,7.5,(191,7,23)),
 (134,127,34,12,8,rim),(136,127,34.7,12.3,8,(59,7,13)),
 (139,128,35,12,8,(134,8,24)),(147,132,36,12,8,wine),
 (154,137,33,10,7,rim),(165,142,28,8,5,rim),
 (187,151,23,7,3,rim),(203,156,15,6,1,rim),
 (214,162,8,4,0,rim)]:
 if x>147:
  part='tailHousing'
  c=dark if x<165 else black
 row=lamp_row(x,h,w,b,z)
 ring_join(last,row,c)
 last=row
cap(last,(214,162,0),black)
# Traced rear lamp shells and subframe use independent service geometry.
# central intake and support behind screen
part='ramAir'
poly([(1118,202),(1163,200),(1188,210),(1180,220),(1125,220)],-28,56,black)
poly([(1135,205),(1160,204),(1175,211),(1167,216),(1138,215)],-25,50,(10,12,15))
# A rounded return runs outside each gold fork leg, then curves back
# into the rear of the reflector casing. The width is inferred from
# model clearance and must not be treated as an OEM dimension.
def mask_return(sign):
 # Longitudinal station, top and bottom of side silhouette, lateral
 # centre, half thickness. Narrow the aft tip instead of a flat plate.
 sections=np.array([
  (866,247,249,87,1),(883,238,252,88,4),(910,222,256,89,5),
  (923,220,257,89,5.5),(970,217,255,88,5.5),(995,210,253,87,5),
  (1010,202,251,85,5),(1030,192,248,80,5),(1050,198,245,77,5),
  (1062,202,241,76,4),(1071,205,220,75,3),(1074,207,209,75,1)
 ],dtype=float)
 interp=PchipInterpolator(sections[:,0],sections[:,1:])
 def rounded(x):return math.copysign(abs(x)**.42,x)
 count=16
 for i,x in enumerate(np.linspace(sections[0,0],sections[-1,0],39)):
  top,bottom,offset,radius=interp(x)
  mid=(top+bottom)/2
  row=[]
  for j in range(count):
   angle=sign*2*pi*j/count
   row.append((x,mid+(bottom-mid)*rounded(cos(angle)),sign*(offset+radius*rounded(sin(angle)))))
  for j in range(count):
   if not i:tri(row[j],row[j-1],(x,mid,sign*offset),black)
   else:quad(prev[j-1],prev[j],row[j],row[j-1],black)
  prev=row
 for j in range(count):tri(row[j-1],row[j],(x,mid,sign*offset),black)
for s in [-1,1]:
 part='frontMask'
 mask_return(s)
 # Lower shield belongs to the stationary engine-side context.
 # This isolated patch must never follow the headlamp shroud.
 part='frame'
 poly([(849,405),(880,365),(913,344),(911,393),(889,442),(863,468)],s*62,s*10,dark)

# Lighting, canopy and mirror assemblies use native curved surfaces.
part='cockpit'
poly([(1016,179),(1027,155),(1050,134),(1063,145),(1071,172),(1055,198),(1037,193)],-47,94,black)
rod((1049,165,0),(1036,154,0),25,gray,32)
rod((1036,154,0),(1033,152,0),22,black,32)
# Pack faces with quantized coordinates, independent of the renderer.
data=bytearray(); ranges=[]
order=('base','rearWheel','frontWheel','frontSuspension','swingarm','frame','engine','radiator','subframe','tank','seat','passenger','tailBody','drivetrain','rearSuspension','exhaust','tailLamp','tailLens','tailHousing','frontMask','ramAir','headlight','cockpit')
all_parts=[]
for part_name in order:
 faces=G['base'].get(part_name,[])
 if not faces: continue
 start=len(all_parts)
 all_parts.extend(faces)
 ranges.append({'id':part_name,'start':start,'end':len(all_parts)})
a=np.array(all_parts,dtype='f')
xyz=np.round(a[:,:3]*20).astype('<i2')
col=a[:,3].astype('uint8')
data+=struct.pack('<I',len(xyz))+xyz.tobytes()+col.tobytes()
Path('public/cad').mkdir(parents=True,exist_ok=True)
Path('public/cad/chassis.bin').write_bytes(gzip.compress(data,compresslevel=8,mtime=0))
Path('public/cad/chassis-groups.json').write_text(json.dumps({
 'sections':{'base':ranges},
 'coordinateUnits':'handbook projection units; 845 longitudinal units = 1375 mm',
 'seatHardware':{
  'riderSeat':'two fasteners beneath padding; exact locations are not dimensioned in available manual/profile',
  'passengerSeat':'left-side lock near passenger footrest mounting rail; exact coordinates not dimensioned',
  'battery':'beneath rider seat; exact case envelope is not dimensioned in available manual/profile',
  'source':'Triumph Daytona 675/675 R Owner Handbook 3854145-EN, seat and battery procedures',
  'coordinateConfidence':'not established from the supplied single side profile; do not use as drilling coordinates',
 }
},ensure_ascii=False,indent=2))
