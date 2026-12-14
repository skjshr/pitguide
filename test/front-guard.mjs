import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import * as T from 'three'

// Exercise the production geometry, timeline and arbitrary seeks. These
// invariants do not establish fit or a safe route on the physical motorcycle.
const root = new URL('../', import.meta.url)
const bundle = new URL('.local/vehicle/front-guard.mjs', root)
await build({
  stdin: {
    contents: `
      export { state, pose } from './src/motion'
      export { guides } from './src/catalog/side'
      export { pos } from './src/model'
      export { frontGuardDriver } from './src/hardware'
      export { guardBolt, fenderEar, lowerForkMount } from './src/front-mount'
      export { brakeLink } from './src/front-hose'
    `,
    resolveDir: fileURLToPath(root), loader: 'ts',
  },
  bundle: true, platform: 'node', external: ['three', 'three/*'], format: 'esm',
  outfile: fileURLToPath(bundle),
})
const { state, pose, guides, pos, fenderEar, lowerForkMount, brakeLink, frontGuardDriver, guardBolt } = await import(bundle)
// In the service view the wheel is absent. In the assembled view it
// must be free to turn at every angle. Bound both rotating surfaces by
// cylinders around the actual axle, independently of their angular pose.
const bytes = await readFile(new URL('public/cad/detail.glb', root))
const loader = new GLTFLoader().register(() => ({ name:'no-textures',loadTexture:()=>Promise.resolve(null) }))
const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.length), '')
scene.scale.setScalar(1000)
scene.updateMatrixWorld(true)
const brakes=scene.getObjectByName('Front_twin_discs_and_cast_Brembo_calipers')
const axle=pos(1105,533,0)
const envelopes=['Brake rotor | stainless','Brake carrier | dark alloy'].map(name=>{
  const part=brakes.children.find(mesh=>mesh.material.name===name)
  const points=part.geometry.getAttribute('position')
  let radius=0,width=0
  for(let i=0;i<points.count;i++){
    const p=new T.Vector3().fromBufferAttribute(points,i).applyMatrix4(part.matrixWorld).sub(axle)
    radius=Math.max(radius,Math.hypot(p.x,p.y))
    width=Math.max(width,Math.abs(p.z))
  }
  assert.ok(radius>0&&width>0)
  return {name,radius,width}
})
function checkRotation(mesh,side){
  if(!mesh.isMesh)return
  const bounds=new T.Box3().setFromObject(mesh,true).translate(axle.clone().negate())
  const near=bounds.clampPoint(new T.Vector3(),new T.Vector3())
  for(const {name,radius,width} of envelopes){
    assert(Math.hypot(near.x,near.y)>radius||Math.abs(near.z)>width,
      side+' '+mesh.name+' overlaps rotating envelope of '+name)
  }
}
const guide = guides.find(g => g.key === 'front')
const model = { pieces: [], tools: new Map() }
function add(id, group, mesh = new T.Group(), home = new T.Vector3()) {
  model.pieces.push({ id, group, mesh, home })
  return mesh
}
const panel = add('frontC', 'front')
const wheel = add('frontWheel', 'frame')
const hose = add('frontBrakeLink', 'frame', brakeLink(pos))
const anchors = state(guide.off, 'off', 2, 0).list
assert.equal(anchors.length, 4)
const screws = anchors.map(a => {
  model.tools.set(a.key, frontGuardDriver())
  return add(a.key, 'fastener', guardBolt(), pos(...a.position))
})
for (const [side, sign] of [['R', 1], ['L', -1]]) {
  const ear = add('frontEar' + side, 'front', fenderEar(pos, sign, new T.MeshBasicMaterial({ side: T.DoubleSide })))
  const stay = add('frontGuardMount' + side, 'frame', lowerForkMount(pos, sign))
  ear.updateMatrixWorld(true)
  for (const head of ear.children.filter(c => c.name === 'guard-witness')) {
    const axis = new T.Vector3(0, 0, 1).applyQuaternion(head.quaternion)
    assert(axis.distanceTo(new T.Vector3(0, 0, sign)) < 1e-6, 'assembled bolt faces out through its bore')
  }
  stay.updateMatrixWorld(true)
  for(const assembly of [ear,stay]) assembly.traverse(mesh=>checkRotation(mesh,side))
  const targets = [...ear.children.filter(c => c.name !== 'guard-witness'), ...stay.children]
  for (const a of anchors.filter(a => a.side === side)) {
    const origin = pos(...a.position)
    const ray = new T.Raycaster(origin.clone(), new T.Vector3(0, 0, -sign), 0, 36)
    for (const radius of [0, 3, 5]) {
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6
        ray.ray.origin.copy(origin).add(new T.Vector3(radius * Math.cos(angle), radius * Math.sin(angle), sign * 8))
        const hits = ray.intersectObjects(targets, false)
        if (radius < 5) assert.equal(hits.length, 0, a.key + ' unobstructed bore')
        else for (const name of ['guard-fastener-cup', 'mudguard-fixed-receiver']) {
          assert(hits.some(hit => hit.object.name === name), a.key + ' missing ' + name)
        }
      }
    }
  }
}
function at(phase, step, t) {
  const r = state(guide[phase], phase, step, t)
  pose(model, r, '', '')
  assert(!wheel.visible, 'front wheel is already off during this illustration')
  for (const piece of model.pieces) {
    if (piece.group === 'front') assert(piece.mesh.position.equals(panel.position))
    if (piece.group === 'frame') assert(piece.mesh.position.equals(piece.home))
  }
  return r
}
const tube = () => hose.children[0].geometry.attributes.position.array.slice()
at('off', 1, 0)
const attached = tube()
at('off', 1, 1)
const released = tube()
assert.notDeepEqual(released, attached)
for (const k of [0, attached.length - 39]) {
  for (let i = 0; i < 3; i++) {
    const centre = p => (p[k + i] + p[k + 18 + i]) / 2
    assert(Math.abs(centre(attached) - centre(released)) < .001, 'hose ends stay connected')
  }
}
let last = 0
for (const phase of ['off', 'on']) {
  const on = phase === 'on'
  const used = new Set()
  for (let i = 0; i <= 200; i++) {
    const t = i / 200
    const chapter = on ? (t<.27 ? 0 : t<.59 ? 1 : 2) : (t<.67 ? 2 : 3)
    const {from,to,parked}=guide[phase][chapter].clip
    const r = at(phase, chapter, (t-from)/(to-from))
    const distance = panel.position.length()
    assert(on ? distance <= last : distance >= last)
    if (distance > .001) assert(screws.every(s => !s.visible), 'panel cannot travel on installed screws')
    assert.deepEqual(tube(), released)
    for (const [key, tool] of model.tools) {
      if (!tool.visible) continue
      assert.equal(distance, 0)
      assert(!on || t > .59, 'all four threads must be started before tool use')
      used.add(key)
    }
    if (on && i === 117) assert(screws.every((s, j) => s.visible && s.position.distanceTo(pos(...anchors[j].position)) > 0))
    last = distance
    assert.equal(r.list.length, parked?0:4)
    if(!parked)for(const [j,a] of anchors.entries()){
      const local=r.chapterSegment(j)
      assert(local.from>=0&&local.to<=1,'target remains inside current chapter')
      assert.equal(r.bolt(a).hand,on&&chapter===1)
    }
  }
  assert.equal(used.size, 4)
  assert(on ? last === 0 : last > 320)
}
assert(screws.every((s, j) => s.visible && s.position.equals(pos(...anchors[j].position))))
at('on', 3, 1)
assert.deepEqual(tube(), attached)
at('on', 3, .46)
const partial = tube()
at('off', 2, .94)
at('on', 3, .46)
assert.deepEqual(tube(), partial, 'seek is deterministic')
// Test the visible tip and index, including the mirrored fork leg.
for(const phase of ['off','on']){
  for(const [i,anchor] of anchors.entries()){
    const {from,to}=at(phase,2,0).chapterSegment(i)
    const screw=screws[i], tool=model.tools.get(anchor.key)
    const axis=new T.Vector3(...anchor.axis).normalize()
    let prev,turn=0
    for(let j=0;j<=48;j++){
      const u=phase==='off'?.15+.45*j/48:.22+.56*j/48
      at(phase,2,from+u*(to-from))
      assert(screw.visible&&tool.visible)
      const tip=tool.getObjectByName('hex-bit').localToWorld(new T.Vector3(0,-1.6,0))
      const socket=screw.getObjectByName('drive-estimate').localToWorld(new T.Vector3(0,.55,0))
      assert(tip.distanceTo(socket)<.025,'bit on socket during the drive')
      const marker=tool.getObjectByName('turn-index').getWorldPosition(new T.Vector3()).sub(tool.position).projectOnPlane(axis)
      if(prev)turn+=Math.atan2(prev.clone().cross(marker).dot(axis),prev.dot(marker))
      prev=marker
    }
    assert(phase==='off'?turn>Math.PI*3:turn < -Math.PI, 'turn follows the screw')
  }
}
pose(model, null, '', '')
assert(!hose.visible && wheel.visible)
console.log('PASS front guard bores, rotating disc clearance, attached supports, hose continuity, hand pass and four tool sequences')
