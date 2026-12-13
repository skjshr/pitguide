import * as T from 'three'
import { mirrorMount } from './exterior'
import trace from '../vehicles/daytona-675r-2014/front.json'

// Profile traces share the axle frame used for the side fairings. The signed
// section widths are estimates checked against head-on and three-quarter views.
const u=1375/845
const p=(x:number,h:number,d:number)=>new T.Vector3(x-260,533-h,d).multiplyScalar(u)
const mat=(color:number,r=.4,m=.15)=>new T.MeshStandardMaterial({color,roughness:r,metalness:m,side:T.DoubleSide})
const dark=mat(0x161419,.43,.31),rubber=mat(0x0d0c0f,.67,.04)
const clear=new T.MeshPhysicalMaterial({color:0xf1f6ff,transparent:true,opacity:.23,roughness:.06,transmission:.73,ior:1.48,side:T.DoubleSide,depthWrite:false})
const white=mat(0xf3f3f2,.29,.11)
function skin(group:T.Group,name:string,material:T.Material,n:number,m:number,f:(a:number,b:number)=>T.Vector3){
 const v:number[]=[],idx:number[]=[]
 for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){
  v.push(...f(i/n,j/m).toArray())
  if(i&&j){const k=i*(m+1)+j;idx.push(k-m-2,k-1,k,k,k-m-1,k-m-2)}
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(v,3))
 g.setIndex(idx);g.computeVertexNormals()
 const mesh=new T.Mesh(g,material);mesh.name=name;group.add(mesh)
}
function lip(group:T.Group,name:string,points:T.Vector3[],radius:number,material:T.Material){
 const mesh=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points),48,u*radius,10,false),material)
 mesh.name=name;group.add(mesh)
}
const screenReturn=trace.screen
function screenColumn(column:number){
 const slope=screenReturn.slice(0,-1).map((row,i)=>(screenReturn[i+1][column]-row[column])/(screenReturn[i+1][0]-row[0]))
 const tangent=screenReturn.map((_,i)=>{
  if(i===0)return slope[0]
  if(i===screenReturn.length-1)return slope[i-1]
  const a=slope[i-1],b=slope[i]
  return a*b<=0?0:2*a*b/(a+b)
 })
 return (z:number)=>{
  const last=screenReturn.length-1
  if(z>=screenReturn[last][0])return screenReturn[last][column]
  const i=Math.max(0,screenReturn.findIndex(row=>row[0]>=z)-1)
  const a=screenReturn[i],b=screenReturn[i+1],d=b[0]-a[0],t=Math.max(0,(z-a[0])/d)
  return T.MathUtils.lerp(a[column],b[column],t*t*(3-2*t))+
    d*t*(1-t)*((1-t)*tangent[i]-t*tangent[i+1])
 }
}
const [screenX,screenH]=[1,2].map(screenColumn)
function returnAt(k:number){
 const z=Math.abs(k)*screenReturn[screenReturn.length-1][0]
 return {x:screenX(z),h:screenH(z),z:Math.sign(k)*z}
}
function section(t:number,k:number){
 // The top trace comes from the registered side photo. The lower edge follows
 // the projected front.json mask-to-screen trace. z/curvature remain estimates.
 const bow=Math.pow(Math.abs(k),2.5)
 // Registered head-on trace: 220 units across against a roughly 413-unit face
 // gives a half-width near 70 in the profile scale. Keep the centre and edge
 // heights tied to the measured 45 -> 77 trace, while the foot still follows
 // the existing screen-return curve below.
 const top={x:978-93*bow,h:45+32*bow,z:70*k}
 const foot=returnAt(k),q=t*t*(3-2*t)
 const x=T.MathUtils.lerp(top.x,foot.x,q)+10*Math.sin(Math.PI*t)*(1-.28*Math.abs(k))
 const h=T.MathUtils.lerp(top.h,foot.h,q)
 const d=T.MathUtils.lerp(top.z,foot.z,q)
 return p(x,h,d)
}
export function shield(){
 const g=new T.Group()
 skin(g,'clear shield',clear,48,48,(t,s)=>section(t,s*2-1))
 lip(g,'rolled clear upper edge',Array.from({length:31},(_,i)=>section(0,i/15-1)),1.45,clear)
 for(const side of [1,-1]){
  lip(g,'bonding strip',Array.from({length:25},(_,i)=>section(i/24,side)),1.6,mat(0x19191a,.49))
 }
 return g
}
export function returnPanel(s:number){
 const g=new T.Group()
 const outer=new T.CatmullRomCurve3([p(886,78,81*s),p(939,104,104*s),p(1002,121,122*s),
  p(1047,130,123*s),p(1080,179,121*s),p(1118,196,94*s),p(1140,190,57*s)])
 skin(g,'screen surround',white,44,8,(t,v)=>{
  const pt=section(t,s).lerp(outer.getPoint(t),v)
  pt.z+=s*2.8*Math.sin(Math.PI*v);return pt
 })
 lip(g,'inner seal',Array.from({length:25},(_,i)=>outer.getPoint(i/24)),1.15,rubber)
 return g
}
export function mirror(s:number){
 const g=new T.Group()
 const foot=mirrorMount(s)
 const axis=new T.Vector3(...foot.axis)
 const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),axis)
 // A simplified continuous backing pad and two integral studs. Their depth
 // and projection are estimates, not a section drawing of the OEM gasket.
 const pad=new T.Mesh(new T.CylinderGeometry(1,1,4*u,48),rubber)
 pad.geometry.rotateX(Math.PI/2)
 pad.scale.set(17.5*u,14*Math.hypot(1,.57)*u,1)
 pad.position.copy(p(...foot.center)).addScaledVector(axis,-2*u-.84)
 pad.quaternion.copy(q)
 pad.name='mirror-foot-estimate'
 g.add(pad)
 for(const location of [foot.front,foot.rear]){
  const stud=new T.Mesh(new T.CylinderGeometry(2.2,2.2,6.5,24),mat(0x777c84,.32,.65))
  stud.geometry.rotateX(Math.PI/2)
  stud.position.copy(p(...location)).addScaledVector(axis,1.45)
  stud.quaternion.copy(q)
  stud.name='mirror-stud-estimate'
  g.add(stud)
 }
 // The stalk transitions from a flared base to a slim pressed section.
 // The frontal dealer view places the foot closer to the centreline than the
 // old ±115 trace; keep the profile height and grow the stalk outward toward
 // the wide, shallow mirror blade.
 const path=new T.CatmullRomCurve3([p(1070,135,s*84),p(1058,115,s*101),p(1042,94,s*123),p(1027,76,s*147)])
 skin(g,'tapered stalk',dark,32,20,(t,v)=>{
  const r=6+8*Math.exp(-t*8)+3*t**4
  return path.getPoint(t).add(new T.Vector3(1.25*r*Math.cos(Math.PI*2*v),r*Math.sin(Math.PI*2*v),-s*r*.57*Math.sin(Math.PI*2*v)).multiplyScalar(u))
 })
 // The head-on silhouette has a broader outboard blade. Keep its upper
 // crown and side-view height, while lowering the outer tip to follow the
 // photographed diagonal lower edge. The faceted section remains only an
 // appearance estimate; the camera points are listed in front-camera.json.
 const outline=new T.CatmullRomCurve3([[135,80],[146,65],[162,49],[180,37],[199,30],[216,27],[235,34],[247,54],[244,64],[238,75],[229,84],[216,90],[199,93],[180,91],[164,87],[148,82]]
  .map(([z,h])=>p(1026+(z-247)*.085,h,z*s)),true)
 const center=p(1023,64,194*s)
 skin(g,'mirror housing',dark,60,13,(t,v)=>{
  const q=outline.getPoint(t)
  q.lerp(center,1-Math.cos(v*Math.PI*.5))
  q.x+=u*39*Math.sin(v*Math.PI*.5);return q
 })
 const glass=mat(0x42474d,.15,.88)
 skin(g,'mirror glass',glass,60,4,(t,v)=>outline.getPoint(t).lerp(center,.075+.925*v))
 lip(g,'perimeter gasket',Array.from({length:57},(_,i)=>outline.getPoint(i/56)),2.5,rubber)
 return g
}
