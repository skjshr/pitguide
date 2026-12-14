import * as T from 'three'
import spec from '../vehicles/daytona-675r-2014/front-guard.json'

type Position=(x:number,h:number,z:number)=>T.Vector3
// Profile coordinates for the silhouette. The four bore centres are
// estimates. Keep the boss, moulding and cup coaxial on both sides.
export function fenderEar(pos:Position,side:number,carbon:T.Material){
 const panel=new T.Group(),shape=new T.Shape()
 const ratio=pos(1,0,0).distanceTo(pos(0,0,0))
 shape.moveTo(1074,382)
 shape.bezierCurveTo(1084,381,1104,381,1119,377)
 shape.bezierCurveTo(1101,392,1102,395,1109,407)
 shape.bezierCurveTo(1115,416,1110,426,1116,447)
 shape.bezierCurveTo(1118,463,1123,477,1116,487)
 shape.quadraticCurveTo(1113,493,1108,491)
 shape.bezierCurveTo(1095,464,1082,430,1074,402)
 shape.quadraticCurveTo(1069,388,1074,382)
 const bevel=.34
 for(const {point:[x,h]} of spec.fixings){
  const cut=new T.Path()
  cut.absarc(x,h,9.2/ratio,0,2*Math.PI,false)
  shape.holes.push(cut)
 }
 const g=new T.ExtrudeGeometry(shape,{depth:1.55,bevelSize:bevel/ratio,bevelThickness:bevel,bevelSegments:3,curveSegments:26})
 const v=g.getAttribute('position')
 const [top,bottom]=spec.fixings.map(f=>f.point)
 for(let i=0;i<v.count;i++){
  const x=v.getX(i),h=v.getY(i)
  // Ease the lower leg out around the disc carrier. The cup centres,
  // shoulder bolt and receivers all use these same estimated seats.
  const reach=(h-top[1])/(bottom[1]-top[1])
  const land=top[2]+reach+
    (bottom[2]-top[2]-1)*T.MathUtils.smoothstep(h,top[1]+7,bottom[1]-7)
  const z=land+(.78+v.getZ(i))/ratio
  const p=pos(x,h,side*z)
  v.setXYZ(i,p.x,p.y,p.z)
 }
 g.computeVertexNormals()
 const skin=new T.Mesh(g,carbon)
 skin.name='guard-carbon-leg'
 panel.add(skin)
 // Mould a recessed cup into the carbon at each fastener, with an open
 // through bore. The head sits on its flat base, never on the rolled lip.
 for(const {point:[x,h,d]} of spec.fixings){
  const profile=[[4.05,-2.1],[7.8,-2.1],[8.6,-1.55],[9.32,.53],[9.48,2.48],
    [9.15,2.69],[8.6,2.52],[7.2,.64],[6.72,.14],[6.2,0],[4.05,0],[4.05,-2.1]]
  const cup=lathe(profile,carbon)
  cup.name='guard-fastener-cup'
  cup.position.copy(pos(x,h,d*side));cup.rotation.x=side*Math.PI/2
  panel.add(cup)
  const head=guardBolt()
  head.name='guard-witness'
  head.position.copy(cup.position);head.rotation.y=side<0?Math.PI:0
  panel.add(head)
 }
 panel.updateMatrixWorld(true)
 for(const node of panel.children){
  if(!(node instanceof T.Mesh))continue
  const uv=node.geometry.getAttribute('uv'),p=node.geometry.getAttribute('position')
  for(let i=0;i<p.count;i++){
   const w=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(node.matrixWorld)
   uv.setXY(i,w.x/34,(w.y+Math.abs(w.z)*.53)/34)
  }
 }
 return panel
}

const alloy=()=>new T.MeshStandardMaterial({color:0xa4acb0,metalness:.73,roughness:.38,side:T.DoubleSide})
function lathe(profile:number[][],mat:T.Material){
 return new T.Mesh(new T.LatheGeometry(profile.map(([r,z])=>new T.Vector2(r,z)),40),mat)
}

