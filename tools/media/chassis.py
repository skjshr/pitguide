"""Chassis and detail geometry for the assembled view. Coordinates in handbook projection units."""
from pathlib import Path
from scipy.interpolate import PchipInterpolator
import numpy as np, math, json, gzip, struct
from math import sin,cos,pi
G={}; group='base'
def tri(a,b,c,col): G.setdefault(group,[]).append([a,b,c,col])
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
dark=(31,35,41);black=(19,22,28);steel=(161,166,172);gray=(71,76,82);light=(210,213,220);white=(239,241,244);gold=(222,163,60);red=(204,17,33)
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
def wheel(x,d):
 y=533
 prof=[(138,-d*.78),(150,-d*.94),(157,-d)]
 prof.extend((157+35*cos(t),d*sin(t)) for t in np.linspace(-pi/2,pi/2,21)[1:-1])
 prof.extend([(157,d),(150,d*.94),(138,d*.78),(138,-d*.78)])
 ring(x,y,0,prof,tire,128)
 ring(x,y,0,[(138,-d*.83),(138,d*.83),(148,d*.87),(148,-d*.87),(138,-d*.83)],dark,112)
 for s in (1,-1):
  ring(x,y,s*d*.88,[(142,-1),(143.5,1),(146,1),(147,-1)],red,112)
  ring(x,y,s*d*.95,[(155,-1),(156,1),(157,0)],rubber,112)
  for j in range(30):
   path=[]
   for f in np.linspace(.1,1.12,9):
    a=j*pi/15+.12*f*f+.025*s;r=157+35*cos(f)+.15
    path.append([x+r*cos(a),y+r*sin(a),s*d*sin(f)])
   for a,b in zip(path,path[1:]):
    q=[-sin(j*pi/15)*1.7,cos(j*pi/15)*1.7,0]
    quad(a,b,np.add(b,q),np.add(a,q),rubber)
 for j in range(5):
  a=j*2*pi/5-.5
  def pt(r,u,z=0):return [x+r*cos(a+u),y+r*sin(a+u),z]
  for i in [-1,1]:
   pts=[pt(18,0),pt(63,.11),pt(94,.15+i*.1),pt(121,.17+i*.24),pt(145,.20+i*.4)]
   for k,(v,w) in enumerate(zip(pts,pts[1:])):rod(v,w,[12,9,7,6][k],dark,10,[9,7,6,6][k])
 cyl(x,y,-d,d,27,dark)
 for s in ((1,-1) if x>900 else (1,)):
  z=s*(d+2);R=99 if x>900 else 71
  ring(x,y,z,[(R-21,-2),(R,-2),(R,2),(R-21,2),(R-21,-2)],steel,100)
  ring(x,y,z,[(R-23,-2),(R-23,2),(R-20,2)],alloy)
  for j in range(9):
   a=2*pi*j/9;X=x+(R-21)*cos(a);Y=y+(R-21)*sin(a)
   for i in (-1,1):rod([x+30*cos(a+i*.28),y+30*sin(a+i*.28),z],[X,Y,z],5,gray,6,4)
   cyl(X,Y,z-4,z+4,5,alloy,10);cyl(X,Y,z-5,z+5,2,dark,8)
  for j in range(48):
   a=pi*j/24;r=R-7-(j%3)*4
   cyl(x+r*cos(a),y+r*sin(a),z-2.6,z+2.6,2.3,dark,7)
