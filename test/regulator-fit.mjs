import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import * as T from 'three'

// Model-relative contact/intersection checks only. This does not claim OEM
// dimensions, connector orientation, or clearance on a physical motorcycle.
const out = path.resolve('.local/regulator-fit')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild',
  'src/regulator.ts', 'src/regulator-bracket.ts', 'src/harness.ts', 'src/hardware.ts',
  'src/motion.ts', 'src/catalog/side.ts', 'src/catalog/vehicle.ts',
  '--bundle', '--format=esm', '--platform=node', '--packages=external', `--outdir=${out}`,
], { stdio: 'inherit' })
const [regulatorMod, harnessMod, hardwareMod, motionMod, sideMod, vehicleMod] = await Promise.all([
  import(pathToFileURL(path.join(out, 'regulator.js'))),
  import(pathToFileURL(path.join(out, 'harness.js'))),
  import(pathToFileURL(path.join(out, 'hardware.js'))),
  import(pathToFileURL(path.join(out, 'motion.js'))),
  import(pathToFileURL(path.join(out, 'catalog/side.js'))),
  import(pathToFileURL(path.join(out, 'catalog/vehicle.js'))),
])

const {regulatorBracket}=await import(pathToFileURL(path.join(out, 'regulator-bracket.js')))
const vehicle = JSON.parse(await readFile('vehicles/daytona-675r-2014/vehicle.json', 'utf8'))
const scale = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const [rearX, rearH] = vehicle.registration.rear
const pos = (x, h, d) => new T.Vector3((x - rearX) * scale, -(h - rearH) * scale, d * scale)
const profile = xyz => pos(...xyz)

const body = regulatorMod.regulator(pos)
const bodyMeshes = []
body.traverse(o => { if (o.isMesh) bodyMeshes.push(o) })
const named = name => {
  const object = body.getObjectByName(name)
  assert.ok(object?.isMesh, `regulator model missing ${name}`)
  return object
}
body.updateMatrixWorld(true)
for (const object of bodyMeshes) object.material.side = T.DoubleSide

// Every modeled cooling rib and perimeter cheek must overlap the casing by a
// small positive volume. These are axis-aligned RoundedBox meshes, so their
// transformed bounds provide a direct model-contact check.
const bounds = object => {
  object.geometry.computeBoundingBox()
  return object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld)
}
const overlap = (a, b) => Math.min(a.max.x,b.max.x)-Math.max(a.min.x,b.min.x) > 0.05 &&
  Math.min(a.max.y,b.max.y)-Math.max(a.min.y,b.min.y) > 0.05 &&
  Math.min(a.max.z,b.max.z)-Math.max(a.min.z,b.min.z) > 0.05
const casing = bounds(named('cast-housing'))
const ribs = bodyMeshes.filter(o => o.name.startsWith('cooling-fin-'))
assert.equal(ribs.length, 10, 'expected ten individually modeled cooling fins')
for (const rib of ribs) {
  assert.ok(overlap(casing, bounds(rib)), `${rib.name}: does not reach/overlap the housing`)
}
for (const name of ['left-fin-cheek','right-fin-cheek','upper-perimeter','lower-perimeter']) {
  assert.ok(overlap(casing, bounds(named(name))), `${name}: does not reach/overlap the housing`)
}

// Point-in-solid sampling catches visible intersections without hiding them
// behind a broad clearance tolerance. At one explicitly identified wire root,
// only the tube cap (wire radius plus 1.2 mm) is exempt. Free ends, connector
// shells, retainers and all other wire points receive no such allowance.
const inside = (point, solid) => {
  const direction = new T.Vector3(1, 0.371390676, 0.173205081).normalize()
  const ray = new T.Raycaster(point, direction, 0, Infinity)
  const hits = ray.intersectObject(solid, false)
  return hits.length % 2 === 1
}
let solids = bodyMeshes
const worldBounds = new Map()
const collisionSamples = (object, allowedRoot = null) => {
  const geometry = object.geometry
  const attr = geometry.attributes.position
  const sampled = []
  const step = Math.max(1, Math.floor(attr.count / 320))
  const route = object.userData.routePoints
  let root = null
  if (allowedRoot && Array.isArray(route) && route.length >= 2) {
    const source = allowedRoot === 'start' ? route[0] : route.at(-1)
    root = allowedRoot === 'end' && object.userData.end instanceof T.Vector3
      ? object.userData.end.clone() : new T.Vector3(...source)
    object.parent?.localToWorld(root)
  }
  const rootRadius = Number(object.userData.routeRadius || 0) + 1.2
  for (let i = 0; i < attr.count; i += step) {
    const p = new T.Vector3().fromBufferAttribute(attr, i).applyMatrix4(object.matrixWorld)
    if (root && p.distanceTo(root) <= rootRadius) continue
    for (const solid of solids) {
      if (solid === object) continue
      if (!worldBounds.has(solid)) worldBounds.set(solid,bounds(solid))
      if (!worldBounds.get(solid).containsPoint(p)) continue
      if (inside(p, solid)) {
        sampled.push({ point: p, solid: solid.name })
        break
      }
    }
  }
  return sampled
}
function tubeLength(mesh) {
  const positions=mesh.geometry.attributes.position
  const rings=[]
  const { radialSegments, tubularSegments } = mesh.geometry.parameters
  for(let i=0;i<=tubularSegments;i++){
    const center=new T.Vector3()
    for(let j=0;j<radialSegments;j++)
      center.add(new T.Vector3().fromBufferAttribute(positions,i*(radialSegments+1)+j))
    rings.push(center.multiplyScalar(1/radialSegments))
  }
  let length=0
  for(let i=1;i<rings.length;i++)length+=rings[i-1].distanceTo(rings[i])
  return length
}

