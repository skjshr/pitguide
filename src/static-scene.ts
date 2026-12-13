import * as T from 'three'

type Pbr={baseColorFactor:number[],roughnessFactor:number,metallicFactor:number}
type Primitive={attributes:{POSITION:number,NORMAL:number,TEXCOORD_0?:number},indices:number,material?:number}
type Source={
  scene:number,scenes:{nodes:number[],name?:string}[],
  nodes:{name:string,mesh:number,translation?:number[],rotation?:number[],scale?:number[]}[],
  meshes:{name:string,primitives:Primitive[]}[],
  materials?:{name:string,pbrMetallicRoughness:Pbr,doubleSided?:boolean}[],
  accessors:{bufferView:number,count:number,min?:number[],max?:number[],componentType:number}[],
  bufferViews:{byteOffset?:number}[]
}

// Only used for the two static, unskinned GLBs validated by the side build.
// Create views directly on the immutable source instead of copying each
// attribute separately. The authoring path remains on GLTFLoader.
export function staticScene(data:ArrayBuffer){
 const length=new DataView(data).getUint32(12,true)
 const input:Source=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,length)))
 const block=28+length
 const mats=(input.materials??[]).map(({name,pbrMetallicRoughness:p,doubleSided})=>{
  const mat=new T.MeshStandardMaterial()
  mat.normalScale.y=-1
  mat.name=name
  mat.color.fromArray(p.baseColorFactor)
  mat.metalness=p.metallicFactor
  mat.roughness=p.roughnessFactor
  if(doubleSided)mat.side=T.DoubleSide
  return mat
 })
 const fallback=new T.MeshStandardMaterial({metalness:1})
 fallback.normalScale.y=-1
 const names=new Map<string,number>()
 function name(original:string){
  const clean=T.PropertyBinding.sanitizeNodeName(original)
  const n=names.get(clean)??0
  names.set(clean,n+1)
  return n?clean+'_'+n:clean
 }
 const scene=new T.Group()
 const root=input.scenes[input.scene]
 if(root.name)scene.name=name(root.name)
 const nodes=root.nodes.map(i=>input.nodes[i])
 const labels=nodes.map(node=>name(node.name))
 function attribute(i:number,size:number){
  const a=input.accessors[i]
  const start=block+(input.bufferViews[a.bufferView].byteOffset??0)
  const Typed=a.componentType===5126?Float32Array:a.componentType===5123?Uint16Array:Uint32Array
  return new T.BufferAttribute(new Typed(data,start,a.count*size),size)
 }
 for(const [index,node] of nodes.entries()){
  const def=input.meshes[node.mesh]
  const layers=def.primitives.map(({attributes:a,indices,material})=>{
   const g=new T.BufferGeometry()
   g.setAttribute('position',attribute(a.POSITION,3))
   g.setAttribute('normal',attribute(a.NORMAL,3))
   if(a.TEXCOORD_0!==undefined)g.setAttribute('uv',attribute(a.TEXCOORD_0,2))
   g.setIndex(attribute(indices,1))
   const {min,max}=input.accessors[a.POSITION]
   if(min&&max){
    const box=g.boundingBox=new T.Box3(new T.Vector3().fromArray(min),new T.Vector3().fromArray(max))
    g.boundingSphere=box.getBoundingSphere(new T.Sphere())
   }
   const mesh=new T.Mesh(g,material===undefined?fallback:mats[material])
   mesh.name=name(def.name||'mesh_'+node.mesh)
   return mesh
  })
  const item=layers.length===1?layers[0]:new T.Group().add(...layers)
  item.name=labels[index]
  item.userData.name=node.name
  if(node.translation)item.position.fromArray(node.translation)
  if(node.rotation)item.quaternion.fromArray(node.rotation)
  if(node.scale)item.scale.fromArray(node.scale)
  scene.add(item)
 }
 return {scene}
}
