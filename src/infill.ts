import * as T from 'three'
import {crease} from './crease'
import trace from '../vehicles/daytona-675r-2014/infill.json'
import {anchors} from './catalog/vehicle'
import type {Point} from './types'

type UV = [number,number]
type Surface = (u:number,v:number,z:number)=>T.Vector3
const nylon=new T.MeshStandardMaterial({color:0x242429,roughness:.58,metalness:.035,side:T.DoubleSide})

// Local patterns are inferred from the dismantled parts and manual 16.27.
// Sample the folded skin before lighting it, including the cut walls of each
// through-hole. The estimated return depth and bosses are not service data.
function panel(loop:UV[],holes:UV[],surface:Surface){
 const shape=new T.Shape(loop.map(([u,v])=>new T.Vector2(u,v)))
 for(const [u,v] of holes){
  const bore=new T.Path()
  bore.absarc(u,v,2.05,0,Math.PI*2,false)
  shape.holes.push(bore)
 }
 const blank=new T.ExtrudeGeometry(shape,{depth:1.35,bevelEnabled:false,curveSegments:12})
 const a=blank.attributes.position
 const points:number[]=[]
 // Descendants share the original corners and the split point. Project
 // each into the folded surface once, retaining the original face order.
 const samples=new WeakMap<T.Vector3,T.Vector3>()
 function emit(p:T.Vector3){
  let q=samples.get(p)
  if(!q){q=surface(p.x,p.y,-p.z);samples.set(p,q)}
  points.push(q.x,q.y,q.z)
 }
 // Split the same edge on both of its neighbouring triangles, including
 // along the thickness, so a bend cannot open a seam in the punched pattern.
 // Evaluate density on an edge, never at a triangle centroid. Neighbours
 // then choose the same subdivisions around the narrow annular recess.
 const weight=(p:T.Vector3,q:T.Vector3)=>{
  const l=p.distanceToSquared(q)
  if(holes.length!==2)return l
  const x=(p.x+q.x)/2,y=(p.y+q.y)/2
  let radius=32
  for(const [u,v] of holes)radius=Math.min(radius,Math.hypot(x-u,y-v))
  return l*(8/T.MathUtils.clamp(2.15+.36*(radius-6),2.15,8))**2
 }
 function triangle(p:T.Vector3,q:T.Vector3,r:T.Vector3,pq=weight(p,q),qr=weight(q,r),rp=weight(r,p)){
  const max=Math.max(pq,qr,rp)
  if(max<64){emit(p);emit(q);emit(r);return}
  if(max===qr){[p,q,r]=[q,r,p];[qr,rp]=[rp,pq]}
  else if(max===rp){[p,q,r]=[r,p,q];[qr,rp]=[pq,qr]}
  const mid=p.clone().lerp(q,.5)
  const split=weight(mid,r)
  triangle(p,mid,r,weight(p,mid),split,rp)
  triangle(mid,q,r,weight(mid,q),qr,split)
 }
 const read=(i:number)=>new T.Vector3().fromBufferAttribute(a,i)
 for(let i=0;i<a.count;i+=3)triangle(read(i),read(i+1),read(i+2))
 blank.dispose()
 const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(points,3))
 const sheet=new T.Mesh(crease(geometry,.69),nylon)
 // Recessed front lip and shallow back collar stay on the moulding as the
 // screw rivet withdraws. The metal-coloured UI marker is a separate part.
 for(const [u,v] of holes){
  const section=[[2.04,-3.6],[2.04,.03],[3.7,.03],[4,.08],[4.4,.14],[4.9,0],[5,-1.32],[4.65,-1.7],[4.36,-3.55],[4.1,-3.75],[2.24,-3.75],[2.04,-3.6]]
  const p:number[]=[],indices:number[]=[]
  for(let j=0;j<section.length;j++)for(let i=0;i<=32;i++){
   const [radius,z]=section[j],t=i*Math.PI/16
   p.push(...surface(u+radius*Math.cos(t),v+radius*Math.sin(t),z).toArray())
   const k=p.length/3-1
   if(i&&j)indices.push(k-34,k-33,k,k,k-1,k-34)
  }
  const ring=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(p,3)).setIndex(indices)
  ring.computeVertexNormals()
  const collar=new T.Mesh(ring,nylon)
  collar.name='moulded collar'
  sheet.add(collar)
 }
 return sheet
}

// Project the two visible mounting centres onto the model datum. This
// registers tilt and scale in one photograph, not camera depth or pitch.
function datum(span:number){
 const [[x0,y0],[x1,y1]]=trace.bores
 const dx=x1-x0,dy=y1-y0,k=span/(dx*dx+dy*dy)
 return ([x,y]:number[]):UV=>[k*((x-x0)*dx+(y-y0)*dy),k*((x-x0)*dy-(y-y0)*dx)]
}

// Signed distance to the traced blend line. The loose-part photo gives
// the crease path. Bend depth is an estimate from the reverse photograph.
function bend(path:UV[],u:number,v:number){
 let distance=Infinity,direction=0
 for(let i=1;i<path.length;i++){
  const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y
  const t=T.MathUtils.clamp(((u-x)*dx+(v-y)*dy)/(dx*dx+dy*dy),0,1)
  const r=Math.hypot(u-x-t*dx,v-y-t*dy)
  if(r<distance){distance=r;direction=Math.sign(dx*(v-y)-dy*(u-x))}
 }
 const d=Math.max(0,distance*direction)
 return .88*(d<4?d*d/8:d-2)
}

