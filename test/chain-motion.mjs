import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as T from 'three'

// CPU regression for the chain guard's motion and the shared estimated mount
// centres. It does not assert physical fit or a measured extraction path.
const root = new URL('../', import.meta.url)
const out = new URL('.local/qa/chain-motion/', root)
await mkdir(out, { recursive: true })
const bundle = new URL('bundle.mjs', out)
await build({
  stdin: {
    contents: `
      export { state, pose, chainTravel } from './src/motion'
      export { anchors } from './src/catalog/vehicle'
      export { pos, mm } from './src/model'
      export { chainBit, chainScrew } from './src/hardware'
      export { chainGuard, chainArm } from './src/chain-guard'
    `,
    resolveDir: fileURLToPath(root), loader: 'ts',
  },
  bundle: true, platform: 'node', external: ['three', 'three/*'], format: 'esm',
  outfile: fileURLToPath(bundle),
})
const { state, pose, chainTravel, anchors, pos, mm, chainGuard, chainArm, chainBit, chainScrew } = await import(bundle)
const procedures = JSON.parse(await readFile(new URL('../vehicles/daytona-675r-2014/procedures.json', import.meta.url), 'utf8'))
const pattern = JSON.parse(await readFile(new URL('../vehicles/daytona-675r-2014/chain-guard.json', import.meta.url), 'utf8'))
const chainCourse = procedures.courses.find(course => course.key === 'chain')
assert(chainCourse, 'chain course exists')
const byId = new Map(procedures.steps.map(s => [s.id, s]))
const offSteps = chainCourse.off.map(id => byId.get(id))
const onSteps = chainCourse.on.map(id => byId.get(id))
assert([...offSteps, ...onSteps].every(Boolean), 'all chain course ids resolve to procedure data')
const offIndex = offSteps.findIndex(s => s.motion === 'fend-chain')
const onIndex = onSteps.findIndex(s => s.motion === 'fend-chain-hole')
assert.equal(offIndex, 1, 'removal chain motion follows the identify step')
assert.equal(onIndex, 0, 'installation begins at alignment')

const mounts = anchors.filter(a => a.motion === 'fend-chain')
assert.equal(mounts.length, 2, 'exactly two guard fasteners are represented')
assert.equal(pattern.mounts.length, 2)
for (const [i, mount] of pattern.mounts.entries()) {
  assert.deepEqual(mounts[i].position, mount.center, 'anchor and estimated guard hole share one centre')
  assert.deepEqual(mounts[i].axis, mount.axis, 'anchor and estimated leg face share one axis')
}

const guard = new T.Group()
guard.add(chainGuard(pos))
const arm = new T.Group()
arm.add(chainArm(pos))
guard.updateMatrixWorld(true)
arm.updateMatrixWorld(true)
// Sweep the estimated M6 clearance envelope through each guard foot and its
// swingarm receiver. Coordinates are model millimetres after pos() scaling.
// Start 12 profile units (about 19.5 mm) outboard, then test 20 mm inward.
for (const mount of pattern.mounts) {
  const [x, h, z] = mount.center
  const s = Math.sign(mount.axis[2])
  const centre = pos(x, h, z)
  const axis = new T.Vector3(0, 0, s)
  const radial = [new T.Vector3(1, 0, 0), new T.Vector3(0, 1, 0)]
  const targets = [...guard.children, ...arm.children]
  // The centre ray is a negative-control path. An 8 mm radius ray is a
  // positive control that should hit the surrounding foot material.
  const centreOrigin = centre.clone().addScaledVector(axis, 12 * mm)
  const centreRay = new T.Raycaster(centreOrigin, axis.clone().negate(), 0, 12 * mm + 20)
  const centreHits = centreRay.intersectObjects(targets, true)
  assert.equal(centreHits.length, 0,
    `${mount.label} centre ray blocked by ${centreHits[0]?.object.name ?? 'unknown'}`)
  const wallOrigin = centreOrigin.clone().add(new T.Vector3(8, 0, 0))
  const wallRay = new T.Raycaster(wallOrigin, axis.clone().negate(), 0, 12 * mm + 20)
  const wallHits = wallRay.intersectObjects(targets, true)
  assert(wallHits.length > 0, `${mount.label} positive control missed surrounding material`)
  for (let direction = 0; direction < 12; direction++) {
    const angle = direction * Math.PI / 6
    const offset = radial[0].clone().multiplyScalar(2.95 * Math.cos(angle))
      .addScaledVector(radial[1], 2.95 * Math.sin(angle))
    const origin = centre.clone().addScaledVector(axis, 12 * mm).add(offset)
    const ray = new T.Raycaster(origin, axis.clone().negate(), 0, 12 * mm + 20)
    const hits = ray.intersectObjects(targets, true)
    assert.equal(hits.length, 0,
      `${mount.label} ray ${direction}/12 blocked by ${hits[0]?.object.name ?? 'unknown'} at ${hits[0]?.distance.toFixed(3)} mm`)
  }
}

