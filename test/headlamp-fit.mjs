#!/usr/bin/env node
// CPU-only geometry audit for exported T2701601 headlamp internals.
// Coordinates are read from the GLB scene; no render or browser is needed.
import fs from 'node:fs'
import path from 'node:path'
import * as T from 'three'

const filename = path.resolve(process.argv[2] ?? 'render/bike.glb')
const bytes = fs.readFileSync(filename)
if (bytes.toString('ascii', 0, 4) !== 'glTF') throw new Error('Expected binary GLB: ' + filename)
let offset = 12, json, binary
while (offset < bytes.length) {
  const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4)
  offset += 8
  const chunk = bytes.subarray(offset, offset + length)
  offset += length
  if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8').replace(/[\0 ]+$/, ''))
  else if (type === 0x004e4942) binary = chunk
}
if (!json || !binary) throw new Error('GLB JSON or BIN chunk missing')

const component = {5121:[1, v=>v.getUint8(0)], 5123:[2, v=>v.getUint16(0,true)], 5125:[4, v=>v.getUint32(0,true)], 5126:[4, v=>v.getFloat32(0,true)]}
function accessor(index) {
  const a = json.accessors[index], view = json.bufferViews[a.bufferView]
  const [size, read] = component[a.componentType]
  const dims = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type]
  const stride = view.byteStride ?? size*dims
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0)
  const result = new Array(a.count)
  for (let i=0;i<a.count;i++) {
    const row = new DataView(binary.buffer, binary.byteOffset + start + i*stride, stride)
    result[i] = Array.from({length:dims},(_,k)=>read(new DataView(binary.buffer,binary.byteOffset+start+i*stride+k*size,size)))
  }
  return result
}

function localMatrix(node) {
  if (node.matrix) return new T.Matrix4().fromArray(node.matrix)
  return new T.Matrix4().compose(
    new T.Vector3(...(node.translation ?? [0,0,0])),
    new T.Quaternion(...(node.rotation ?? [0,0,0,1])),
    new T.Vector3(...(node.scale ?? [1,1,1])),
  )
}
const world = new Array(json.nodes.length)
function walk(index, parent) {
  const node = json.nodes[index], current = parent.clone().multiply(localMatrix(node))
  world[index] = current
  for (const child of node.children ?? []) walk(child,current)
}
for (const index of json.scenes[json.scene ?? 0].nodes) walk(index,new T.Matrix4())

