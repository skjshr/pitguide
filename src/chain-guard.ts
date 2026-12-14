import * as T from 'three'
import pattern from '../vehicles/daytona-675r-2014/chain-guard.json'

type Position=(x:number,h:number,z:number)=>T.Vector3
const smooth=T.MathUtils.smoothstep
const dark=(color:number,roughness=.48,metalness=.14)=>
 new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})
function part(parent:T.Group,name:string,g:T.BufferGeometry,material:T.Material){
 const mesh=new T.Mesh(g,material)
 mesh.name=name
 parent.add(mesh)
 return mesh
}
function strip(rows:number,cols:number,sample:(i:number,j:number)=>T.Vector3,folded=false){
 const vertices:number[]=[],index:number[]=[]
 for(let i=0;i<=rows;i++)for(let j=0;j<cols;j++){
  vertices.push(...sample(i,j).toArray())
  if(!i)continue
  const a=(i-1)*cols+j,b=(i-1)*cols+(j+1)%cols
  index.push(a,b,b+cols,a,b+cols,a+cols)
 }
 if(folded){
  for(let a=0;a<cols/2-1;a++){
   const b=cols-1-a,k=rows*cols
   index.push(a,b,a+1,a+1,b,b-1,k+a,k+a+1,k+b,k+a+1,k+b-1,k+b)
  }
 }else for(let j=1;j<cols-1;j++){
  const k=rows*cols
  index.push(0,j+1,j,k,k+j,k+j+1)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 g.setIndex(index)
 g.computeVertexNormals()
 return g
}
function ring(profile:number[][]){
 const points=profile.map(([r,z])=>new T.Vector2(r,z))
 return new T.LatheGeometry(points,40)
}
function wall(shape:T.Shape,depth:number,radius:number){
 const g=new T.ExtrudeGeometry(shape,{depth,curveSegments:28,bevelEnabled:true,bevelSegments:3,bevelSize:radius,bevelThickness:radius})
 return g
}
function toGrid(g:T.BufferGeometry,pos:Position,sign:number,z:number){
 const a=g.getAttribute('position')
 for(let i=0;i<a.count;i++){
  const p=pos(a.getX(i),a.getY(i),z+sign*a.getZ(i))
  a.setXYZ(i,p.x,p.y,p.z)
 }
 g.computeVertexNormals()
 return g
}

// The two ears are on opposite margins of the moulding. Their depths,
// head directions and the bosses below are a fit study, not workshop data.
export function chainGuard(pos:Position){
 const shell=new T.Group(),plastic=dark(0x36383c,.42,.09)
 const stations=pattern.profile
 const rail=(k:number)=>new T.CatmullRomCurve3(stations.map(row=>new T.Vector3(row[0],row[k],0)),false,'catmullrom',.42)
 const ridge=rail(1),width=rail(2),returnLip=rail(3)
 // Rolled edges, shallow bead along the upper face and a deeper skirt
 // facing the rider's left. Keep the inner face open below the crown.
 const section=[[-1,1],[-1,.6],[-.995,.32],[-.98,.17],[-.94,.09],[-.86,.04],[-.6,.01],[-.33,0],[.11,0],
  [.33,.01],[.57,.025],[.73,.05],[.86,.086],[.94,.15],[.99,.3],[1,.56],[1,1]]
 const dim=section.length
 const body=strip(104,dim*2,(i,j)=>{
  const t=i/104,back=j>=dim
  const [u,d]=section[back?dim*2-1-j:j]
  const point=ridge.getPoint(t),w=width.getPoint(t).y
  const middle=-75.2-.75*smooth(point.x,395,464)
  const shift=1-smooth(point.x,179,191)
  // The diagonal pivot end and inner-edge relief are visible in the
  // detached part. Blend the small notch into the lip on both faces.
  const notch=2.45*smooth(point.x,256,260)*(1-smooth(point.x,300,309))*smooth(u,.44,.99)
  const x=point.x+shift*3.9*u*u+smooth(point.x,462,509)*(9*u-9-2.4*u*u)
  const y=point.y+d*(u<0?returnLip.getPoint(t).y:3.15)+.55*u*u-.65*Math.exp(-(((u+.61)/.19)**2))
  const thickness=pattern.panelThickness
  return pos(x,y+(back?thickness*(1-d):0),middle+u*(w-(back?thickness*d:0))-notch)
 },true)
 part(shell,'chain-moulding',body,plastic)
 for(const {center:[x,h,z],axis:[,,s]} of pattern.mounts){
  const foot=new T.Shape()
  const back=s>0
  const start=back?204:408,end=back?432:476
  const top=(v:number)=>452.1-.04*v+(back?1.12:1.34)
  foot.moveTo(start,top(start))
  foot.lineTo(end,top(end))
  foot.bezierCurveTo(x+15,top(x)+4,x+6,h-12,x+5.6,h)
  foot.bezierCurveTo(x+5.1,h+7.3,x-4.9,h+7.4,x-5.6,h)
  if(back)foot.bezierCurveTo(x-10,h-16,x-58,top(x)+12,start,top(start))
  else foot.bezierCurveTo(x-7,h-13,x-15,top(x)+5,start,top(start))
  const bore=new T.Path()
  bore.absarc(x,h,2.23,0,Math.PI*2,false)
  foot.holes.push(bore)
  const face=z-s*.69
  const depth=pattern.legThickness
  part(shell,'chain-leg',toGrid(wall(foot,depth,.22),pos,-s,face),plastic)
  // A tiny rendering offset separates the two otherwise coplanar seat
  // faces during lateral motion. This is not a measured fit tolerance.
  const contact=-5.58+.001
  const collar=ring([[3.38,0],[6.85,0],[7.28,-.24],[7.6,-1.4],[7.8,-3.5],[7.57,contact],[3.38,contact],[3.38,0]])
  const rim=part(shell,'chain-counterbore',collar,plastic)
  rim.position.copy(pos(x,h,z));rim.rotation.x=s*Math.PI/2
  const rib=new T.Shape()
  rib.moveTo(x-1.9,h-4.2);rib.lineTo(x-.62,top(x)+.1)
  rib.lineTo(x+.62,top(x)+.1);rib.lineTo(x+1.9,h-4.2);rib.closePath()
  part(shell,'chain-web',toGrid(wall(rib,.98,.16),pos,-s,face+s*.92),plastic)
 }
 return shell
}

// Swept, rounded casting sections. The original solid triangular left
// member passed through the chain and left no channel for the guard.
function beam(pos:Position,rows:number[][]){
 const curve=(i:number)=>new T.CatmullRomCurve3(rows.map(r=>new T.Vector3(r[0],r[1],r[i])))
 const a=curve(2),b=curve(3),c=curve(4)
 const round=(v:number)=>Math.sign(v)*Math.pow(Math.abs(v),.47)
 return strip(82,32,(i,j)=>{
  const t=i/82,theta=j*Math.PI/16
  const p=a.getPoint(t),u=a.getTangent(t)
  const r=round(Math.sin(theta))*p.z
  return pos(p.x-r*u.y,p.y+r*u.x,c.getPoint(t).z+b.getPoint(t).z*round(Math.cos(theta)))
 })
}
export function chainArm(pos:Position){
 const group=new T.Group()
 const casting=dark(0x34363a,.46,.54),milled=dark(0xa0a3a6,.35,.72)
 const shade=dark(0x191b1f,.53,.25)
 part(group,'chain-arch',beam(pos,pattern.casting.upper),casting)
 part(group,'chain-lower-rail',beam(pos,pattern.casting.lower),casting)
 const tube=(name:string,x:number,h:number,z:number,r:number,depth:number,mat:T.Material,sides=40)=>{
  const g=new T.CylinderGeometry(r,r,depth,sides)
  const m=part(group,name,g,mat)
  m.position.copy(pos(x,h,z));m.rotation.x=Math.PI/2
  return m
 }
 tube('arm-pivot',578,425,-86,30,76,casting)
 tube('arm-collar',578,425,-110,24,5,milled)
 tube('arm-inset',578,425,-112,19,4,shade)
 tube('rear-axle',260,533,-85,19,78,milled)
 const slot=new T.Shape()
 slot.moveTo(232,518);slot.lineTo(292,510);slot.lineTo(302,531)
 slot.quadraticCurveTo(270,551,232,549);slot.closePath()
 part(group,'rear-axle-block',toGrid(wall(slot,5,1.3),pos,-1,-103),casting)
 const inset=new T.Shape()
 inset.moveTo(236,522);inset.lineTo(285,518);inset.lineTo(293,535)
 inset.lineTo(238,544);inset.closePath()
 part(group,'rear-adjuster',toGrid(wall(inset,2,.8),pos,-1,-109),milled)
 tube('rear-axle-washer',260,533,-112,20,6,shade)
 tube('rear-axle-nut',260,533,-116,16,11,milled,6)
 tube('rear-axle-end',260,533,-120,9,4,shade)
 for(const {center:[x,h,z],axis:[,,s]} of pattern.mounts){
  const face=pos(x,h,z).addScaledVector(new T.Vector3(0,0,s),-5.58)
  const profile=[[3.16,0],[8.02,0],[8.8,-.5],[9.7,-3.8],[10.1,-18],[9.8,-19],[3.16,-19],[3.16,0]]
  const boss=part(group,'chain-seat',ring(profile),casting)
  boss.position.copy(face);boss.rotation.x=s*Math.PI/2
  const support=new T.Shape()
  if(s>0){
   support.moveTo(x-4,h-5);support.lineTo(x+4,h-5);support.lineTo(x+12,h+8)
   support.lineTo(x-12,h+12);support.closePath()
   const bore=new T.Path()
   bore.absarc(x,h,2.92,0,Math.PI*2,false)
   support.holes.push(bore)
   part(group,'chain-rear-stay',toGrid(wall(support,10,.8),pos,-1,-89),casting)
  }else{
   support.moveTo(x-4,h-4);support.lineTo(x-12,406)
   support.lineTo(x+9,406);support.lineTo(x+5,h-4);support.closePath()
   // The boss is hollow all the way to the supporting web.
   // Terminate above the boss, clear of the centreline.
   const g=wall(support,7,.54)
   // The lower edge meets the rear face of the boss.

   part(group,'chain-forward-stay',toGrid(g,pos,-1,-54),casting)
  }
 }
 // Short stationary wear pad T2050410. Keep this and its single
 // fixing independent of the long guard and the two moving fasteners.
 const rubber=dark(0x282b2e,.68,.05)
 part(group,'rubbing-top',beam(pos,[[450,477,1.7,8.6,-75],[468,476,2.4,8.7,-75],[522,473,2.4,8.7,-75],[542,475,1.8,8.7,-75]]),rubber)
 part(group,'rubbing-bottom',beam(pos,[[447,507,2,8.6,-75],[469,503,2.4,8.7,-75],[518,496,2.4,8.7,-75],[541,490,1.8,8.7,-75]]),rubber)
 const bridge=new T.Shape()
 bridge.moveTo(456,476);bridge.lineTo(484,475);bridge.quadraticCurveTo(477,489,483,502)
 bridge.lineTo(456,506);bridge.quadraticCurveTo(461,492,456,476)
 const end=new T.Shape()
 end.moveTo(504,475);end.lineTo(533,473);end.bezierCurveTo(521,479,521,486,533,491)
 end.lineTo(505,498);end.quadraticCurveTo(510,487,504,475)
 part(group,'rubbing-web',toGrid(wall(bridge,3,.55),pos,-1,-82),rubber)
 part(group,'rubbing-return',toGrid(wall(end,3,.55),pos,-1,-82),rubber)
 tube('rubbing-sleeve',469,490,-84,9,6,shade)
 tube('rubbing-fixing',469,490,-80,6.2,5,milled)
 tube('rubbing-drive',469,490,-78.3,2.6,1,shade,6)
 return group
}

// Left passenger footrest. Match the upper mounting points to the red
// subframe, independent of the swingarm, which moves with the rear wheel.
export function leftHanger(pos:Position){
 const group=new T.Group(),metal=dark(0x565960,.36,.64),alloy=dark(0xb1b5ba,.31,.7)
 for(const [x,h] of [[390,252],[460,276]]){
  part(group,'hanger',beam(pos,[[x,h,7.8,5.5,-86],[(x+356)/2,(h+352)/2,5,4,-96],[356,352,7,5.4,-104]]),metal)
  const head=part(group,'hanger-seat',new T.CylinderGeometry(6.6,7.3,6,20),alloy)
  head.position.copy(pos(x,h,-92));head.rotation.x=Math.PI/2
 }
 const hinge=part(group,'hanger-pin',new T.CylinderGeometry(10,10,28,32),metal)
 hinge.position.copy(pos(356,352,-109));hinge.rotation.x=Math.PI/2
 const peg=part(group,'pillion-peg',new T.CylinderGeometry(8,10,88,24),alloy)
 const dir=new T.Vector3(-.67,.65,-.36).normalize()
 peg.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dir)
 peg.position.copy(pos(356,352,-116)).addScaledVector(dir,40)
 for(let i=0;i<10;i++){
  const band=part(group,'peg-groove',new T.CylinderGeometry(10-i*.18,10.2-i*.18,2.5,24),metal)
  band.quaternion.copy(peg.quaternion)
  band.position.copy(peg.position).addScaledVector(dir,-19+6*i)
 }
 return group
}
