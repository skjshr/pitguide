import * as T from 'three'
import type { Point } from './types'

export type Position=(x:number,h:number,d:number)=>T.Vector3

// Profile positions below are fit estimates from the current generated shell
// and frame-spar mesh. The manual establishes one rear fixing per side and a
// forward release of four locating points, but does not dimension this mount.
const shellSeat:Point=[896.972,249.314,145.25]
const frameSeat:Point=[894.28,237.679,93.604]
const frameNormal=[.101,-.422,.901] as const
const receiverFace=139.5
const cowlInnerFace=139.5
const cowlEarOuterFallback=144.0
const profileToMm=1375/845

const steel=new T.MeshStandardMaterial({color:0x34383d,roughness:.58,metalness:.42,side:T.DoubleSide})
const polymer=new T.MeshStandardMaterial({color:0x24272b,roughness:.72,metalness:.04,side:T.DoubleSide})

function annulus(radius:number,bore:number,depth:number,material:T.Material,name:string,x:number,h:number,z:number,sign:number,pos:Position){
 const shape=new T.Shape()
 shape.absarc(0,0,radius,0,Math.PI*2,false);shape.closePath()
 const hole=new T.Path()
 hole.absarc(0,0,bore,0,Math.PI*2,true);hole.closePath();shape.holes.push(hole)
 const geometry=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:24})
 const mesh=new T.Mesh(geometry,material)
 mesh.name=name
 mesh.position.copy(pos(x,h,z))
 if(sign<0)mesh.rotation.y=Math.PI
 return mesh
}

function conformingEar(pos:Position,sign:number,outer:T.Object3D){
 const s=sign<0?-1:1,x=shellSeat[0],h=shellSeat[1]
 outer.updateMatrixWorld(true)
 const candidate=outer.getObjectByName('nose side seam')
 if(!candidate||!(candidate as T.Mesh).isMesh)throw new Error('nose rear ear requires the nose side seam mesh')
 const surface=candidate as T.Mesh
 for(const m of Array.isArray(surface.material)?surface.material:[surface.material])m.side=T.DoubleSide
 const center=pos(x,h,shellSeat[2]*s),radial=16,outerR=5,innerR=3.5,innerZ=pos(x,h,cowlInnerFace*s).z
 const frontOuter:T.Vector3[]=[],frontInner:T.Vector3[]=[],backOuter:T.Vector3[]=[],backInner:T.Vector3[]=[]
 const raycaster=new T.Raycaster()
 for(let i=0;i<radial;i++){
  const a=i*Math.PI*2/radial,c=Math.cos(a),q=Math.sin(a)
  const sample=(r:number)=>{
   const px=center.x+r*c,py=center.y+r*q
   const origin=new T.Vector3(px,py,-s*1000)
   raycaster.set(origin,new T.Vector3(0,0,s));raycaster.near=0;raycaster.far=2000
   const hit=raycaster.intersectObject(surface,true)[0]
   if(!hit)throw new Error(`nose rear ear surface sample missed at ring angle ${i}, radius ${r}`)
   return hit.point.z-s*.16
  }
  const zo=sample(outerR),zi=sample(innerR)
  for(const z of [zo,zi])if(s*(z-innerZ)<=0)throw new Error('nose rear ear taper crosses its receiver plane')
  frontOuter.push(new T.Vector3(center.x+outerR*c,center.y+outerR*q,zo))
  frontInner.push(new T.Vector3(center.x+innerR*c,center.y+innerR*q,zi))
  backOuter.push(new T.Vector3(center.x+outerR*c,center.y+outerR*q,innerZ))
  backInner.push(new T.Vector3(center.x+innerR*c,center.y+innerR*q,innerZ))
 }
 const vertices:number[]=[],indices:number[]=[]
 for(let i=0;i<radial;i++)for(const v of [frontOuter[i],frontInner[i],backOuter[i],backInner[i]])vertices.push(v.x,v.y,v.z)
 const face=(a:number,b:number,c:number,d:number)=>indices.push(a,b,c,b,d,c)
 for(let i=0;i<radial;i++){
  const j=(i+1)%radial,a=i*4,b=j*4
  face(a,b,a+1,b+1) // cowl-facing annular face
  face(a+2,a+3,b+2,b+3) // inboard face
  face(a,a+2,b,b+2) // outside wall
  face(a+1,b+1,a+3,b+3) // bore wall
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geometry.setIndex(indices);geometry.computeVertexNormals()
 const mesh=new T.Mesh(geometry,polymer);mesh.name='cowl-backing-ear-estimate'
 return mesh
}

function tabBetween(a:T.Vector3,b:T.Vector3,width:number,thickness:number,material:T.Material,name:string){
 const direction=b.clone().sub(a),length=direction.length()
 const geometry=new T.BoxGeometry(width,thickness,length)
 const mesh=new T.Mesh(geometry,material)
 mesh.name=name
 mesh.position.copy(a).add(b).multiplyScalar(.5)
 mesh.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),direction.normalize())
 return mesh
}