function getMesh(nodeIndex) {
  const node = json.nodes[nodeIndex], mesh = json.meshes[node.mesh]
  const positions=[], triangles=[]
  for (const primitive of mesh.primitives) {
    const base = positions.length
    const local = accessor(primitive.attributes.POSITION)
    for (const p of local) positions.push(new T.Vector3(...p).applyMatrix4(world[nodeIndex]).multiplyScalar(1000))
    const indices = primitive.indices === undefined ? local.map((_,i)=>i) : accessor(primitive.indices).map(v=>v[0])
    for (let i=0;i+2<indices.length;i+=3) triangles.push([base+indices[i],base+indices[i+1],base+indices[i+2]])
  }
  return {name:node.name,positions,triangles}
}
const nodes = json.nodes.map((n,i)=>({n,i})).filter(({n})=>n.mesh!==undefined)
function makeLensLookup(lens) {
  // Bin clear-lens triangles in YZ so internal samples needn't scan every face.
  const CELL=8, bins=new Map()
  const key=(y,z)=>`${Math.floor(y/CELL)},${Math.floor(z/CELL)}`
  lens.triangles.forEach((tri,id)=>{
    const ps=tri.map(i=>lens.positions[i])
    const y0=Math.floor(Math.min(...ps.map(p=>p.y))/CELL), y1=Math.floor(Math.max(...ps.map(p=>p.y))/CELL)
    const z0=Math.floor(Math.min(...ps.map(p=>p.z))/CELL), z1=Math.floor(Math.max(...ps.map(p=>p.z))/CELL)
    for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++){
      const k=`${y},${z}`; if(!bins.has(k))bins.set(k,[]); bins.get(k).push(id)
    }
  })
  return (y,z)=>{
    let best=-Infinity
    for(const i of bins.get(key(y,z)) ?? []) {
      const ids=lens.triangles[i], [a,b,c]=ids.map(id=>lens.positions[id])
      const v0=[b.y-a.y,b.z-a.z], v1=[c.y-a.y,c.z-a.z], v2=[y-a.y,z-a.z]
      const den=v0[0]*v1[1]-v1[0]*v0[1]
      if(Math.abs(den)<1e-9)continue
      const wb=(v2[0]*v1[1]-v1[0]*v2[1])/den
      const wc=(v0[0]*v2[1]-v2[0]*v0[1])/den
      const wa=1-wb-wc
      if(wa>=-1e-5&&wb>=-1e-5&&wc>=-1e-5)best=Math.max(best,wa*a.x+wb*b.x+wc*c.x)
    }
    return Number.isFinite(best)?best:null
  }
}
function samples(mesh) {
  const out=[...mesh.positions]
  for(const [a,b,c] of mesh.triangles)out.push(new T.Vector3().add(mesh.positions[a]).add(mesh.positions[b]).add(mesh.positions[c]).multiplyScalar(1/3))
  return out
}
function normalSummary(mesh) {
  const nx=[]
  for(const [ia,ib,ic] of mesh.triangles) {
    const a=mesh.positions[ia], b=mesh.positions[ib], c=mesh.positions[ic]
    const n=new T.Vector3().subVectors(b,a).cross(new T.Vector3().subVectors(c,a))
    if(n.lengthSq()>1e-12)nx.push(n.normalize().x)
  }
  return {triangles:nx.length,meanNx:+(nx.reduce((a,b)=>a+b,0)/nx.length).toFixed(3),
    towardFrontPct:+(nx.filter(v=>v>.1).length/nx.length*100).toFixed(1),
    towardRearPct:+(nx.filter(v=>v<-.1).length/nx.length*100).toFixed(1)}
}
function gapSummary(mesh,lensXAt) {
  const gaps=[]
  let outside=0
  for(const p of samples(mesh)) {
    const x=lensXAt(p.y,p.z)
    if(x===null){outside++;continue}
    gaps.push(x-p.x)
  }
  gaps.sort((a,b)=>a-b)
  const at=(q)=>gaps[Math.min(gaps.length-1,Math.floor(q*(gaps.length-1)))]
  return {samples:gaps.length+outside,matched:gaps.length,outsideLensProjection:outside,
    minGapMm:gaps.length?+gaps[0].toFixed(3):null,p05GapMm:gaps.length?+at(.05).toFixed(3):null,
    medianGapMm:gaps.length?+at(.5).toFixed(3):null,
    behindLensPct:gaps.length?+(gaps.filter(v=>v>=0).length/gaps.length*100).toFixed(1):null,
    penetratingPct:gaps.length?+(gaps.filter(v=>v<-.05).length/gaps.length*100).toFixed(2):null}
}

// Mirror-to-white-shell regression checks. These millimetre limits only flag
// a large change in this reconstructed model; they are not OEM tolerances.
function pointTriangleGap(point,mesh) {
  const tri=new T.Triangle(),q=new T.Vector3()
  let best=Infinity,nearest=null
  for(const [ia,ib,ic] of mesh.triangles) {
    tri.set(mesh.positions[ia],mesh.positions[ib],mesh.positions[ic])
      .closestPointToPoint(point,q)
    const d=point.distanceTo(q)
    if(d<best){best=d;nearest=q.clone()}
  }
  return {mm:best,point:nearest}
}
function surfaceGap(a,b) {
  let best=Infinity,from=null,to=null
  for(const [src,dst] of [[a,b],[b,a]])for(const point of src.positions) {
    const hit=pointTriangleGap(point,dst)
    if(hit.mm<best){best=hit.mm;from=point;to=hit.point}
  }
  return {mm:best,from,to}
}
const {wheelbase,registration:{rear:[x0,h0],front:[xf]}}=JSON.parse(fs.readFileSync('vehicles/daytona-675r-2014/vehicle.json','utf8'))
// Front image labels run from camera left to right. The camera table
// uses rider-left positive, whereas exported GLB coordinates use rider-right.
const profilePoint=(x,h,d)=>new T.Vector3(x-x0,h0-h,-d).multiplyScalar(wheelbase/(xf-x0))
const camera=JSON.parse(fs.readFileSync(path.resolve('vehicles/daytona-675r-2014/front-camera.json'),'utf8'))
const correspondences=new Map(camera.points.map(row=>[row[0],row]))
const mirrorChecks=[]
for(const side of ['R','L']) {
  const label=side==='R'?'left':'right'
  const node=(prefix,part)=>nodes.find(({n})=>n.name.startsWith(prefix)&&n.name.includes(part))
  const stalkNode=node(`mirror${side}`,'tapered stalk')
  const housingNode=node(`mirror${side}`,'mirror housing')
  const browNode=node(`noseWing${side}`,'painted brow')
  if(!stalkNode||!housingNode||!browNode)throw new Error(`Mirror fit meshes missing on ${side}`)
  const stalk=getMesh(stalkNode.i),housing=getMesh(housingNode.i),brow=getMesh(browNode.i)
  const foot=correspondences.get(`${label} mirror foot`),tip=correspondences.get(`${label} mirror tip`)
  if(!foot||!tip)throw new Error(`Mirror camera correspondence missing on ${side}`)
  const footPoint=profilePoint(foot[1],foot[2],foot[3]),tipPoint=profilePoint(tip[1],tip[2],tip[3])
  const footGap=pointTriangleGap(footPoint,stalk),tipGap=pointTriangleGap(tipPoint,housing),contact=surfaceGap(stalk,brow)
  mirrorChecks.push({side,whiteBrow:browNode.n.name,
    rootCorrespondence:{name:foot[0],pointMm:footPoint.toArray().map(v=>+v.toFixed(2)),nearestStalkMm:+footGap.mm.toFixed(3)},
    tipCorrespondence:{name:tip[0],pointMm:tipPoint.toArray().map(v=>+v.toFixed(2)),nearestHousingMm:+tipGap.mm.toFixed(3)},
    stalkToWhiteBrow:{nearestSurfaceMm:+contact.mm.toFixed(3),fromMm:contact.from.toArray().map(v=>+v.toFixed(2)),toMm:contact.to.toArray().map(v=>+v.toFixed(2))}})
}
const mirrorFailures=mirrorChecks.flatMap(r=>[
  ...(r.rootCorrespondence.nearestStalkMm>30?[`${r.side} mirror root no longer near the stalk`]:[]),
  ...(r.tipCorrespondence.nearestHousingMm>20?[`${r.side} mirror tip no longer near the housing`]:[]),
  ...(r.stalkToWhiteBrow.nearestSurfaceMm>3?[`${r.side} mirror stalk is detached from painted brow`]:[]),
])