wheel(260,55);wheel(1105,37)
for s in [-1,1]:
 z=s*60;rod([955,175,z],[1105,533,z],15,steel)
 rod([945,150,z],[1044,385,z],20,gold);rod([1027,345,z],[1046,390,z],22,gray)
 rod([1083,484,z],[1105,533,z],20,dark);cyl(1105,533,z,z+s*20,17,steel);bolt(1105,533,z+20,12)
 # Monobloc brake caliper, axle carrier and fork-end brace
 poly([(1012,476),(1030,454),(1058,471),(1061,500),(1080,519),(1108,513),(1117,534),(1093,553),(1034,547),(1015,529)],s*58,s*14,alloy)
 poly([(1017,472),(1031,460),(1049,482),(1046,514),(1037,531),(1014,519)],s*69,s*9,gray)
 pipe([(1064,532),(1081,541),(1103,528)],s*74,3,gray)
 cyl(1105,533,s*78,s*92,15,gray,12)
 for x,y in [(1019,477),(1030,526),(1051,510),(1094,537)]:cyl(x,y,s*73,s*83,4,black,6)

 poly([(242,518),(391,424),(469,381),(598,411),(591,478),(466,430),(413,445),(274,552),(239,548)],s*66,s*18,dark)
 pipe([(258,526),(400,439),(464,404),(586,433)],s*84,4,gray)
 cyl(260,533,s*54,s*91,17,gray,16)
 poly([(243,518),(302,504),(305,532),(253,547)],s*83,s*6,alloy)
 pipe([(248,533),(297,520)],s*90,6,black)
 pipe([(310,533),(436,480),(556,457)],s*66,10,dark)
 pipe([(423,486),(460,412)],s*68,10,dark)
 cyl(580,438,s*58,s*91,21,gray,16)
# Engine cases follow the inner fairing recess, closing the lower silhouette.
poly([(549,373),(584,294),(858,175),(951,169),(894,336),(831,437),(786,531),(713,560),(642,570),(583,563),(563,515)],-67,134,black)
for s in [-1,1]:
 poly([(555,436),(604,403),(693,406),(709,446),(806,452),(787,523),(702,540),(646,530),(579,556)],s*62,s*11,dark)
 pipe([(578,541),(646,517),(690,529),(756,533),(791,506)],s*76,4,gray)
 pipe([(565,493),(584,539),(578,559),(606,568),(681,548),(705,543)],s*97,4,alloy)
 pipe([(553,450),(538,470),(524,507),(485,497),(494,453)],s*102,5,dark)
 pipe([(493,490),(526,484),(561,521)],s*109,3,alloy)
 cyl(509,482,s*78,s*106,8,dark)
 for k in range(4):
  poly([(623+k*36,513),(631+k*36,508),(645+k*36,556),(638+k*36,556)],s*64,s*12,gray)
 for x,y in [(596,529),(627,520),(668,522),(723,538),(756,521),(779,504),(804,480),(796,418)]:
  cyl(x,y,s*68,s*89,5,alloy,8);cyl(x,y,s*89,s*90,2,black,6)

for s in [-1,1]:
 pipe([(312,202),(427,278),(550,338),(601,302),(425,258),(312,202)],s*58,9,red)
 pipe([(410,249),(505,266),(555,315),(480,280),(410,249)],s*58,6,red)
 pipe([(580,343),(768,245),(913,186)],s*59,19,gray)
 pipe([(601,349),(768,259),(913,200)],s*62,7,dark)
 pipe([(838,374),(872,461),(856,524),(785,584),(510,598),(438,562)],s*25,18,(158,132,102))
poly([(469,597),(652,552),(842,578),(813,621),(492,628)],-49,96,dark)
poly([(342,490),(359,468),(383,462),(576,549),(544,594),(476,592)],80,50,steel)
poly([(337,490),(355,466),(380,464),(368,502)],130,5,dark)
pipe([(367,504),(479,584),(545,588)],134,4,light)
poly([(484,399),(603,447),(557,465),(411,435),(381,423)],76,14,steel)
pipe([(570,507),(531,418),(405,430),(550,472),(570,507)],108,7,steel)
cyl(534,463,83,151,9,gray)
for x,y,r in [(669,420,67),(733,477,39),(788,485,27)]:
 for z,R,col in [(48,1.1,steel),(66,1,dark),(83,.86,gray),(87,.74,dark),(91,.47,gray)]:cyl(x,y,z,z+8,R*r,col,32)
 for j in range(8):bolt(x+r*cos(j*pi/4),y+r*sin(j*pi/4),76,4)
