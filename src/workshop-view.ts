import * as T from 'three'

// A long panel can be well outside a close-up even though its bounding
// sphere overlaps the camera. Project the half axes of its local box onto
// the two screen axes. This test only applies to orthographic cameras.
export function workshopView(scene:T.Scene,cam:T.OrthographicCamera){
 const clip=new T.Matrix4(),local=new T.Matrix4()
 const cache=new WeakMap<T.BufferGeometry,{center:T.Vector3,half:T.Vector3,version:number}>()
 const hidden:T.Mesh[]=[]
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
   geometry.computeBoundingBox()
   const box=geometry.boundingBox!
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
 function before(){
  prepare?.()
  clip.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
  scene.traverseVisible(visit)
 }
 return (renderer:T.WebGLRenderer,batches?:(active:boolean,work:boolean)=>void)=>{
  const prior=scene.onBeforeRender
  if(batches)prepare=()=>batches(true,true)
  scene.onBeforeRender=before
  try{renderer.render(scene,cam)}finally{
   scene.onBeforeRender=prior
   prepare=undefined
   for(const mesh of hidden)mesh.visible=true
   hidden.length=0
   batches?.(false,true)
  }
 }
}