const results=[]
const lensNormals={}
for(const side of ['R','L']) {
  const prefix=`noseWing${side}.`
  const lensNode=nodes.find(({n})=>n.name.startsWith(prefix) && n.name.includes('headlight outer clear lens'))
  if(!lensNode)throw new Error(`headlight outer clear lens node missing on ${side}`)
  const lens=getMesh(lensNode.i), lensXAt=makeLensLookup(lens)
  const required=['headlight silvered reflector sector','headlight reflector divider',
    'lower prismatic strip','lower reflector rim','H7 shield sleeve','H7 glare shield','H7 collar']
  const parts=nodes.filter(({n})=>n.name.startsWith(prefix) && required.some(key=>n.name.includes(key)))
  for(const key of required) {
    if(!parts.some(({n})=>n.name.includes(key)))throw new Error(`${key} missing on ${side}`)
  }
  lensNormals[side]=normalSummary(lens)
  for(const {n,i} of parts) {
    const mesh=getMesh(i), gap=gapSummary(mesh,lensXAt)
    if(!gap.matched)throw new Error(`No lens samples for ${n.name}`)
    results.push({side,name:n.name,vertices:mesh.positions.length,gap,
      ...(n.name.includes('reflector sector')||n.name.includes('outer clear lens')||n.name.includes('lower prismatic strip')?{normal:normalSummary(mesh)}:{})})
  }
}
const penetrating=results.filter(r=>r.gap.minGapMm<-.05)
const payload={file:filename,coordinateNote:'PITGUIDE-mm model coordinates transformed through scene; reported clear-lens gaps are mm along +X (front) at matching YZ.',lensNormals,parts:results,mirrorChecks,
  verdict:penetrating.length?`Potential lens crossing in ${penetrating.map(p=>p.name).join(', ')}`:'No sampled internal geometry crossed the clear lens surface.',
  mirrorVerdict:mirrorFailures.length?mirrorFailures.join('; '):'Mirror roots remain near the white brow, and front-camera root/tip correspondences remain near their meshes.',
  mirrorFailures,
  limits:['Discrete vertex and triangle-centroid samples; not a continuous triangle-triangle intersection proof.',
    'Ray comparison uses the clear lens front surface projected along +X; it does not test internal part-to-part intersections.',
    'Normal summary is geometric winding along +X; facets and tubes naturally have mixed directions.',
    'Mirror distances use nearest point/triangle samples in model millimetres. The 3 mm contact, 20 mm tip and 30 mm root thresholds are broad regression screens, not measured dimensions or OEM tolerances.']}
console.log(JSON.stringify(payload,null,2))
const faces=[...Object.values(lensNormals),...results.filter(r=>r.normal).map(r=>r.normal)]
if(faces.some(n=>!n.triangles||n.towardFrontPct<95)||penetrating.length||mirrorFailures.length)process.exitCode=1