for y in range(322,449,9):rod([803,y,-65],[855+(y-322)*.22,y,62],4,steel,6)
# tank, saddle
# Tank shoulders, seat, filler and independent passenger pad
skin([(546,222,226,2),(560,189,256,59),(590,151,277,82),(629,124,294,106),(679,112,266,119),(715,115,245,122),(792,135,215,112),(879,161,189,73),(906,179,181,3)],white,62,48)
skin([(547,222,225,2),(592,230,272,76),(632,246,294,91),(668,252,270,72),(705,241,245,4)],black)
skin([(288,135,137,3),(326,137,195,76),(363,168,223,89),(426,200,243,84),(511,216,256,76),(550,214,260,73),(594,245,251,2)],tire)
skin([(204,141,149,46),(305,146,204,78),(373,178,240,84),(423,211,252,76),(511,236,264,73),(572,247,279,68),(607,273,279,21)],black)
# Tank seam to frame
for s in (-1,1):
 sweep([(565,251,s*56),(589,271,s*64),(630,282,s*77),(685,248,s*90),(780,215,s*94),(848,202,s*74)],3,dark)
 poly([(701,239),(847,185),(922,174),(896,248),(809,273),(744,286)],s*65,s*18,gray)
 poly([(715,248),(869,203),(930,194),(897,222),(782,273)],s*81,s*5,dark)

skin([(148,113,114,20),(187,109,130,61),(251,113,150,76),(291,121,154,71),(320,141,150,24)],dark)
rod([700,114,0],[700,108,0],27,alloy,40)
rod([700,108,0],[700,107,0],19,dark,36)
for j in range(6):rod([700+22*cos(j*pi/3),109,22*sin(j*pi/3)],[700+22*cos(j*pi/3),106,22*sin(j*pi/3)],2,black,6)
# Left drive, tensioners and rear sprocket
ring(260,533,-67,[(53,-3),(71,-3),(71,3),(53,3),(53,-3)],gray)
for j in range(6):
 a=j*pi/3
 rod((260,533,-66),(260+59*cos(a),533+59*sin(a),-66),7,alloy,8)
for j in range(1,37):
 a=pi*.5+pi*j/36
 cyl(260+70*cos(a),533+70*sin(a),-74,-63,4,steel,7)
for x0,y0,x1,y1 in [(250,463,617,442),(255,603,616,497)]:
 for j in range(34):
  x=x0+(x1-x0)*j/34;y=y0+(y1-y0)*j/34
  rod([x,y,-70],[x+(x1-x0)/33,y+(y1-y0)/33,-70],5,dark,6)
  cyl(x,y,-76,-64,3,alloy,7)
# Engine covers, radiator, transmission, brake lines and controls
for s in (-1,1):
 def Z(a):return s*a
 for x,y,r in ([(732,439,58),(670,421,36)] if s<0 else [(669,420,53),(733,477,32),(786,484,21)]):
  cyl(x,y,Z(62),Z(97),r,gray,48)
  cyl(x,y,Z(96),Z(104),r*.85,dark,48,r*.72)
  ring(x,y,Z(104),[(r*.55,0),(r*.55,2),(r*.58,2),(r*.59,0)],gray)
  for j in range(8):
   t=j*pi/4;cyl(x+cos(t)*r*.91,y+sin(t)*r*.91,Z(97),Z(102),3.1,steel,6)
 poly([(548,340),(595,303),(633,314),(612,392),(607,512),(579,558),(559,517)],Z(75),Z(18),dark)
 for x,y,r in [(564,435,21),(597,507,13),(594,347,12),(629,324,9),(509,482,7),(409,433,6),(260,532,14),(1105,533,13)]:
  for h,q,col in [(90,1.18,black),(94,1,alloy),(98,.74,steel),(102,.45,dark)]:cyl(x,y,Z(h-4),Z(h),q*r,col,16)
 for x,y in [(1033,483),(1042,521)]:
  cyl(x,y,Z(53),Z(76),17,gray,18)
  cyl(x,y,Z(76),Z(80),10,steel,12)
  cyl(x,y,Z(80),Z(81),6,dark,8)
 for d in [-4,1,6]:pipe([(946,175),(989,254),(1039,391),(1042,435),(1028,479)],Z(72+d),1.9,black)
 for d in [184,196,329,351,367,381]:
  x=955+(d-175)*.42
  rod([x,d,Z(60)],[x+2,d+5,Z(60)],22,black if d>320 else alloy)
 rod([943,163,Z(12)],[893,190,Z(114)],9,gray)
 rod([893,190,Z(112)],[871,205,Z(202)],12,tire)
 for j in range(11):rod([892-1.9*j,191+1.3*j,Z(113+8*j)],[891-1.9*j,192+1.3*j,Z(115+8*j)],12.5,rubber)
 rod([870,206,Z(201)],[868,208,Z(213.5)],11,black)
 sweep([(918,182,Z(111)),(931,192,Z(127)),(916,205,Z(192)),(903,209,Z(202))],3,alloy)
 pipe([(469,443),(514,449),(541,437),(568,486),(480,455),(464,454)],Z(112),5,alloy)
 cyl(493,454,Z(105),Z(163),7,gray)
 for j in range(7):cyl(493,454,Z(123+j*6),Z(125+j*6),8,steel,10)
 pipe([(490,284),(408,276),(363,322),(412,277)],Z(65),5,alloy)
 pipe([(490,284),(364,322)],Z(68),5,alloy)
 cyl(363,322,Z(63),Z(109),7,dark)
 for j in range(5):cyl(363,322,Z(79+j*6),Z(81+j*6),7,alloy,10)
 pipe([(365,235),(435,245),(497,261),(446,269),(386,247),(430,249)],Z(80),5,red)
 poly([(552,304),(662,256),(806,211),(915,172),(953,203),(832,244),(676,337),(607,399)],Z(60),Z(22),dark)
 pipe([(573,315),(772,236),(915,183)],Z(82),6,gray)
 poly([(423,242),(526,244),(649,294),(607,344),(514,301),(391,263)],Z(45),Z(28),black)
 poly([(877,162),(956,143),(1040,172),(1077,239),(971,271),(838,247)],Z(6),Z(81),dark)