const electrical = []
const held = harnessMod.harness(-1)
const frame = harnessMod.frameHarness(-1)
held.updateMatrixWorld(true)
frame.updateMatrixWorld(true)
for (const [group, label] of [[held,'fairing harness'],[frame,'frame harness']]) {
  group.traverse(object => {
    if (!object.isMesh || !/regulator|main-(910|948)/.test(object.name)) return
    electrical.push({ object, label })
  })
}

const violations = []
for (const { object, label } of electrical) {
  const root = object.name.startsWith('regulator-harness-') ? 'start' :
    /^main-(910|948)$/.test(object.name) ? 'end' : null
  const samples = collisionSamples(object, root)
  if (samples.length) violations.push(`${label}/${object.name}: ${samples.length} sampled vertices inside ${samples[0].solid} near ` +
    `${samples[0].point.toArray().map(x=>x.toFixed(1)).join(',')} mm`)
}

// Check the two catalogued service connector locations using the same anchor
// axes as model.ts. Include both boots, guards and the moving latch.
for (const anchor of vehicleMod.anchors.filter(a=>a.motion==='reg'&&a.side==='L')) {
  const connector = hardwareMod.connector()
  connector.position.copy(profile(anchor.position))
  connector.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(...anchor.axis).normalize())
  if(anchor.side==='R'||anchor.motion==='reg')connector.rotateZ(Math.PI)
  connector.updateMatrixWorld(true)
  const shellMeshes=[]
  connector.traverse(o=>{
    if(o.isMesh)shellMeshes.push(o)
  })
  assert.ok(shellMeshes.length>0,`${anchor.key}: connector body meshes not found`)
  for(const mesh of shellMeshes){
    const samples=collisionSamples(mesh)
    if(samples.length) violations.push(`${anchor.key}/${mesh.name}: ${samples.length} sampled vertices inside ${samples[0].solid} at `+
      `${samples[0].point.toArray().map(x=>x.toFixed(1)).join(',')} mm`)
  }
}

