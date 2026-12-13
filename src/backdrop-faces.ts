import * as T from 'three'

// For small static cockpit surfaces, keep Three's two passes in one
// indexed draw. The first half faces backwards, with inverted normals.
// Both halves remain in the same transparent render item and depth order.
function duplicate(g:T.BufferGeometry){
 const {position,normal,color}=g.attributes,index=g.index
 if(!index||index.count%3||index.count>12288||position.count>2048||!normal||
    ![position,normal,color].every(a=>!a||a instanceof T.BufferAttribute&&
     a.array instanceof Float32Array&&a.itemSize===3&&a.count===position.count&&!a.normalized))return
 const pair=new T.BufferGeometry()
 for(const key of ['position','normal','color']){
  const attr=g.getAttribute(key)
  if(!attr)continue
  const data=new Float32Array(attr.array.length*2)
  data.set(attr.array)
  data.set(attr.array,attr.array.length)
  if(key==='normal')for(let i=attr.array.length;i<data.length;i++)data[i]=-data[i]
  pair.setAttribute(key,new T.BufferAttribute(data,3))
 }
 const src=index.array,ids=new Uint16Array(index.count*2),n=position.count
 ids.set(src,index.count)
 for(let i=0;i<index.count;i+=3){
  ids[i]=src[i]+n;ids[i+1]=src[i+2]+n;ids[i+2]=src[i+1]+n
 }
 pair.setIndex(new T.BufferAttribute(ids,1))
 pair.boundingSphere=g.boundingSphere
 return pair
}

export function backdropFaces(){
 const pairs=new WeakMap<T.BufferGeometry,()=>T.BufferGeometry|undefined>()
 return (o:T.Mesh,m:T.MeshStandardMaterial)=>{
  const g=o.geometry as T.BufferGeometry
  if(!/^(cockpit|noseWingL|noseWingR)$/.test(o.userData.pid)||!g.index||
     g.drawRange.start!==0||g.drawRange.count!==Infinity||g.groups.length||
     o instanceof T.SkinnedMesh||o instanceof T.InstancedMesh||o instanceof T.BatchedMesh||
     o.onBeforeRender!==T.Object3D.prototype.onBeforeRender||o.onAfterRender!==T.Object3D.prototype.onAfterRender||
     Object.keys(g.morphAttributes).length||m.flatShading||m.wireframe||m.normalMap||m.bumpMap||
     m.metalnessMap||m.roughnessMap||m.aoMap||m.alphaMap||m.displacementMap||m.lightMap)return
  const lookup=pairs.get(g)
  if(lookup)return lookup()
  const both=duplicate(g)
  if(!both)return
  const {position,normal,color}=g.attributes,index=g.index
  const attributes=[position,normal,color,index] as T.BufferAttribute[]
  const versions=attributes.map(a=>a?.version)
  function release(){
   g.removeEventListener('dispose',release)
   pairs.delete(g)
   both!.dispose()
  }
  g.addEventListener('dispose',release)
  pairs.set(g,()=>{
   if(g.index===index&&g.attributes.position===position&&g.attributes.normal===normal&&
      g.attributes.color===color&&attributes.every((a,i)=>a?.version===versions[i]))return both
   release()
  })
  return both
 }
}