# Coil-over, spring seat, piston and eyelets
rod((521,315,0),(574,449,0),12,gray,24)
rod((519,313,0),(536,358,0),20,gold,24)
rod((563,425,0),(571,447,0),25,alloy,24)
spring=[]
for j in range(113):
 a=j*2*pi/14
 spring.append((533+.31*j+21*cos(a),353+.65*j-8.5*cos(a),22*sin(a)))
sweep(spring,3.5,gold,7)
rod((574,449,-69),(574,449,69),12,dark,16)

for j in range(29):
 x=909-j*1.4;y=349+8*j
 rod((x,y,-99),(x,y,99),3,dark,6)
for j in range(13):
 z=15*j-90
 rod((911,349,z),(870,574,z),1.8,gray,6)
for j in [0,1,2]:
 sweep([(813,352,-33+j*34),(883,390,-33+j*34),(882,456,-33+j*34),(850,535,-33+j*34),(774,585,-33+j*34)],12,(144,119,89))
# Muffler heat shield and exhaust mouth
for p,q,r,r2,col in [((552,566,99),(373,483,130),34,26,alloy),((375,484,129),(345,470,134),26,22,gray),((346,471,134),(340,468,135),20,19,steel),((340,468,135),(337,467,136),16,16,black)]:rod(p,q,r,col,32,r2)
for x,y in [(380,488),(466,532),(525,568)]:bolt(x,y,138,4)
# Rear light carrier and indicators
pipe([(240,162),(223,181),(105,221),(75,226),(40,311)],0,6,black)
poly([(215,168),(247,179),(218,197),(85,230),(80,221)],-23,46,dark)
poly([(76,221),(88,231),(56,312),(40,308)],-50,100,black)
poly([(52,264),(58,271),(42,305),(33,302)],-41,82,gray)
poly([(61,262),(54,257),(47,268),(55,271)],-35,70,red)
rod((100,228,-85),(100,228,85),5,dark)
for s in [-1,1]:
 rod((100,228,72*s),(100,228,103*s),10,dark,12,6)
 rod((95,228,72*s),(95,228,103*s),7,(251,144,34),12,5)
skin([(115,124,127,35),(138,121,148,54),(206,156,177,53),(245,180,184,8)],(166,9,18))
for s in [-1,1]:
 sweep([(118,131,s*7),(118,131,s*34),(136,138,s*54),(167,154,s*54)],2,(248,54,53))
 for i in range(4):
  rod((121,128,s*(8+i*7)),(116,128,s*(8+i*7)),2,(252,91,67),8)