// The return lip used to cut through the rear seat at the fitted end
// of the slide. Test axial paths through the top sector of each boss
// against the actual moulding, independent of display opacity.
const moulding=guard.getObjectByName('chain-moulding')
const seats=arm.getObjectsByProperty('name','chain-seat')
assert.equal(seats.length,mounts.length)
for(const on of [false,true]) for (let sample=0;sample<=40;sample++) {
  const shift=chainTravel(sample/40,on)
  for(const seat of seats) {
    const rMax=seat.geometry.parameters.points.reduce((r,p)=>Math.max(r,p.x),0)
    const axis=new T.Vector3(0,-1,0).applyQuaternion(seat.quaternion)
    for(let i=-3;i<=3;i++) {
      const origin=seat.position.clone().sub(shift)
      origin.x+=Math.sin(i*.16)*rMax
      origin.y+=Math.cos(i*.16)*rMax
      const hits=new T.Raycaster(origin,axis,0,19).intersectObject(moulding)
      assert.equal(hits.length,0,'guard lip clears the seat envelope along the slide')
    }
  }
}

const model = { pieces: [], tools: new Map() }
function add(id, group, mesh = new T.Group(), home = new T.Vector3()) {
  mesh.position.copy(home)
  model.pieces.push({ id, group, mesh, home: home.clone() })
  return mesh
}
const panel = add('chainPanel', 'chain', guard)
const swingarm = add('swingarm', 'frame', arm)
const staticPart = add('fixedReference', 'seat')
const fasteners = mounts.map(a => {
  const home = pos(...a.position)
  const screw = add(a.key, 'fastener', chainScrew(), home)
  add('well-' + a.key, 'hole', new T.Group(), home)
  model.tools.set(a.key, chainBit())
  return screw
})
const homes = model.pieces.map(p => p.home.clone())
const armHome = swingarm.position.clone()
const screwHomes = mounts.map(a => pos(...a.position))

function sample(phase, index, t) {
  const guideSteps = phase === 'off' ? offSteps : onSteps
  const r = state(guideSteps, phase, index, t)
  pose(model, r, '', '')
  assert(swingarm.position.equals(armHome), 'swingarm remains fixed')
  assert(staticPart.position.equals(homes[2]), 'unrelated part remains fixed')
  for (const [i, p] of model.pieces.entries()) if (p.id.startsWith('well-'))
    assert(p.mesh.position.equals(homes[i]), 'mount witness remains fixed')
  return r
}
const bolts = r => mounts.map(a => r.bolt(a))
const toolVisible = () => mounts.map(a => model.tools.get(a.key).visible)
const close = (a, b, eps = 1e-5) => a.distanceTo(b) <= eps

// Removal: two screws leave one after the other; the shell does not travel
// until both are fully withdrawn. Tool visibility follows the active screw.
let previous = [0, 0]
let sawToolsOff = [false, false]
for (let i = 0; i <= 400; i++) {
  const t = i / 400
  const r = sample('off', offIndex, t)
  const current = bolts(r).map(b => b.n)
  for (let j = 0; j < 2; j++) assert(current[j] + 1e-8 >= previous[j], 'removal screw travel is monotone')
  assert(panel.position.distanceTo(new T.Vector3()) <= 1e-8 || current.every(n => n >= 1 - 1e-8), 'guard only moves after both screws clear')
  for (const [j, visible] of toolVisible().entries()) if (visible) {
    sawToolsOff[j] = true
    const bolt = r.bolt(mounts[j])
    assert(bolt.u > 0 && bolt.u < 1, 'tool remains within its screw operation interval')
  }
  previous = current
}
assert(sawToolsOff.every(Boolean), 'each removal screw receives its own tool pass')
const firstOut = bolts(sample('off', offIndex, .35 / .66))
assert(firstOut[0].n > .99 && firstOut[1].n < .01, 'rear screw clears before the forward screw begins')
const secondInProgress = bolts(sample('off', offIndex, .5 / .66))
assert(secondInProgress[0].n > .99 && secondInProgress[1].n > .1 && secondInProgress[1].n < .99,
  'forward screw is the only one moving in the second pass')
const clearState = sample('off', offIndex, 1)
assert(bolts(clearState).every(b => b.n >= 1 - 1e-8), 'both screws are withdrawn before the shell moves')
sample('off', offIndex, 1)
assert(panel.position.length() < 1e-8, 'fastener chapter ends with the guard still held')
for (let n = 0; n <= 100; n++) {
  sample('off', 2, n / 100)
  assert(fasteners.every(p => !p.visible), 'screws stay out during clearance')
}
const removed = panel.position.clone()
assert(removed.length() > 1, 'guard reaches a detached pose')