// T3330848 size example only. Shoulder, recess, engagement and pitch are
// illustrative; the regional reflector hardware may use different parts.
export function guardBolt(){
 const group=new T.Group()
 group.name='mudguard-shoulder-bolt-example'
 const mat=alloy()
 const body=lathe([[0,-21],[2.18,-21],[2.5,-20.65],[2.5,-5.3],[3.51,-5.15],[3.65,-4.9],
  [3.65,0],[5.53,0],[5.95,.19],[5.95,.72],[5.72,1.04],[5.12,1.68],[4.4,2.43],[3.3,3.03],
  [2.32,3.29],[1.68,3.32],[1.68,2.2],[0,2.2]],mat)
 body.name='mudguard-shoulder-core'
 body.rotation.x=Math.PI/2
 group.add(body)
 const socket=new T.Mesh(new T.CylinderGeometry(1.68,1.69,1.1,6),new T.MeshStandardMaterial({color:0x1e2529}))
 socket.position.z=2.78;socket.rotation.x=Math.PI/2
 socket.name='drive-estimate';group.add(socket)
 const pts:T.Vector3[]=[]
 for(let i=0;i<=210;i++){
  const f=i/210,angle=f*30*Math.PI
  pts.push(new T.Vector3(2.74*Math.cos(angle),2.74*Math.sin(angle),-20.55+15*f))
 }
 const thread=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts),240,.28,5,false),mat)
 thread.name='thread-estimate'
 group.add(thread)
 return group
}

// The fixed support grows from the lower casting. There must be no
// connection to the moving gold outer tube or the brake hose.
export function lowerForkMount(pos:Position,sign:number){
 const assembly=new T.Group(),metal=alloy()
 const pts=spec.fixings.map(({point:[x,h,z]})=>pos(x,h,z*sign))
 const [upper,lower]=pts
 for(const point of pts){
  const rim=lathe([[3.26,-22],[7.95,-22],[8.75,-21.2],[8.75,-6.5],[7.64,-5.1],
    [7.6,-2.55],[7.1,-2.1],[4.09,-2.1],[4.09,-5.4],[3.26,-5.53],[3.26,-22]],metal)
  rim.name='mudguard-fixed-receiver'
  rim.position.copy(point);rim.rotation.x=sign*Math.PI/2
  assembly.add(rim)
 }
 // Tapered cast stay linking the annular faces to the foot. Round the
 // junctions, never close the bore at either end.
 const stay=new T.Shape()
 const dx=lower.x-upper.x,dy=lower.y-upper.y
 stay.moveTo(-7,-4.7)
 stay.bezierCurveTo(-3,-17,dx-14,dy+15,dx-11,dy+6)
 stay.quadraticCurveTo(dx-9,dy-15,dx-23,dy-40)
 stay.lineTo(dx-14,dy-47)
 stay.lineTo(dx+5,dy-5)
 stay.lineTo(dx-5.3,dy-4.9)
 stay.lineTo(dx-5.3,dy+4.9)
 stay.lineTo(dx+5,dy+5)
 stay.bezierCurveTo(dx+5,dy+16,10,-17,7,-5.1)
 stay.lineTo(0,-6.3)
 stay.closePath()
 const g=new T.ExtrudeGeometry(stay,{depth:6,bevelSize:.79,bevelThickness:.92,bevelSegments:4,curveSegments:24})
 const p=g.getAttribute('position')
 for(let i=0;i<p.count;i++){
  const z=T.MathUtils.lerp(upper.z,lower.z,T.MathUtils.clamp(p.getY(i)/dy,0,1))
  p.setXYZ(i,p.getX(i)+upper.x,p.getY(i)+upper.y,z+(p.getZ(i)-13.5)*sign)
 }
 g.computeVertexNormals()
 const bridge=new T.Mesh(g,metal);bridge.name='fork-stay-estimate'
 assembly.add(bridge)
 return assembly
}