# Housing behind projector lenses
skin([(974,213,218,3),(1048,176,254,79),(1100,196,263,86),(1142,212,273,69),(1169,236,275,50),(1185,257,272,1)],black)
# central intake and support behind screen
skin([(1047,227,228,1),(1123,199,248,41),(1155,204,247,43),(1184,211,247,30),(1199,221,244,22),(1201,228,243,1)],black,25,22)
for s in [-1,1]:
 poly([(848,248),(908,221),(984,211),(1043,179),(1109,201),(1089,271),(842,265)],s*82,s*23,black)
 poly([(739,349),(831,254),(1037,274),(1007,358),(841,469),(785,392)],s*67,s*24,dark)
 poly([(869,261),(962,270),(1031,281),(957,322),(819,332),(714,350)],s*81,s*18,black)
 poly([(874,368),(928,300),(1041,293),(958,378),(930,482),(873,526)],s*76,s*24,dark)
 for y in range(308,433,10):rod((915,y,80*s),(925,y+4,107*s),3,gray,6)

for s in (1,-1):
 group="base"
 # Projector and reflector rings. The contours follow the lens surface.
 def eye(x,y,a,b,t,h):
  X=x+a*cos(t)
  return (X,y+.52*(X-x)+b*sin(t),s*(116-.45*(X-1070)-.002*(X-1100)**2+h))
 def bezel(x,y,a,b,rows):
  for i in range(33):
   u=i*pi/16
   nxt=[eye(x,y,a*r,b*r,u,h) for r,h,c in rows]
   if i:
    for k in range(1,len(nxt)):quad(prev[k-1],prev[k],nxt[k],nxt[k-1],rows[k][2])
   prev=nxt
 bezel(1135,240,37,17,[(1.13,.6,black),(1.04,6,black),(.97,6,gray),(.95,7,light),(.84,6,alloy),(.79,5,gray),(.74,6,black),(.69,7,gray),(.62,8,(163,183,205)),(.46,10,(67,91,119)),(.28,12,(35,49,68)),(0,12,(38,48,64))])
 bezel(1124,229,7,2,[(1.,14,white),(0,14,white)])
 sweep([eye(1136,239,40,20,t,6) for t in np.linspace(3.43,5.63,14)],1.5,white)
 group='arch'+('R' if s==1 else 'L')
 # Two tapered mirror stalks and solid sculpted pods with inset reflective backs.
 rod((1054,154,97*s),(991,87,216*s),7,dark,14,4.8)
 rod((1051,153,101*s),(1035,135,131*s),12,black,16,7)
 rod((994,90,209*s),(982,77,226*s),8,black,16,6)
 def pod(x0,y0,z0,rx,ry,rz,c):
  for j in range(15):
   t=pi*j/14
   def vert(u):
    z=rz*sin(t)*cos(u)
    return (x0+rx*cos(t)-z*.27,y0+ry*sin(t)*sin(u)-z*.27,(z0+z)*s)
   row=[vert(i*pi/14) for i in range(28)]
   if j:
    for i in range(28):quad(prev[i-1],row[i-1],row[i],prev[i],c)
   prev=row
 pod(972,74,245,24,20,42,black)
 pod(961,74,245,15,18,38,dark)
 pod(956,74,245,12,16,35,(123,145,164))
group='base'
# Rectangular instruments, dash cowl and upper triple clamp
poly([(889,157),(928,112),(1013,138),(1017,198),(960,218)],-61,122,black)
rod([949,159,-75],[949,159,75],13,alloy)
rod([913,158,0],[898,136,0],33,gray,36)
rod([900,139,0],[895,132,0],29,black,36)
# Pack faces with quantized coordinates, independent of the renderer.
data=bytearray()
for name in ('base','archR','archL'):
 a=np.array(G[name],dtype='f')
 xyz=np.round(a[:,:3]*20).astype('<i2')
 col=a[:,3].astype('uint8')
 data+=struct.pack('<I',len(xyz))+xyz.tobytes()+col.tobytes()
 print(name,len(xyz),a[:,:3].min(axis=(0,1)),a[:,:3].max(axis=(0,1)))
Path('out/cad/chassis.bin').write_bytes(gzip.compress(data,compresslevel=8,mtime=0))