/**
 * Return the two parts of the estimated rear cockpit fixing.
 *
 * `fairing` belongs under the moving noseWing group. `frame` stays on the
 * vehicle. Their geometry uses the same rear-axle frame as `pos`; callers
 * must add each group at the origin (do not apply `pos` a second time).
 * The screw axis is rider-outward (+Z on R, -Z on L). Geometry is schematic;
 * the bracket outline, bore size, and exact support location are unverified.
 * Pass the already-created `noseWing` as `cowlSurface` to conform the backing
 * ring to its local seam with 32 rays; without it a recessed planar fallback
 * is returned. This avoids constructing a duplicate mask.
 */
export function noseRearMount(pos:Position,sign:number,cowlSurface?:T.Object3D):{fairing:T.Group,frame:T.Group}{
 const s=sign<0?-1:1
 const [x,h,z]=shellSeat
 const fairing=new T.Group();fairing.name=`nose-rear-cowl-ear-estimate-${s>0?'R':'L'}`
 // Low-profile backing ear follows only the local 10 mm seam patch. When the
 // parent supplies its existing noseWing surface, 32 short axis rays conform
 // the flange to that skin without rescanning unrelated polygons. A recessed
 // planar fallback keeps the two-argument API useful for isolated callers.
 fairing.add(cowlSurface?conformingEar(pos,s,cowlSurface):annulus(5,3.35,(cowlEarOuterFallback-cowlInnerFace)*profileToMm,polymer,'cowl-backing-ear-estimate',x,h,cowlInnerFace*s,s,pos))

 const frame=new T.Group();frame.name=`nose-rear-frame-receiver-estimate-${s>0?'R':'L'}`
 const base=pos(frameSeat[0],frameSeat[1],frameSeat[2]*s)
 const normal=new T.Vector3(frameNormal[0],frameNormal[1],frameNormal[2]*s).normalize()
 const foot=new T.Mesh(new T.BoxGeometry(18,20,2.5),steel)
 foot.name='frame-spar-contact-foot-estimate'
 foot.position.copy(base).addScaledVector(normal,1.25)
 foot.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),normal)
 frame.add(foot)

 const receiverX=896.972,receiverH=249.314
 frame.add(annulus(8.7,3.35,(receiverFace-136)*profileToMm,steel,'open-frame-receiver-estimate',receiverX,receiverH,136*s,s,pos))
 const start=base.clone().addScaledVector(normal,2.5)
 // The brace meets the edge of the receiver ring rather than crossing its
 // open centreline, leaving the screw axis visibly clear.
 const end=pos(receiverX+5.35,receiverH,136*s)
 frame.add(tabBetween(start,end,6,3.2,steel,'angled-frame-support-estimate'))
 return {fairing,frame}
}