// Both upper mouldings currently use one trace. Mirror the finished sheet
// and collars only while their mounting datums also agree. Preserve winding
// as in panel(): reflecting Z changes the X and Y signs of the cross product.
export function upperInfills(position:(...xyz:Point)=>T.Vector3){
 const R=infill('radUpper','R',position)
 const mounts=(side:string)=>anchors.filter(a=>a.motion==='high'&&a.side===side)
 const right=mounts('R'),left=mounts('L')
 const symmetric=right.length===2&&left.length===2&&right.every((a,i)=>{
  const b=left[i]
  const r=position(...a.position),l=position(...b.position)
  return r.x===l.x&&r.y===l.y&&r.z===-l.z&&
   a.axis[0]===b.axis[0]&&a.axis[1]===b.axis[1]&&a.axis[2]===-b.axis[2]
 })
 if(!symmetric)return {R,L:infill('radUpper','L',position)}
 const L=R.clone()
 L.traverse(mesh=>{
  if(!(mesh instanceof T.Mesh))return
  const g=mesh.geometry=mesh.geometry.clone()
  const {position:p,normal:n}=g.attributes
  for(let i=0;i<p.count;i++){
   p.setZ(i,-p.getZ(i))
   n.setXY(i,-n.getX(i),-n.getY(i))
  }
 })
 return {R,L}
}

export function infill(id:string,side:string,position:(...xyz:Point)=>T.Vector3){
 const sign=side==='L'?-1:1
 const upper=id==='radUpper'
 const mounts=anchors.filter(a=>a.motion===(upper?'high':'low')&&a.side===(upper?side:'R'))
 const [[ax,ay,az],[bx,by,bz]]=mounts.map(a=>a.position)
 if(upper){
  // T2309462 RH. The upper return curls towards the duct. The opposite
  // T2309461 uses the mirrored contour pending a matching LH reverse view.
  const span=Math.hypot(bx-ax,by-ay,bz-az)
  const project=datum(span),outline=trace.outline.map(project),crease=trace.crease.map(project)
  // Form an orthonormal frame from the hole axis and the surface normal.
  // Sweep the thin tail under the fairing along the local normal only.
  // A lateral-only taper shortens the tip in a registered face view.
  const uAxis=new T.Vector3(bx-ax,ay-by,Math.abs(bz)-Math.abs(az)).normalize()
  const nominal=new T.Vector3(...mounts[0].axis)
  nominal.z*=sign
  const vAxis=nominal.clone().cross(uAxis).normalize()
  const normal=uAxis.clone().cross(vAxis).normalize()
  return panel(outline,[[0,0],[span,0]],(u,v,z)=>{
   const t=u/span
   const recess=1.4*(1-T.MathUtils.smoothstep(Math.hypot(Math.min(Math.abs(u),Math.abs(u-span)),v),3.8,5.9))
   const tail=Math.max(0,u-span-5)
   const sweep=1.25*(tail<10?tail*tail/20:tail-5)
   const offset=z+bend(crease,u,v)-recess+sweep
   const x=ax+(bx-ax)*t+vAxis.x*v+normal.x*offset
   const h=ay+(by-ay)*t-vAxis.y*v-normal.y*offset
   const d=Math.abs(az)+(Math.abs(bz)-Math.abs(az))*t+vAxis.z*v+normal.z*offset
   return position(x,h,sign*d)
  })
 }
 // T2309472. A single tapered V with two swept arms. The loose part has
 // a short radiused bridge, and 16.27 shows the lower pair closer together.
 const edge:UV[]=[[0,622],[4,621.7],[8,620],[12,617],[16,613],[27,598],[44,573],[66,538],[87,506],[106,475],[119,456],[121,451],[121,447],
  [119,446],[113,448],[109,451],[101,454],[94,456],[88,458],[85,460],[73,477],[62,497],[51,514],[39,529],[35,534],[33,539],
  [29,552],[24,564],[18,577],[13,585],[10,588],[6,590],[0,591]]
 const both=(points:UV[])=>points.map(([u,v]):UV=>[-u,v]).reverse()
 const holes:UV[]=[[az,ay],[bz,by]]
 return panel([...edge,...both(edge.slice(1,-1))],[...holes,...both(holes)],(d,h,z)=>{
  const q=(h-ay)/(by-ay)
  const mid=az+(bz-az)*q
  const offset=Math.hypot(d,6)-Math.hypot(mid,6)
  const lip=T.MathUtils.smoothstep(offset,6,12)
  const x=ax+(bx-ax)*q-.76*offset-4*lip
  // The projecting ends on the loose panel roll off the mounting plane.
  // Blend beyond the collars. The hidden cross-section is estimated.
  const excess=Math.max(0,Math.abs(d)-92)
  const turn=excess-5*(1-Math.exp(-excess/5))
  return position(x+z+.1*turn,h,d-Math.sign(d)*.64*turn)
 })
}
