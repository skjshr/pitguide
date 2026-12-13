import numpy as np,math as m, cadquery as cq,time,os,json,sys
from cadquery import Vector as V
S=1375/(1105-260)
def v(x,h,d):return V((x-260)*S,-d*S,(533-h)*S)
def plate(points,d0=-10,d1=215,r=2):
 w=cq.Workplane('XZ',origin=(0,-S*d0,0)).polyline([((x-260)*S,(533-h)*S) for x,h in points]).close().extrude((d1-d0)*S)
 if r:
  try:w=w.edges('|Y').fillet(r*S)
  except:pass
 return w.val()
def drill(x,h,r):return cq.Solid.makeCylinder(r,640,v(x,h,-100),V(0,-1,0))
def shell(x0,x1,h0,h1,fn):
 P=[[v(x,h,fn(x,h)) for h in np.linspace(h0,h1,9)] for x in np.linspace(x0,x1,10)]
 face=cq.Face.makeSplineApprox(P,tol=.02,maxDeg=4)
 return face.thicken(2.8)
def width(x,h):return 132+20*m.exp(-((h-340)/104)**2)-.00031*(x-838)**2-20*m.exp(-((h-630)/50)**2)-.00048*max(0,x-997)**2
def keep(obj):
 assert len(obj.Solids())>0
 obj=max(obj.Solids(),key=lambda t:t.Volume())
 assert obj.isValid()
 return obj
def save(k,obj):
 print(k,obj.isValid(),len(obj.Solids()),len(obj.Faces()),round(obj.Volume()),flush=True)
 assert obj.isValid() and len(obj.Solids())>0
 obj.exportBrep('solids/'+k+'.brep')
def load(k):return cq.Shape.importBrep('solids/'+k+'.brep')
up=[(811,255),(906,261),(1034,276),(1127,289),(1036,367),(996,403),(952,450),(934,474),(920,511),(887,486),(882,449),(877,438),(753,393),(712,373),(705,361),(716,358),(674,342),(769,336),(902,318),(979,296),(961,289),(867,273)]
lo=[(708,374),(754,395),(876,440),(881,450),(885,488),(919,514),(911,634),(779,630),(741,605),(619,597),(576,579),(588,567),(637,553),(749,532),(780,520),(799,498),(809,474),(809,454),(799,440),(730,399)]
if __name__=='__main__' and sys.argv[1]=='side':
 u=shell(550,1150,218,675,width)
 save('surface',u)
 for k,p,dr in [('upper',up,[(769,379,3.5),(992,334,7),(1003,329,3)]),('lower',lo,[(678,572,3.5)])]:
  now=time.time()
  obj=keep(u.intersect(plate(p)))
  print('intersect',k,time.time()-now,flush=True)
  for x,h,r in dr:obj=keep(obj.cut(drill(x,h,r)))
  if k=='lower':obj=keep(obj.cut(plate([(706,584),(843,536),(799,567),(762,580),(787,594)],r=1.4)))
  save(k,obj)
