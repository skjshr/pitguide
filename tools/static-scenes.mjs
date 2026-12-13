// The compact reader deliberately supports a much smaller format than glTF.
// Compare the actual bundled input with Three before enabling it. New asset
// features fall back to GLTFLoader for both files, with no runtime probe.
import assert from 'node:assert/strict'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {build} from 'esbuild'

function sameObject(a,b,source){
  for(const key of ['name','type','visible','userData'])assert.deepEqual(a[key],b[key])
  for(const key of ['position','quaternion','scale'])assert.deepEqual(a[key].toArray(),b[key].toArray())
  if(a.isMesh){
    const x=a.geometry,y=b.geometry
    assert.deepEqual(Object.keys(x.attributes),Object.keys(y.attributes))
    for(const key of ['index',...Object.keys(x.attributes)]){
      const left=key==='index'?x.index:x.attributes[key]
      const right=key==='index'?y.index:y.attributes[key]
      assert.equal(left.itemSize,right.itemSize)
      assert.equal(left.normalized,right.normalized)
      assert.ok(right.array.buffer===source)
      assert.deepEqual(left.array,right.array)
    }
    for(const key of ['boundingBox','boundingSphere','morphAttributes','groups']){
      assert.equal(JSON.stringify(x[key]),JSON.stringify(y[key]))
    }
    const material=m=>{const {uuid,...values}=m.toJSON();return values}
    assert.deepEqual(material(a.material),material(b.material))
    assert.deepEqual(a.material.normalScale.toArray(),b.material.normalScale.toArray())
  }
  assert.equal(a.children.length,b.children.length)
  a.children.forEach((child,i)=>sameObject(child,b.children[i],source))
}

// Reject layouts where this reader could appear to agree on one pose
// while silently dropping another one (morph targets or node weights).
function supported(meta){
  return meta.scenes?.length===1&&meta.buffers?.length===1&&!meta.buffers[0].uri&&
    Object.keys(meta).every(k=>['asset','scene','scenes','nodes','materials','meshes','accessors','bufferViews','buffers'].includes(k))&&
    meta.nodes.every(n=>Object.keys(n).every(k=>['name','mesh','translation','rotation','scale'].includes(k)))&&
    meta.meshes.every(m=>!m.weights&&m.primitives.every(p=>(p.mode??4)===4&&!p.targets&&!p.extensions))&&
    meta.accessors.every(a=>!a.byteOffset&&!a.sparse&&!a.normalized)&&
    meta.bufferViews.every(v=>!v.byteStride&&v.buffer===0)
}

export async function checkStaticScenes(files){
  const result=await build({entryPoints:['src/static-scene.ts'],write:false,bundle:true,format:'esm',platform:'node',minify:true})
  const {staticScene}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
  for(const file of files){
    const data=file.buffer.slice(file.byteOffset,file.byteOffset+file.length)
    try{
      const meta=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)))
      if(!supported(meta))return false
      const reference=await new GLTFLoader().parseAsync(data,'')
      sameObject(reference.scene,staticScene(data).scene,data)
    }catch(error){
      console.warn('Using general GLTFLoader.',error.message.slice(0,240))
      return false
    }
  }
  return files.length>0
}
