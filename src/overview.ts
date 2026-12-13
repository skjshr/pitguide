import * as T from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Leaf=T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>

function snapshot(o:Leaf){
 const {geometry,material:m}=o
 const position=geometry.attributes.position as T.BufferAttribute
 const normal=geometry.attributes.normal as T.BufferAttribute
 return {o,geometry,m,matrix:o.matrixWorld.clone(),color:m.color.clone(),version:m.version,
  position,normal,pVersion:position.version,nVersion:normal.version}
}
function unchanged({o,geometry,m,matrix,color,version,position,normal,pVersion,nVersion}:ReturnType<typeof snapshot>){
 if(o.geometry!==geometry||o.material!==m||m.version!==version||m.transparent||m.opacity!==1||
    m.emissive.r||m.emissive.g||m.emissive.b||m.clippingPlanes||!m.color.equals(color)||
    !o.matrixWorld.equals(matrix)||geometry.attributes.position!==position||geometry.attributes.normal!==normal||
    position.version!==pVersion||normal.version!==nVersion)return false
 for(let p:T.Object3D|null=o;p;p=p.parent)if(!p.visible)return false
 return true
}

// Cache the assembled view. A wide workshop shot may use a batch only
// while *all* its sources are still visible and in their original state.
// Only small, opaque, flat-colour leaf meshes are eligible. Re-use their
// actual indexed vertices, without decimating silhouettes or normals.
export function overviewBatches(scene:T.Scene,separate?:ReadonlySet<string>){
 const batches=new T.Group()
 const sets:{mesh:T.Mesh,sources:ReturnType<typeof snapshot>[]}[]=[]
 const groups=new Map<string,Leaf[]>()
 scene.traverseVisible(o=>{
  if(!(o instanceof T.Mesh)||o.children.length||!o.userData.pid||separate?.has(o.userData.pid)||o.matrixWorld.determinant()<=0||
     o instanceof T.InstancedMesh||o instanceof T.SkinnedMesh||o instanceof T.BatchedMesh)return
  const g=o.geometry,m=o.material
  if(!(m instanceof T.MeshStandardMaterial)||m instanceof T.MeshPhysicalMaterial||
     m.transparent||m.vertexColors||m.flatShading||m.map||m.normalMap||m.aoMap||m.alphaMap||
     m.roughnessMap||m.metalnessMap||m.emissiveMap||m.lightMap||m.bumpMap||m.displacementMap||
     m.emissive.getHex()||m.wireframe||m.opacity!==1||m.alphaTest||m.polygonOffset||m.depthWrite===false||
     Object.keys(g.morphAttributes).length||!(g.attributes.normal instanceof T.BufferAttribute)||
     !(g.attributes.position instanceof T.BufferAttribute)||g.attributes.position.count>2048)return
  const key=[o.castShadow,o.receiveShadow,o.renderOrder,!!g.index,m.side,...m.color.toArray(),m.roughness,m.metalness,
   m.envMap?.uuid,m.envMapIntensity,m.toneMapped,m.dithering].join('/')
  const group=groups.get(key)
  if(group)group.push(o);else groups.set(key,[o])
 })
 // Spend the buffer budget on groups that save the most draws per byte.
 // An isolated material won't merge, so it must not use up any budget.
 const bytes=(o:Leaf)=>24*o.geometry.attributes.position.count+4*(o.geometry.index?.count??0)
 const ranked=Array.from(groups.values()).filter(g=>g.length>=3)
  .map(g=>({members:g,perDraw:g.reduce((total,o)=>total+bytes(o),0)/(g.length-1)}))
  .sort((a,b)=>a.perDraw-b.perDraw)
 let remaining=8_000_000
 for(const {members} of ranked){
  const group:Leaf[]=[]
  let used=0
  for(const o of members){
   const size=bytes(o)
   if(used+size>remaining)continue
   group.push(o)
   used+=size
  }
  if(group.length<3)continue
  const sources=group.map(o=>{
   const g=new T.BufferGeometry()
   for(const name of ['position','normal'])g.setAttribute(name,o.geometry.getAttribute(name).clone())
   g.setIndex(o.geometry.index)
   return g.applyMatrix4(o.matrixWorld)
  })
  const combined=mergeGeometries(sources,false)
  if(!combined)continue
  remaining-=used
  const first=group[0],mesh=new T.Mesh(combined,first.material)
  mesh.castShadow=first.castShadow
  mesh.receiveShadow=first.receiveShadow
  mesh.renderOrder=first.renderOrder
  mesh.matrixAutoUpdate=false
  batches.add(mesh)
  sets.push({mesh,sources:group.map(snapshot)})
 }
 batches.visible=false
 scene.add(batches)
 function toggle(active:boolean,work=false){
  if(batches.visible===active)return
  for(const {mesh,sources} of sets){
   if(active)mesh.visible=!work||sources.every(unchanged)
   if(mesh.visible)for(const {o} of sources)o.visible=!active
  }
  batches.visible=active
 }
 toggle.dispose=()=>{
  toggle(false)
  scene.remove(batches)
  for(const {mesh} of sets)mesh.geometry.dispose()
 }
 return toggle
}
