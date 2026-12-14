import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { baseSeats,capHeight,capX,capZ,locating,onSide,sideFrontRelief,sideSeats,topSeat } from './tail-fit'
import type {Point} from './types'
import vehicle from '../vehicles/daytona-675r-2014/vehicle.json'

const {rear,front}=vehicle.registration
const mm=vehicle.wheelbase/(front[0]-rear[0])
const at=([x,h,z]:Point)=>new T.Vector3(x-rear[0],rear[1]-h,z).multiplyScalar(mm)
const paint=(color:number,roughness=.31,metalness=.11)=>
 new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})
const white=()=>paint(0xf3f4f4,.245,.16)
const dark=()=>paint(0x242528,.53,.08)

function add(group:T.Group,name:string,geo:T.BufferGeometry,mat:T.Material){
 const node=new T.Mesh(geo,mat)
 node.name=name
 group.add(node)
 return node
}
function grid(group:T.Group,name:string,mat:T.Material,rows:number,columns:number,point:(u:number,v:number)=>Point){
 const vertices:number[]=[],indices:number[]=[]
 for(let i=0;i<=rows;i++)for(let j=0;j<=columns;j++){
  vertices.push(...at(point(i/rows,j/columns)).toArray())
  if(i&&j){
   const q=i*(columns+1)+j,p=q-columns-1
   indices.push(p-1,q-1,q,p-1,q,p)
  }
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 geo.setIndex(indices)
 geo.computeVertexNormals()
 return add(group,name,geo,mat)
}
function block(g:T.Group,n:string,mat:T.Material,p:Point,x:number,h:number,d:number,r=.7){
 const geo=new RoundedBoxGeometry(x*mm,h*mm,d*mm,2,r*mm)
 const part=add(g,n,geo,mat)
 part.position.copy(at(p))
 return part
}
function hole(sh:T.Shape,x:number,z:number,r:number){
 const bore=new T.Path()
 bore.absarc(x,z,r,0,Math.PI*2,true)
 sh.holes.push(bore)
}
// Map a bevelled plate into the same chart as the side silhouette. The face
// with the screws is h(x,z); the extrusion goes into the assembly.
function plate(g:T.Group,n:string,mat:T.Material,sh:T.Shape,depth:number,
              h:(x:number,z:number)=>number,bevel=.32){
 const geo=new T.ExtrudeGeometry(sh,{depth,bevelSegments:2,bevelThickness:bevel,bevelSize:bevel,curveSegments:10})
 const pts=geo.attributes.position
 for(let i=0;i<pts.count;i++){
  const x=pts.getX(i),z=pts.getY(i)
  const p=at([x,h(x,z)+pts.getZ(i)+bevel,z])
  pts.setXYZ(i,p.x,p.y,p.z)
 }
 geo.computeVertexNormals()
 return add(g,n,geo,mat)
}
function collar(g:T.Group,p:Point,outer:number,inner:number,height:number,m:T.Material){
 const sh=new T.Shape()
 sh.absarc(p[0],p[2],outer,0,Math.PI*2,false)
 hole(sh,p[0],p[2],inner)
 plate(g,'moulded screw boss',m,sh,height,()=>p[1]+.03,.15)
}

// T2309585-NW. The notch, two open side returns, locating ears and the rib
// pattern were plotted from the detached front and back of the same part.
export function tailTop(){
 const group=new T.Group(),pearl=white(),liner=paint(0xd7d8d5,.48)
 const face=new T.Shape()
 face.moveTo(124,0)
 for(const s of [1,-1]){
  if(s<0)face.lineTo(175,0)
  if(s>0){
   face.quadraticCurveTo(126,24,144,48)
   face.lineTo(172,57);face.lineTo(179,58);face.lineTo(181,48)
   face.lineTo(191,50);face.lineTo(190,57)
   face.quadraticCurveTo(195,59,203,58)
   face.quadraticCurveTo(204,47,200,40)
   face.lineTo(176,5);face.quadraticCurveTo(175,3,175,0)
  }else{
   face.quadraticCurveTo(175,-3,176,-5);face.lineTo(200,-40)
   face.quadraticCurveTo(204,-47,203,-58)
   face.quadraticCurveTo(195,-59,190,-57)
   face.lineTo(191,-50);face.lineTo(181,-48);face.lineTo(179,-58)
   face.lineTo(172,-57);face.lineTo(144,-48)
   face.quadraticCurveTo(126,-24,124,0)
  }
  hole(face,capX,s*capZ,2.4)
  hole(face,197,s*53,3.2)
  collar(group,topSeat(s),5.65,2.35,5.4,liner)
 }
 // Extra longitudinal cuts keep the crown smooth across broad triangles.
 // The closely sampled raised band is separate from the load-bearing web.
 plate(group,'upper V cover with two ears',pearl,face,1.45,capHeight,.25)
 grid(group,'upper brow',pearl,52,10,(u,v)=>{
  const z=(u*2-1)*48,x=139+20*(z/50)**2+10*v
  return [x,capHeight(x,z)-.25-1.65*Math.sin(Math.PI*v),z]
 })
 for(const s of [-1,1]){
  for(let i=0;i<7;i++){
   const z=21+i*3.8, start=154+13*(z/50)**2, end=172+z*.60
   if(Math.abs(z-capZ)<6)continue
   const h=capHeight((start+end)/2,z)
   const rib=block(group,'inner diagonal rib',liner,[(start+end)/2,h+2.1,s*z],end-start,3,.9,.23)
   rib.rotation.z=-.15
   rib.rotation.y=-.12*s
  }
  for(let i=0;i<4;i++){
   const z=s*(1.7+i*3.5)
   block(group,'centre reinforcing rib',liner,[158,capHeight(158,z)+1.9,z],9,2.6,.95,.32).rotation.z=-.14
  }
 }
 return group
}

// Each row records longitudinal station, upper and lower silhouette, inner
// lip width, shoulder width and return width. Only x/h come from the profile.
// Vary the section itself rather than extruding the outline at a fixed depth.
const sections=[
 [151,118,125,35,39,36],
 [165,119,137,42,52,38],
 [184,123,149,52,67,44],
 [207,128,164,60,80,54],
 [240,137,187,70,89,65],
 [272,146,203,68,90,70],
 [304,156,218,61,94,77],
 [321,164,229,60,96,78],
 [346,177,241,64,96,82],
 [376,200,246,74,98,85],
 [408,225,246,84,98,89],
 [432,242,244,90,94,91]
]
function sample(x:number,j:number,table=sections){
 let i=0
 while(i<table.length-2&&table[i+1][0]<x)i++
 const a=table[i],b=table[i+1],p=table[Math.max(0,i-1)],q=table[Math.min(table.length-1,i+2)]
 const dx=b[0]-a[0],t=T.MathUtils.clamp((x-a[0])/dx,0,1)
 const m0=(b[j]-p[j])/(b[0]-p[0])*dx,m1=(q[j]-a[j])/(q[0]-a[0])*dx
 return a[j]+(b[j]-a[j])*t*t*(3-2*t)+t*(1-t)*((1-t)*m0-t*m1)
}
const lerp=T.MathUtils.lerp
function flank(s:number,x:number,t:number,out=0):Point{
 const wide=sample(x,4),top=sample(x,1),low=sample(x,2)
 const base=sample(x,5)
 const shoulder=sample(x,3)
 const d=t<.23?lerp(shoulder,wide,Math.sin(t/.23*Math.PI*.5)):
  t<.67?wide-(wide-base)*.28*((t-.23)/.44)**1.48:
  lerp(wide-(wide-base)*.28,base,((t-.67)/.33)**1.32)
 return [x,lerp(top,low,t)-(t<.23?out*(1-t/.23):0),s*(d+out)]
}
function cheek(s:number,x:number,h:number,out:number):Point{
 const y=sample(x,1)
 return flank(s,x,T.MathUtils.clamp((h-y)/(sample(x,2)-y),.025,.97),out)
}
function support(g:T.Group,p:Point,s:number,m:T.Material){
 const [x,h,z]=p, width=Math.abs(z)
 const sh=new T.Shape()
 sh.moveTo(x-11,s*(width+14))
 sh.lineTo(x-8,s*(width-1))
 sh.quadraticCurveTo(x-6,s*(width-10),x+2,s*(width-9))
 sh.quadraticCurveTo(x+9,s*(width-8),x+10,s*(width+13))
 sh.closePath()
 hole(sh,x,z,2.45)
 plate(g,'return with open fixing',m,sh,1.9,()=>h+1.15)
 collar(g,p,5.3,2.28,3.35,m)
}

// Tabs are keyed to the moving panel. Their mating mouths live on the
// lower tray and rear lamp, so withdrawing a tab leaves its slot in view.
export function tailTongue(s:number){
 const group=new T.Group(),m=paint(0x303337,.48,.08)
 const [x,h,d]=onSide(locating.rear,s)
 block(group,'rear tongue web',m,[x-7,h-2,d+s*5],4,7,14)
 block(group,'rear locating tongue',m,[x,h,d],17,3.4,5)
 const [mx,mh,md]=onSide(locating.middle,s)
 block(group,'middle tab shoulder',m,[mx,mh-6,md+s*5.5],10,3,15)
 block(group,'middle locating tongue',m,[mx,mh,md],8.5,12,3)
 const [fx,fh,fd]=onSide(locating.front,s)
 block(group,'front tongue web',m,[fx,fh-5,fd+s*7],9,12,3)
 block(group,'front locating tongue',m,[fx,fh,fd],9,3,16)
 return group
}
export function tailSocket(g:T.Group,s:number){
 const [x,h,d]=onSide(locating.rear,s)
 const m=paint(0x252428,.48)
 for(const k of [-1,1])block(g,'rear slot lips',m,[x+6,h+k*3.5,d],11,2.2,11)
 block(g,'rear socket root',m,[x+9,h,d-s*5.3],16,9,3)
 block(g,'lamp backing',m,[x+10,h,d-s*10],18,10,8)
}
export function tailBase(){
 const g=new T.Group(),liner=paint(0xd3d3ce,.48),black=paint(0x202125,.55),pearl=white()
 // T2309584-NW, photographed from both faces. Plot each half separately
 // so the fork at the lamp and the central diamond are real openings.
 // Distances, rises and the relation to the hanger are still estimates.
 const underside=[[155,146,42],[191,158,51],[235,185,63],[284,207,69],
  [322,226,77],[364,241,81],[386,245,65],[404,247,44],[414,247,24]]
 const width=(x:number)=>sample(x,2,underside)
 const height=(x:number,z:number)=>sample(x,1,underside)-Math.pow(Math.abs(z)/width(x),3.5)*14
 const mouth=(x:number)=>x<216?Math.sqrt((216-x)/61)*35:
  x<=241||x>=308?0:x<257?Math.sqrt((x-241)/16)*21:
  21*Math.pow((308-x)/51,.81)
 const runs=[[155,216,24],[216,241,10],[241,257,12],[257,308,24],[308,414,36]]
 for(const sign of [-1,1])for(const [a,b,n] of runs){
  const side=(u:number,v:number,wall:number):Point=>{
   const x=lerp(a,b,u),z=sign*lerp(mouth(x),width(x),v)
   return [x,height(x,z)+wall,z]
  }
  for(const wall of [0,2])grid(g,wall?'lower panel outer':'lower panel inner',wall?pearl:liner,n,15,(u,v)=>side(u,v,wall))
  grid(g,'tray side lip',pearl,n,2,(u,v)=>side(u,1,v*2))
  if(mouth((a+b)/2)>0)grid(g,'formed aperture edge',pearl,n,2,(u,v)=>side(u,0,v*2))
  if(a===155||b===414)grid(g,'tray end lip',pearl,15,2,(u,v)=>side(a===155?0:1,u,v*2))
 }
 for(const edge of [0,1]){
  const s=edge===1?1:-1
  for(const start of [183,205]){
   grid(g,'radial reinforcing rib',liner,18,3,(u,v)=>{
    const x=lerp(start,225,u), z=s*lerp(width(start)-2,17,Math.pow(u,1.35))
    return [x,height(x,z)-v*(4+3*u),z]
   })
  }
  for(const [x,d] of [[224,17],[335,27]]){
   const z=s*d, h=height(x,z)
   collar(g,[x,h-8,z],5,2.45,8.3,liner)
   for(const k of [-1,1])block(g,'boss rib',liner,[x,h-3,z+k*6],1.4,6,4)
  }
  const sign=edge===1?1:-1
  for(const seat of baseSeats)support(g,onSide(seat,sign),sign,liner)
  const [x,h,d]=onSide(locating.middle,sign)
  // Schematic open channels retain the tongues throughout the rearward
  // stroke. The middle tab clears vertically as the rear pivots up.
  for(const k of [-1,1])block(g,'middle slot wall',black,[x-11,h+5,d+k*3.4],36,7,2)
  block(g,'middle slot back',black,[x-11,h+10,d-sign*3],36,3,16)
  const [fx,fh,fd]=onSide(locating.front,sign)
  for(const k of [-1,1])block(g,'front slot lip',black,[fx-11,fh+3.7*k,fd-4*sign],36,2.3,14)
  block(g,'front slot back',black,[fx-11,fh,fd-11*sign],36,9,2.6)
  block(g,'front rail foot',black,[fx-11,fh+10,fd-10*sign],36,12,5)
 }
 return g
}

export function tail(side:number){
 const s=side>0?1:-1
 const g=new T.Group(),pearl=white(),liner=paint(0x25262a,.54,.06)
 const red=paint(0xbb1623,.31),ink=paint(0x17181c,.35),silver=paint(0x55555a,.46)
 const point=(u:number,v:number,r:number)=>flank(s,151+281*u,v,r)
 const innerPoint=(u:number,v:number):Point=>{
  const p=point(u,v,-1.65),[x,,z]=sideFrontRelief.center
  const radius=Math.hypot(p[0]-x,p[2]-s*z)
  const t=T.MathUtils.clamp(1-radius/sideFrontRelief.radius,0,1)
  const smooth=t*t*(3-2*t)
  // This hidden-side relief clears the Y-axis screw envelope while leaving
  // the photographed painted silhouette and the anchor center unchanged.
  return [p[0],p[1]-sideFrontRelief.lift*smooth,p[2]]
 }
 grid(g,'painted flank',pearl,84,24,(u,v)=>point(u,v,0))
 grid(g,'inner panel',liner,84,18,innerPoint)
 for(const end of [0,1]){
  grid(g,'rolled side edge',pearl,84,3,(u,v)=>point(u,end,-v*1.65))
  grid(g,'closed end',pearl,24,3,(u,v)=>point(end,u,-v*1.65))
 }
 for(const p of sideSeats)support(g,onSide(p,s),s,liner)
 // The leading diagonal dives under the saddle. The lower ridge turns
 // towards the undertail at the pointed rear of the vent.
 grid(g,'upper graphite wedge',ink,45,4,(u,v)=>{
  const x=181+123*u
  return cheek(s,x,lerp(122,156,u)+v*(.5+11*u)*Math.min(1,(1-u)*8),.48)
 })
 grid(g,'red pinstripe',red,46,3,(u,v)=>{
  const x=181+123*u
  return cheek(s,x,lerp(122,156,u)+(.5+11*u+v*2.65)*Math.min(1,(1-u)*8),.64)
 })
 // A recessed return defines the outline; the interior depth remains an
 // estimate as the photograph does not resolve the inside of the opening.
 for(const [pad,mat,raised] of [[0,pearl,.39],[1.2,ink,.7],[2.3,silver,.86]] as const){
  grid(g,'flank insert',mat,32,7,(u,v)=>{
   const t=pad/66+u*(1-2*pad/66),x=254+68*t
   const l=162+22*t+8*Math.pow(t,6)
   const span=(5+16*t)*Math.sqrt(1-t**12)
   return cheek(s,x,l+span*.5+(v-.5)*Math.max(.01,span-2*pad),raised)
  })
 }
 return g
}
