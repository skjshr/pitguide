import * as T from 'three'
import {backdropFaces} from './backdrop-faces'

// Three r180 invalidates a double-sided translucent material twice per
// object per frame. Keep the same back/front order and depth tests while
// the camera passes through the faded cockpit or looks behind a panel.
function fadedSurfaces(interactive:boolean){
 type Surface=T.MeshStandardMaterial
 const pairs=new WeakMap<Surface,{front:Surface,back:Surface,version:number}>()
 const original=new Map<T.Mesh,Surface>()
 const pack=interactive?backdropFaces():undefined
 const source=new Map<T.Mesh,T.BufferGeometry>()
 function prepare(o:T.Object3D){
  if(!(o instanceof T.Mesh)||!o.visible)return
  const m=o.material
  if(!(m instanceof T.MeshStandardMaterial)||m instanceof T.MeshPhysicalMaterial||
   !m.transparent||m.side!==T.DoubleSide||m.forceSinglePass||m.depthWrite||
   m.clippingPlanes||m.map||m.userData.map||m.emissiveMap||
   m.onBeforeRender!==T.Material.prototype.onBeforeRender||
   m.onBeforeCompile!==T.Material.prototype.onBeforeCompile)return
  const both=pack?.(o,m)
  if(both){source.set(o,o.geometry);o.geometry=both}
  let pair=pairs.get(m)
  if(!pair){
   const front=m.clone(),back=m.clone()
   front.side=T.FrontSide
   back.side=T.BackSide
   // At this point Three has set the model-view and normal matrices.
   // The front pass immediately follows in the same sorted render item.
   front.onBeforeRender=(renderer,scene,camera,geometry,object,group)=>{
    if(source.has(object as T.Mesh))return
    renderer.renderBufferDirect(camera,scene,geometry,back,object,group)
   }
   pair={front,back,version:m.version}
   pairs.set(m,pair)
   m.addEventListener('dispose',()=>{front.dispose();back.dispose();pairs.delete(m)})
  }else if(pair.version!==m.version){
   pair.front.copy(m).side=T.FrontSide
   pair.back.copy(m).side=T.BackSide
   pair.front.needsUpdate=pair.back.needsUpdate=true
   pair.version=m.version
  }
  // The workshop animates these uniforms without a program change.
  for(const mat of [pair.front,pair.back]){
   mat.opacity=m.opacity
   mat.color.copy(m.color)
   mat.emissive.copy(m.emissive)
  }
  original.set(o,m)
  o.material=pair.front
 }
 function restore(){
  for(const [o,g] of source)o.geometry=g
  source.clear()
  for(const [o,m] of original)o.material=m
  original.clear()
 }
 return {prepare,restore}
}

// A long panel can be well outside a close-up even though its bounding
// sphere overlaps the camera. Project the half axes of its local box onto
// the two screen axes. This test only applies to orthographic cameras.
export function workshopView(scene:T.Scene,cam:T.OrthographicCamera,interactive=false){
 const clip=new T.Matrix4(),local=new T.Matrix4()
 const cache=new WeakMap<T.BufferGeometry,{center:T.Vector3,half:T.Vector3,version:number}>()
 const hidden:T.Mesh[]=[]
 const faded=fadedSurfaces(interactive)
 function visit(o:T.Object3D){
  // Do not hide a parent, a deforming surface, or a batch of instances.
  if(!(o instanceof T.Mesh)||!o.frustumCulled||o.children.length||
     o instanceof T.InstancedMesh||o instanceof T.SkinnedMesh||o instanceof T.BatchedMesh||o.morphTargetInfluences)return
  const geometry=o.geometry as T.BufferGeometry
  const position=geometry.getAttribute('position')
  if(!position||position.count<48)return
  const version=position instanceof T.BufferAttribute?position.version:position.data.version
  let bounds=cache.get(geometry)
  if(!bounds||version!==bounds.version){
   // Static GLB assets already carry checked accessor bounds. For a new
   // procedural mesh use a single packed scan. Deriving the culling
   // sphere from the box avoids two more full walks on first render.
   if(bounds||!geometry.boundingBox){
    if(position instanceof T.BufferAttribute&&position.itemSize===3&&
      !position.normalized&&position.array instanceof Float32Array){
     const a=position.array
     let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
     for(let i=0;i<a.length;i+=3){
      const x=a[i],y=a[i+1],z=a[i+2]
      x0=Math.min(x0,x);y0=Math.min(y0,y);z0=Math.min(z0,z)
      x1=Math.max(x1,x);y1=Math.max(y1,y);z1=Math.max(z1,z)
     }
     geometry.boundingBox=new T.Box3(new T.Vector3(x0,y0,z0),new T.Vector3(x1,y1,z1))
    }else geometry.computeBoundingBox()
   }
   const box=geometry.boundingBox!
   if(!geometry.boundingSphere||bounds)geometry.boundingSphere=box.getBoundingSphere(new T.Sphere())
   bounds={center:box.getCenter(new T.Vector3()),half:box.getSize(new T.Vector3()).multiplyScalar(.5),version}
   cache.set(geometry,bounds)
  }
  const {center:c,half:h}=bounds
  const e=local.multiplyMatrices(clip,o.matrixWorld).elements
  for(let i=0;i<2;i++){
   const u=e[i],v=e[i+4],w=e[i+8]
   const distance=Math.abs(u*c.x+v*c.y+w*c.z+e[i+12])
   const radius=Math.abs(u)*h.x+Math.abs(v)*h.y+Math.abs(w)*h.z
   if(distance>1.001+radius){
    hidden.push(o)
    o.visible=false
    return
   }
  }
 }
 // Three calls this after the scene and camera matrices are current.
 let prepare:(()=>void)|undefined
 // Culling only hides leaves. Prepare a remaining translucent surface on
 // the same visit, without a second walk through the visible hierarchy.
 function visitFaded(o:T.Object3D){
  visit(o)
  if(o.visible)faded.prepare(o)
 }
 function survey(callback:typeof visit){
  prepare?.()
  clip.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
  scene.traverseVisible(callback)
 }
 function before(){survey(visit)}
 function beforeFaded(){survey(visitFaded)}
 return (renderer:T.WebGLRenderer,batches?:(active:boolean,work:boolean)=>void,fade=false)=>{
  const prior=scene.onBeforeRender
  if(batches)prepare=()=>batches(true,true)
  scene.onBeforeRender=fade?beforeFaded:before
  try{renderer.render(scene,cam)}finally{
   scene.onBeforeRender=prior
   if(fade)faded.restore()
   prepare=undefined
   for(const mesh of hidden)mesh.visible=true
   hidden.length=0
   batches?.(false,true)
  }
 }
}