// Installation: seat first, start both by hand, then tool each screw in
// sequence. A forward/backward seek must reproduce identical transforms.
sample('on', onIndex, 0)
assert(close(removed, panel.position), 'the alignment chapter begins in the separated pose')
sample('on', onIndex, 1)
assert(panel.position.length() < 1e-8, 'guard is seated before either hand-start')
const hand = sample('on', 1, (.55 - .31) / .31)
const handBolts = bolts(hand)
for (const phase of ['off','on']) {
  for (const i of phase==='off'?[1]:[1,2]) for (const progress of [0,.5,1]) {
    const stateAtSeek=state(phase==='off'?offSteps:onSteps,phase,i,progress)
    for (const [j,a] of mounts.entries()) {
      const {from,to}=stateAtSeek.chapterSegment(j)
      assert(0<=from&&from<to&&to<=1,'selecting a screw stays in the displayed chapter')
      assert.equal(stateAtSeek.bolt(a).hand,phase==='on'&&i===1)
    }
  }
}
for (const [j,a] of mounts.entries()) {
  const r=state(offSteps,'off',1,0), {from,to}=r.chapterSegment(j)
  sample('off',1,from+(to-from)*.9)
  assert(fasteners[j].visible&&fasteners[j].userData.chainVisibility>0&&fasteners[j].userData.chainVisibility<1)
  assert(Math.abs(fasteners[j].position.distanceTo(screwHomes[j])-22)<1e-6,'fade only after withdrawal')
}
sample('on',1,(.55-.31)/.31)
assert(handBolts.every(b => b.n > 0 && b.n < 1 && b.hand), 'both screws are hand-started before tool use')
assert(toolVisible().every(v => !v), 'no driver appears during hand-start pass')
for (let i = 0; i < mounts.length; i++) {
  const axis = new T.Vector3(...mounts[i].axis).normalize()
  const axial = fasteners[i].position.clone().sub(screwHomes[i]).dot(axis)
  assert(Math.abs(axial - 22 * handBolts[i].n) < 1e-4, 'hand-start leaves the estimated screw engagement visible')
}
const firstTorque = sample('on', 2, (.71 - .62) / .33)
assert(toolVisible()[0] && !toolVisible()[1], 'rear screw is torqued before forward screw')
assert(bolts(firstTorque)[0].n < handBolts[0].n, 'first screw advances during final tool pass')
const secondTorque = sample('on', 2, (.87 - .62) / .33)
assert(!toolVisible()[0] && toolVisible()[1], 'forward screw receives the second tool pass')
const installedTools = [false, false]
for (const t of [.65, .71, .79, .82, .87, .94]) {
  const r = sample('on', 2, (t - .62) / .33)
  for (const [i, visible] of toolVisible().entries()) {
    if (visible) {
      installedTools[i] = true
      assert(!bolts(r)[i].hand && bolts(r)[i].n < 1, 'driver acts on the started screw')
    }
  }
}
assert(installedTools.every(Boolean), 'each installation screw receives a separate final tool pass')
sample('on', 3, 1)
assert(panel.position.length() < 1e-8, 'guard ends seated')
assert(fasteners.every((p, i) => close(p.position, screwHomes[i])), 'both screws finish at their estimated seats')

function snapshot(phase, i, t) {
  sample(phase, i, t)
  return {
    panel: panel.position.toArray(),
    screws: fasteners.map(p => ({ p: p.position.toArray(), q: p.quaternion.toArray(), visible: p.visible })),
    tools: [...model.tools.values()].map(p => p.visible
      ? ({ p: p.position.toArray(), q: p.quaternion.toArray(), visible: true })
      : ({ visible: false })),
  }
}
for (const [phase, step] of [['off', 1], ['on', 2]]) {
  for (const [i, mount] of mounts.entries()) {
    const range = sample(phase, step, .5).chapterSegment(i)
    const tool = model.tools.get(mount.key), screw = fasteners[i]
    const index = tool.getObjectByName('rotation-index')
    let prev, signedAngle = 0
    for(let j=0; j<=48; j++){
      const u=.22+.55*j/48
      sample(phase, step, range.from + u * (range.to - range.from))
      assert(tool.visible && screw.visible)
      const tip=tool.getObjectByName('bit-tip').localToWorld(new T.Vector3(0,-2.7,0))
      const socket=screw.getObjectByName('socket-estimate').getWorldPosition(new T.Vector3())
      assert(tip.distanceTo(socket)<.08, 'estimated bit remains in contact')
      const axis=new T.Vector3(...mount.axis)
      const radial=index.getWorldPosition(new T.Vector3()).sub(tool.position).projectOnPlane(axis)
      if(prev)signedAngle+=Math.atan2(prev.clone().cross(radial).dot(axis),prev.dot(radial))
      prev=radial
    }
    assert(phase==='off'?signedAngle>Math.PI*3:signedAngle < -Math.PI, 'index rotates with the screw in the intended direction')
  }
}
for (const [phase, rows] of [['off',offSteps],['on',onSteps]]) for (const i of rows.keys()) {
  const times = phase === 'off' ? [0, .2, .45, .7, 1, .39] : [0, .31, .39, .55, .71, .87, 1, .55]
  for (const t of times) {
    const first = snapshot(phase, i, t)
    for (const other of [...times].reverse()) snapshot(phase, i, other)
    assert.deepEqual(snapshot(phase, i, t), first, 'arbitrary reverse seek is deterministic at t=' + t)
  }
}

console.log('PASS chain guard: 2 open estimated bores, ordered two-screw removal/install, hand-start before tool, fixed swingarm, reversible seeks')
