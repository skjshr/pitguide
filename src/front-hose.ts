import * as T from 'three'
import pattern from '../vehicles/daytona-675r-2014/front-guard.json'

type Position=(x:number,h:number,z:number)=>T.Vector3
const {loopHalf,clipCentre,hoseRadiusMm,clipBoreMm}=pattern
const smooth=T.MathUtils.smoothstep

// Show only the bridge section near the mudguard. The calipers must
// remain supported outside this view. The brake circuit never separates.
// A common translation across the retained section avoids stretching a
// hose to open a fictitious connector. Motion and clip details are estimates.
export function hoseRelease(t:number,on:boolean){
 return on?1-smooth(t,.17,.74):smooth(t,.27,.79)
}
export function loopPoint(pos:Position,x:number,h:number,z:number,n:number){
 const shift=1-smooth(h,410,478)
 return pos(x-36*shift*n,h-5*shift*smooth(n,.28,.87),z)
}
export function hoseCentre(pos:Position,sign:number,n:number){
 return loopPoint(pos,clipCentre[0],clipCentre[1],clipCentre[2]*sign,n)
}

function route(pos:Position,n:number){
 const left=loopHalf.slice(1).reverse().map(([x,h,z])=>[x,h,-z])
 return new T.CatmullRomCurve3([...left,...loopHalf].map(([x,h,z])=>loopPoint(pos,x,h,z,n)))
}
export function brakeLink(pos:Position){
 const obj=new T.Group()
 const shell=new T.MeshStandardMaterial({color:0x202228,roughness:.54,metalness:.13,vertexColors:true,transparent:true,depthWrite:false})
 const g=new T.TubeGeometry(route(pos,0),80,hoseRadiusMm,12,false)
 const tint:number[]=[]
 for(let i=0;i<g.attributes.position.count;i++){
  const s=Math.floor(i/13)/80
  const v=.93+.55*(1-smooth(Math.min(s,1-s),.08,.15))
  tint.push(v,v,v,smooth(Math.min(s,1-s),.005,.15))
 }
 g.setAttribute('color',new T.Float32BufferAttribute(tint,4))
 const hose=new T.Mesh(g,shell)
 hose.name='front-brake-link-segment'
 obj.add(hose)
 // The cable shape is evaluated from t on seek, never integrated from
 // the preceding frame. Keep the tube's index and GPU buffers stable.
 obj.userData.offset=0
 return obj
}
export function setBrakeLink(obj:T.Object3D,pos:Position,n:number){
 if(obj.userData.offset===n)return
 obj.userData.offset=n
 const curve=route(pos,n),N=80,M=12
 const frames=curve.computeFrenetFrames(N,false)
 const g=(obj.children[0] as T.Mesh<T.BufferGeometry>).geometry
 const p=g.attributes.position,normal=g.attributes.normal
 const tmp=new T.Vector3(),a=new T.Vector3()
 for(let i=0;i<=N;i++){
  curve.getPointAt(i/N,a)
  for(let j=0;j<=M;j++){
   const s=2*Math.PI*j/M,k=i*(M+1)+j
   tmp.copy(frames.normals[i]).multiplyScalar(-Math.cos(s)).addScaledVector(frames.binormals[i],Math.sin(s))
   normal.setXYZ(k,tmp.x,tmp.y,tmp.z)
   tmp.multiplyScalar(hoseRadiusMm).add(a)
   p.setXYZ(k,tmp.x,tmp.y,tmp.z)
  }
 }
 p.needsUpdate=true;normal.needsUpdate=true;g.computeBoundingSphere()
}

// Represent an open retaining saddle rather than inventing a latch.
export function hoseGuides(pos:Position){
 const obj=new T.Group()
 for(const sign of [-1,1]){
  const seat=new T.Group()
  seat.position.copy(hoseCentre(pos,sign,0))
  const plastic=new T.MeshStandardMaterial({color:0x33363a,roughness:.52,metalness:.11,side:T.DoubleSide})
  const section=new T.Shape(),r=clipBoreMm
  section.absarc(0,0,r+2.15,-2.35,2.35,false)
  section.lineTo(r*Math.cos(1.5),r*Math.sin(1.5))
  section.absarc(0,0,r,1.50,-1.50,true)
  section.closePath()
  const geo=new T.ExtrudeGeometry(section,{depth:8,bevelSegments:3,bevelThickness:.34,bevelSize:.27,curveSegments:32})
  geo.translate(0,0,-4);geo.rotateX(Math.PI/2)
  const shell=new T.Mesh(geo,plastic)
  shell.name='front-retainer-estimate'
  const root=new T.Mesh(new T.CylinderGeometry(3.7,4.2,10.8,24),plastic)
  root.rotation.z=-Math.PI/2;root.rotation.y=sign*.4
  root.position.set(10.8,0,-sign*3.2)
  root.name='front-retainer-foot'
  seat.add(shell,root);obj.add(seat)
 }
 return obj
}
