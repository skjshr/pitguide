import * as T from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Cache only the ordinary, assembled showroom view. Work, cutaways, picks
// and annotations retain the original hierarchy, transforms and part IDs.
// Only small, opaque, flat-colour leaf meshes are eligible. Re-use their
// actual indexed vertices, without decimating silhouettes or normals.
export function overviewBatches(scene:T.Scene){
 const batches=new T.Group(),leaves:T.Mesh[]=[]
 const groups=new Map<string,T.Mesh[]>()
 let budget=0
 scene.traverseVisible(o=>{
  if(!(o instanceof T.Mesh)||o.children.length||!o.userData.pid||o.matrixWorld.determinant()<=0)return
  const g=o.geometry,m=o.material
  if(!(m instanceof T.MeshStandardMaterial)||m instanceof T.MeshPhysicalMaterial||
     m.transparent||m.vertexColors||m.flatShading||m.map||m.normalMap||m.aoMap||m.alphaMap||
     m.roughnessMap||m.metalnessMap||m.emissiveMap||m.lightMap||m.bumpMap||m.displacementMap||
     m.emissive.getHex()||m.wireframe||m.opacity!==1||m.alphaTest||m.polygonOffset||m.depthWrite===false||
     Object.keys(g.morphAttributes).length||!g.attributes.normal||g.attributes.position.count>2048)return
  const size=24*g.attributes.position.count+4*(g.index?.count??0)
  if(budget+size>8_000_000)return
  budget+=size
  const key=[o.castShadow,o.receiveShadow,o.renderOrder,!!g.index,m.side,...m.color.toArray(),m.roughness,m.metalness,
   m.envMap?.uuid,m.envMapIntensity,m.toneMapped,m.dithering].join('/')
  const group=groups.get(key)
  if(group)group.push(o);else groups.set(key,[o])
 })
 for(const group of groups.values()){
  if(group.length<3)continue
  const sources=group.map(o=>{
   const g=new T.BufferGeometry()
   for(const name of ['position','normal'])g.setAttribute(name,o.geometry.getAttribute(name).clone())
   g.setIndex(o.geometry.index)
   return g.applyMatrix4(o.matrixWorld)
  })
  const combined=mergeGeometries(sources,false)
  if(!combined)continue
  const first=group[0],mesh=new T.Mesh(combined,first.material)
  mesh.castShadow=first.castShadow
  mesh.receiveShadow=first.receiveShadow
  mesh.renderOrder=first.renderOrder
  mesh.matrixAutoUpdate=false
  batches.add(mesh)
  leaves.push(...group)
 }
 batches.visible=false
 scene.add(batches)
 return (active:boolean)=>{
  if(batches.visible===active)return
  for(const source of leaves)source.visible=!active
  batches.visible=active
 }
}
