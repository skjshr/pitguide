import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import * as T from 'three'

const root=process.cwd()
const temp=path.join(root,'.local/qa/infill-geometry')
await mkdir(temp,{recursive:true})
const bundle=path.join(temp,'current.mjs')
await build({stdin:{resolveDir:root,sourcefile:'infill-geometry-entry.ts',contents:`export {infill,upperInfills} from './src/infill.ts'; export {anchors,vehicle} from './src/catalog/vehicle.ts'`},outfile:bundle,bundle:true,platform:'node',format:'esm',logLevel:'silent'})
const {infill,upperInfills,anchors,vehicle}=await import(pathToFileURL(bundle).href+'?v='+Date.now())
const mm=vehicle.wheelbase/(vehicle.registration.front[0]-vehicle.registration.rear[0])
const [rearX,rearH]=vehicle.registration.rear
const position=(x,h,d)=>new T.Vector3((x-rearX)*mm,-(h-rearH)*mm,d*mm)

// SHA-256 baselines were measured from b4478ef:src/infill.ts. These cover
// every generated position/normal/UV/color attribute and collar index buffer.
const expected={
 'radUpper/R':{meshes:3,vertices:57834,triangles:20422,sha256:'4a662d6a72fc701fe7b8f751f7efbc00a2bed03fefd21f7326135800cb2174d3'},
 'radUpper/L':{meshes:3,vertices:57834,triangles:20422,sha256:'39aba15ee15c162e5652e0813b5e4e91418495147dd55e3377760e13234fdad4'},
 'radLower/C':{meshes:5,vertices:35892,triangles:14252,sha256:'a7bdf8ae9223957e9fa1dafeb3d742d0fddb6a22b3bc2df92ada8e0403a58612'},
}
const pinExpected={
 'high-R-0':[1055,343,109],'high-R-1':[970,406,120],
 'high-L-0':[1055,343,-109],'high-L-1':[970,406,-120],
 'low-R-0':[927,489,87],'low-R-1':[909,589,25],
 'low-L-0':[927,489,-87],'low-L-1':[909,589,-25],
}
function fingerprint(root){
 const hash=createHash('sha256'),meshes=[]
 root.traverse(o=>{if(o.isMesh)meshes.push(o)})
 let vertices=0,triangles=0
 for(const mesh of meshes){const g=mesh.geometry;hash.update(mesh.name+'\0');
  for(const key of Object.keys(g.attributes).sort()){
   const a=g.attributes[key],bytes=Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength)
   hash.update(key+'\0'+a.count+'/'+a.itemSize+'\0');hash.update(bytes)
   if(key==='position')vertices+=a.count
  }
  if(g.index){hash.update('index\0');hash.update(Buffer.from(g.index.array.buffer,g.index.array.byteOffset,g.index.array.byteLength))}
  triangles+=(g.index?.count??g.attributes.position.count)/3
 }
 return{meshes:meshes.length,vertices,triangles,sha256:hash.digest('hex')}
}
const pair=upperInfills(position)
assert.notEqual(pair.R.geometry,pair.L.geometry)
for(const [key,expectedValue]of Object.entries(expected)){
 const [id,side]=key.split('/')
 const actual=fingerprint(id==='radUpper'?pair[side]:infill(id,side,position))
 assert.deepEqual(actual,expectedValue,`${key}: geometry must match historical fingerprint`)
 console.log(`PASS ${key}: ${actual.vertices} vertices / ${actual.triangles} triangles SHA-256 ${actual.sha256}`)
}
for(const [key,positionExpected]of Object.entries(pinExpected)){
 const anchor=anchors.find(a=>a.key===key)
 assert.ok(anchor,`${key} anchor exists`)
 assert.deepEqual(anchor.position,positionExpected,`${key} datum position unchanged`)
}
console.log(`PASS ${Object.keys(pinExpected).length} radiator pin datum positions unchanged (upper R/L and lower R/L)`)
const shifted=(x,y,d)=>position(x+(d<0?2:0),y,d)
assert.deepEqual(fingerprint(upperInfills(shifted).L),fingerprint(infill('radUpper','L',shifted)),
 'asymmetric registration must generate the LH panel independently')