// Exercise the real removal/install regulator steps and lead-end deformation
// used by pose(). This samples only model collisions; it does not assert that
// the illustrated path or connector form matches an actual motorcycle.
function animatedModel() {
  const pieces=[]
  const tools=new Map()
  const add=(id,group,mesh,home=new T.Vector3())=>{
    mesh.position.copy(home)
    pieces.push({id,group,mesh,home:home.clone()})
    return mesh
  }
  for(const anchor of vehicleMod.anchors){
    if(anchor.kind==='point')continue
    const mesh=anchor.kind==='coupler'?hardwareMod.connector():hardwareMod.screw(anchor.kind)
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(...anchor.axis).normalize())
    if(anchor.kind==='coupler'&&(anchor.side==='R'||anchor.motion==='reg'))mesh.rotateZ(Math.PI)
    add(anchor.key,anchor.kind==='coupler'?'connector':'fastener',mesh,profile(anchor.position))
    if(anchor.kind!=='coupler')tools.set(anchor.key,new T.Group())
  }
  add('regL','side',regulatorMod.regulator(pos))
  add('regulatorBracketL','side',regulatorBracket(pos))
  add('harnessL','side',harnessMod.harness(-1))
  add('loomL','frame',harnessMod.frameHarness(-1))
  add('upperL','side',new T.Group(),profile([927,370,-130]))
  return {pieces,tools}
}
const animated=animatedModel()
const animatedRegulator=animated.pieces.find(p=>p.id==='regL').mesh
animatedRegulator.traverse(object=>{if(object.isMesh)object.material.side=T.DoubleSide})
solids=[]
animatedRegulator.traverse(object=>{if(object.isMesh)solids.push(object)})
const support=animated.pieces.find(p=>p.id==='regulatorBracketL').mesh
support.traverse(o=>{if(o.isMesh)solids.push(o)})
const dynamicFailures=[]
const loopLengths=new Map()
for(const [phase,stepId] of [
  ['off','regulator-off-l'], ['off','fairing-hook-off-l'],
  ['on','regulator-on-l'], ['on','fairing-hookin-l'],
  ['off','indicator-off-l'], ['on','indicator-on-l'],
]){
  const steps=sideMod.side[phase]
  const index=steps.findIndex(step=>step.id===stepId)
  assert.ok(index>=0,`${phase}/${stepId}: step missing from side catalog`)
  const lengthSeries = new Map([['main-910',[]],['main-948',[]]])
  for(const t of [0,.15,.3,.45,.6,.75,.9,1,.5,0]){
    const state=motionMod.state(steps,phase,index,t)
    motionMod.pose(animated,state,'','')
    for(const id of ['regL','regulatorBracketL','harnessL','loomL']){
      const piece=animated.pieces.find(p=>p.id===id)
      piece.mesh.updateMatrixWorld(true)
    }
    assert.equal(support.visible,animatedRegulator.visible,stepId+' bracket visibility')
    assert.ok(support.matrixWorld.equals(animatedRegulator.matrixWorld),stepId+' bracket motion')
    worldBounds.clear()
    const electricalPieces=[]
    for(const id of ['harnessL','loomL']){
      const group=animated.pieces.find(p=>p.id===id).mesh
      group.traverse(object=>{
        if(object.isMesh&&/regulator|indicator|main-(910|948)/.test(object.name))
          electricalPieces.push({object,label:`${phase}/${t}/${id}`})
      })
    }
    {
      const loom=animated.pieces.find(p=>p.id==='loomL').mesh
      for(const name of lengthSeries.keys()){
        const lead=loom.getObjectByName(name)
        assert.ok(lead?.isMesh,`${stepId}/${name}: dynamic service loop missing`)
        lengthSeries.get(name).push(tubeLength(lead))
      }
    }
    for(const {object,label} of electricalPieces){
      const root = object.name.startsWith('regulator-harness-') ? 'start' :
        /^main-(910|948)$/.test(object.name) ? 'end' : null
      const samples=collisionSamples(object,root)
      if(samples.length)dynamicFailures.push(`${label}/${object.name}: ${samples.length} vertices in ${samples[0].solid}`)
    }
    for(const id of ['reg-L-0','reg-L-1','indicator-L-0']){
      const connector=animated.pieces.find(p=>p.id===id).mesh
      connector.updateMatrixWorld(true)
      const lock=connector.getObjectByName('lock')
      const shell=connector.getObjectByName('plug-shell')
      const limit=mesh=>{
        mesh.geometry.computeBoundingBox()
        return mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix)
      }
      assert.ok(limit(lock).min.y>limit(shell).max.y,`${phase}/${t}/${id}: latch pressed into shell`)
      connector.traverse(object=>{
        if(!object.isMesh)return
        const samples=collisionSamples(object)
        if(samples.length)dynamicFailures.push(`${phase}/${t}/${id}/${object.name}: ${samples.length} vertices in ${samples[0].solid}`)
      })
    }
  }
  for(const [name,lengths] of lengthSeries){
    const spread=Math.max(...lengths)-Math.min(...lengths)
    const target=110*scale
    const mean=lengths.reduce((a,b)=>a+b,0)/lengths.length
    assert.ok(spread<=1.5,`${stepId}/${name}: service-loop length changes by ${spread.toFixed(2)} mm`)
    assert.ok(Math.abs(mean-target)<=2,`${stepId}/${name}: mean length ${mean.toFixed(2)} mm differs from illustrative ${target.toFixed(2)} mm`)
    loopLengths.set(`${stepId}/${name}`,{spread,mean})
  }
}
if(dynamicFailures.length)violations.push(...dynamicFailures)

assert.deepEqual(violations, [], 'regulator / electrical model intersections:\n' + violations.join('\n'))

const maxLoopSpread=Math.max(...[...loopLengths.values()].map(row=>row.spread))
console.log(`PASS model fit: ${ribs.length} fins and 4 perimeter parts contact the housing; ${electrical.length} regulator harness meshes and three plugs avoid sampled regulator and support solids; regulator, hook and indicator poses keep service-loop length within ${maxLoopSpread.toFixed(2)} mm spread`)
