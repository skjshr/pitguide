import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { build } from 'esbuild'

const root=process.cwd(),out=path.join(root,'.local/qa/crease')
await mkdir(out,{recursive:true})
const bundle=path.join(out,'crease.mjs')
await build({stdin:{contents:"export * from './src/crease'; export * from './src/chassis'",resolveDir:root},
 outfile:bundle,bundle:true,format:'esm',platform:'node'})
const {crease,chassisSections}=await import(pathToFileURL(bundle).href+'?v='+Date.now())
const [rawBuffer,ranges,vehicle]=await Promise.all([
 readFile('public/cad/chassis.bin').then(b=>{const u=gunzipSync(b);return u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength)}),
 readFile('public/cad/chassis-groups.json','utf8').then(JSON.parse),
 readFile('vehicles/daytona-675r-2014/vehicle.json','utf8').then(JSON.parse),
])
const view=new DataView(rawBuffer),triangleCount=view.getUint32(0,true)
const raw=new Int16Array(rawBuffer,4,triangleCount*9)
const [rearX,rearH]=vehicle.registration.rear,[frontX]=vehicle.registration.front
const mm=vehicle.wheelbase/(frontX-rearX)
const check=[]
const colourBytes=new Uint8Array(rawBuffer,4+triangleCount*18,triangleCount*3)
const srgb=Float32Array.from({length:256},(_,i)=>new T.Color().setRGB(i/255,0,0,T.SRGBColorSpace).r)
const meshes=chassisSections({frame:rawBuffer,rows:ranges.sections.base,rearX,rearH,mm,srgb})

// Validate small adversarial shapes too: shared coordinates, exact-threshold
// edges, degenerate triangles, and duplicate faces.
const samples=[
 // Distinct coordinates, identical initial hash slots.
 [0,0,0,32,0,0,0,32,0, 0,0,0,0,32,0,0,0,64],
 [0,0,0,1,0,0,0,1,0, 0,0,0,0,1,0,0,0,1],
 [0,0,0,1,0,0,2,0,0, 0,0,0,2,0,0,3,0,0],
 [0,0,0,1,0,0,0,1,0, 0,0,0,1,0,0,0,1,0],
 [0,0,0,.00001,.00001,0,0,1,0, 0,0,0,1,0,0,0,1,0],
]
for(const values of samples)assertEqual(values.map(Math.fround),Math.PI/3,'synthetic geometry')

for(const section of Object.keys(ranges.sections))for(const row of ranges.sections[section]){
 const positions=new Float32Array((row.end-row.start)*9)
 let p=0
 for(let i=row.start;i<row.end;i++)for(let j=0;j<9;j+=3){
  const k=i*9+j
  positions[p++]=(raw[k]/20-rearX)*mm
  positions[p++]=-(raw[k+1]/20-rearH)*mm
  positions[p++]=raw[k+2]/20*mm
 }
 const source=new Float32Array(positions)
 const reference=make(source),optimized=make(source)
 const refMs=medianTime(()=>toCreasedNormals(make(source),.66))
 const fastMs=medianTime(()=>crease(make(source),.66))
 const referenceNormals=toCreasedNormals(reference,.66).attributes.normal.array
 const optimizedNormals=crease(optimized,.66).attributes.normal.array
 const mismatch=firstMismatch(referenceNormals,optimizedNormals)
 assert.equal(mismatch,-1,`${section}/${row.id}: normals differ at float ${mismatch}`)
 const actual=meshes.next().value
 assert.equal(actual.id,row.id)
 assert.equal(firstMismatch(actual.positions,source),-1,row.id+' positions')
 assert.equal(firstMismatch(actual.normals,referenceNormals),-1,row.id+' frame normals')
 const rgb=new Float32Array(positions.length),colour=new T.Color()
 for(let i=row.start;i<row.end;i++){
  const j=i*3
  colour.setRGB(colourBytes[j]/255,colourBytes[j+1]/255,colourBytes[j+2]/255,T.SRGBColorSpace)
  for(let vertex=0;vertex<3;vertex++)colour.toArray(rgb,(i-row.start)*9+vertex*3)
 }
 assert.equal(firstMismatch(actual.rgb,rgb),-1,row.id+' linear colours')
 let degenerateTriangles=0
 for(let i=row.start;i<row.end;i++){
  const a=(i-row.start)*9,b=a+3,c=a+6
  const ux=source[b]-source[a],uy=source[b+1]-source[a+1],uz=source[b+2]-source[a+2]
  const vx=source[c]-source[a],vy=source[c+1]-source[a+1],vz=source[c+2]-source[a+2]
  if(Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)===0)degenerateTriangles++
 }
 check.push({section,id:row.id,triangles:row.end-row.start,normalFloatCount:referenceNormals.length,
  bitExact:true,degenerateTriangles,referenceMedianMs:round(refMs),optimizedMedianMs:round(fastMs),speedup:round(refMs/fastMs)})
 console.log(`${section}/${row.id}: ${row.end-row.start} triangles, bitExact, ${round(refMs)}ms -> ${round(fastMs)}ms (${round(refMs/fastMs)}x)`)
}

const report={asset:'public/cad/chassis.bin',coordinateTransform:'vehicle registration projection; positions stored as Float32',creaseAngle:.66,
 comparison:'Three.js 0.180.0 BufferGeometryUtils.toCreasedNormals',exact:'all normal Float32 bit patterns equal',sections:check}
await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n')
console.log('PASS crease normals bit-exact across',check.length,'chassis groups; report:',path.relative(root,path.join(out,'report.json')))

function make(array){return new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(array),3))}
function assertEqual(array,angle,label){
 const a=make(new Float32Array(array)),b=make(new Float32Array(array))
 const x=toCreasedNormals(a,angle).attributes.normal.array,y=crease(b,angle).attributes.normal.array
 const at=firstMismatch(x,y);assert.equal(at,-1,`${label}: normals differ at float ${at}`)
}
function firstMismatch(a,b){if(a.length!==b.length)return Math.min(a.length,b.length);const x=new Uint32Array(a.buffer,a.byteOffset,a.length),y=new Uint32Array(b.buffer,b.byteOffset,b.length);for(let i=0;i<x.length;i++)if(x[i]!==y[i])return i;return -1}
function medianTime(fn){const times=[];for(let i=0;i<5;i++){const start=performance.now();fn();times.push(performance.now()-start)}times.sort((a,b)=>a-b);return times[2]}
function round(n){return Math.round(n*100)/100}
