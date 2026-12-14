import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import * as T from 'three'

const out = path.resolve('.local/vehicle/kinematics')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild',
  'src/motion.ts', 'src/catalog/side.ts', 'src/catalog/vehicle.ts', 'src/hardware.ts', 'src/infill.ts',
  'src/canopy.ts', 'src/exterior.ts',
  '--bundle', '--format=esm', '--platform=node', `--outbase=src`, `--outdir=${out}`,
], { stdio: 'inherit' })
const [motion, sideMod, vehicleMod, hardware, panels, canopyMod, exteriorMod] = await Promise.all([
  import(pathToFileURL(path.join(out, 'motion.js'))),
  import(pathToFileURL(path.join(out, 'catalog/side.js'))),
  import(pathToFileURL(path.join(out, 'catalog/vehicle.js'))),
  import(pathToFileURL(path.join(out, 'hardware.js'))),
  import(pathToFileURL(path.join(out, 'infill.js'))),
  import(pathToFileURL(path.join(out, 'canopy.js'))),
  import(pathToFileURL(path.join(out, 'exterior.js'))),
])
const { state, pose, marker, focus, couplerMoving } = motion
const { side, guides } = sideMod
const { anchors, targets } = vehicleMod
const { mirrorMount } = exteriorMod
const mm = 1375 / 845
const home = ([x, h, d]) => new T.Vector3((x - 260) * mm, (533 - h) * mm, d * mm)
const axis = (p) => new T.Vector3(...p).normalize()

// The head must sit over a real opening and not a painted dot. Check the
// panel alone so the retained marker or tooling cannot fake a visible edge.
for (const [id, s] of [['radUpper','R'],['radUpper','L'],['radLower','C']]) {
  const panel = panels.infill(id,s,(...p) => home(p))
  const fasteners = anchors.filter(a=>s==='C'?a.motion==='low':a.motion==='high'&&a.side===s)
  assert.equal(panel.children.length,fasteners.length,id+s+' collar count')
  for (const a of fasteners) {
    const n = axis(a.axis)
    const u = n.clone().cross(new T.Vector3(0,0,1)).normalize()
    const v = n.clone().cross(u)
    const start = home(a.position).addScaledVector(n,10)
    const hit = p => new T.Raycaster(p,n.clone().negate(),0,20).intersectObject(panel,true).length
    assert.equal(hit(start),0,a.key+' rivet centre obstructed')
    const rim = Array.from({length:12},(_,i)=>i*Math.PI/6)
    assert.ok(rim.every(t=>hit(start.clone().addScaledVector(u,6*Math.cos(t)).addScaledVector(v,6*Math.sin(t)))),a.key+' incomplete rim')
  }
}

function makeModel() {
  const pieces = []
  const tools = new Map()
  const add = (id, group, mesh, at = new T.Vector3()) => {
    mesh.position.copy(at)
    pieces.push({ id, group, mesh, home: at.clone() })
    return mesh
  }
  // Use the real anchor hardware for all fastener and electrical movement.
  for (const a of anchors) {
    if (a.kind === 'point') continue
    let mesh
    if (a.kind === 'coupler') {
      mesh = hardware.connector()
      mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), axis(a.axis))
      if (a.side === 'R') mesh.rotateZ(Math.PI)
      add(a.key, 'connector', mesh, home(a.position))
    } else {
      mesh = a.kind === 'nut' ? hardware.mirrorNut() : hardware.screw(a.kind)
      if (a.kind === 'nut') mesh.add(hardware.mirrorCap())
      mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), axis(a.axis))
      add(a.key, 'fastener', mesh, home(a.position))
      const ring = new T.Mesh(new T.TorusGeometry(5.7, 1.25, 8, 24), new T.MeshStandardMaterial())
      add(`well-${a.key}`, 'hole', ring, home(a.position))
    tools.set(a.key, a.kind === 'nut' ? hardware.mirrorSocket() : new T.Group())
    }
  }
  const cube = (id, group, at = new T.Vector3()) => add(id, group, new T.Mesh(new T.BoxGeometry(24, 12, 5), new T.MeshStandardMaterial()), at)
  for (const s of ['R', 'L']) {
    const studAnchor = anchors.find(a => a.motion === 'stud' && a.side === s)
    assert.ok(studAnchor, `${s}: stud anchor missing`)
    cube(`upper${s}`, 'side', home([970, 370, (s === 'R' ? 1 : -1) * 130]))
    cube(`lower${s}`, 'side', home([800, 540, (s === 'R' ? 1 : -1) * 130]))
    cube(`blinker${s}`, 'indicator', home([1013, 336, (s === 'R' ? 1 : -1) * 150]))
    cube(`hooks${s}`, 'side', home([950, 280, (s === 'R' ? 1 : -1) * 130]))
    cube(`stud${s}`, 'side', home(studAnchor.position))
    cube(`trim${s}`, 'trim')
    cube(`radUpper${s}`, 'radUpper')
    cube(`radLower${s}`, 'radLower')
    cube(`guard${s}`, 'guard')
    add(`mirror${s}`, 'screen', canopyMod.mirror(s === 'R' ? 1 : -1))
  }
  for (const id of ['seat', 'passenger', 'screenC', 'noseWingR', 'noseWingL', 'tailTopR', 'tailTopL', 'tailBaseC', 'front', 'rear', 'chain']) {
    const group = id === 'seat' || id === 'passenger' || id.startsWith('tail') ? 'tail' : id === 'front' ? 'front' : id === 'rear' ? 'rear' : id === 'chain' ? 'chain' : id.startsWith('nose') ? 'nose' : 'screen'
    cube(id, group)
  }
  return { pieces, tools }
}
const vecState = (obj) => ({ p: obj.mesh.position.toArray(), q: obj.mesh.quaternion.toArray(), visible: obj.mesh.visible })
const equalState = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const find = (model, id) => model.pieces.find(p => p.id === id)
const lockY = (model, id) => find(model, id)?.mesh.getObjectByName('lock')?.position.y

assert.equal(side.off.length, 19, `expected 19 removal steps, found ${side.off.length}`)
assert.equal(side.on.length, 20, `expected 20 installation steps, found ${side.on.length}`)
assert.equal(side.off.filter(s => s.motion === 'indicator').length, 2)
assert.equal(side.on.filter(s => s.motion === 'indicator').length, 2)
assert.equal(side.off.filter(s => s.motion === 'reg').length, 1)
assert.equal(side.on.filter(s => s.motion === 'reg').length, 1)
assert.match(side.off.find(s => s.motion === 'battery').body, /負極.*次に赤い正極/)
assert.match(side.on.find(s => s.motion === 'battery').body, /正極.*次に黒い負極/)
for (const a of anchors.filter(a => a.side === 'R' || a.side === 'L')) {
  assert.equal(Math.sign(a.position[2]), a.side === 'R' ? 1 : -1, `${a.key}: left/right anchor side reversed`)
}
assert.ok(anchors.find(a => a.label === 'フック・前').position[0] > anchors.find(a => a.label === 'フック・後').position[0], 'front/rear hook anchors reversed')

// Electrical and mechanical dependency ordering must keep the panels supported.
const oi = Object.fromEntries(side.off.map((s, i) => [s.id, i]))
assert.ok(oi['seat'] < oi['battery-off'])
assert.ok(oi['fairing-hook-off-r'] < oi['indicator-off-r'])
assert.ok(oi['fairing-hook-off-l'] < oi['regulator-off-l'])
assert.ok(oi['regulator-off-l'] < oi['indicator-off-l'])
const ii = Object.fromEntries(side.on.map((s, i) => [s.id, i]))
assert.ok(ii['indicator-on-r'] < ii['fairing-hookin-r'])
assert.ok(ii['indicator-on-l'] < ii['regulator-on-l'])
assert.ok(ii['regulator-on-l'] < ii['fairing-hookin-l'])
assert.ok(ii['battery-on'] < ii['seatback'])
assert.ok(ii['seatback'] < ii['final'])

// The locating stud must clear sideways before the panel travels rearward on
// removal. On install the panel travels forward first, then moves inward to
// seat the stud. Sample the state API directly so both sides are checked even
// if the visible anchor is hidden by a test fixture.
const shiftAt = (phase, which, id, t) => {
  const steps = side[phase]
  const i = steps.findIndex(step => step.id === id)
  assert.ok(i >= 0, `${phase}/${id}: step missing`)
  return state(steps, phase, i, t).shift(which)
}
for (const s of ['R', 'L']) {
  const sign = s === 'R' ? 1 : -1
  const offStudId = `fairing-stud-off-${s.toLowerCase()}`
  const offHookId = `fairing-hook-off-${s.toLowerCase()}`
  const onHookId = `fairing-hookin-${s.toLowerCase()}`
  const onStudId = `fairing-stud-on-${s.toLowerCase()}`
  const connected = makeModel()
  const sockets = anchors.filter(a => a.kind === 'coupler' && a.side === s && !a.key.startsWith('ex-'))
    .map(a => find(connected, a.key).mesh)
  assert.equal(sockets.length, s === 'R' ? 1 : 3)
  const rest = sockets.map(obj => obj.quaternion.clone())
  // The two connector halves must follow the same tilt as their parent panel
  // while still mated. Include a repeated and a reverse seek to catch drift.
  for (const [p, id] of [['off', offStudId], ['off', offHookId], ['on', onHookId], ['on', onStudId]]) {
    const step = side[p].findIndex(j => j.id === id)
    for (const t of [0, .4, .4, 1, .25]) {
      pose(connected, state(side[p], p, step, t), '', '')
      const tilt = find(connected, 'upper'+s).mesh.quaternion
      sockets.forEach((obj, i) => {
        const desired = rest[i].clone().premultiply(tilt)
        assert.ok(obj.quaternion.angleTo(desired) < 1e-6, id + ': connector did not follow the cowl')
      })
    }
  }
  pose(connected, null, '', '')
  sockets.forEach((obj, i) => assert.ok(obj.quaternion.angleTo(rest[i]) < 1e-6))
  const offClear0 = shiftAt('off', s, offStudId, 0)
  const offClear1 = shiftAt('off', s, offStudId, 1)
  assert.ok(Math.abs(offClear1.x - offClear0.x) < 0.5,
    `${s}: rearward travel started before the frame stud cleared`)
  assert.ok(sign * offClear1.z > sign * offClear0.z + 8 * mm,
    `${s}: removal did not first separate the fairing outwards`)

  // The upper mounts cannot follow the lower stud's entire lateral
  // excursion. Test both actual marker positions, including the panel tilt.
  const lugs = anchors.filter(a => a.motion === 'hook' && a.side === s)
  assert.equal(lugs.length, 2)
  const markerAt = (phase, id, t, a) => {
    const steps = side[phase]
    const r = state(steps, phase, steps.findIndex(j => j.id === id), t)
    return motion.marker(a, r, { pieces: [] })
  }
  for (const lug of lugs) {
    const held = markerAt('off', offStudId, 1, lug)
    const root = home(lug.position)
    assert.ok(held.distanceTo(root) < 4, lug.key + ': hook pulled out with the lower stud')
    const released = markerAt('off', offHookId, 0.36, lug)
    assert.ok(released.x < held.x - 6 && Math.abs(released.z - held.z) < 1,
      lug.key + ': must slide back along the lip before leaving the motorcycle')
    const aligned = markerAt('on', onHookId, 1, lug)
    assert.ok(root.x - aligned.x > 0 && root.x - aligned.x < 17 &&
      Math.abs(root.z - aligned.z) < 4, lug.key + ': expected alignment at the slot mouth')
    assert.ok(aligned.distanceTo(markerAt('on', onStudId, 0, lug)) < .01,
      lug.key + ': alignment-to-insertion jump')
    assert.ok(root.distanceTo(markerAt('on', onStudId, 1, lug)) < .01,
      lug.key + ': installation failed to return the hook to its seat')
  }

  const offRear0 = shiftAt('off', s, offHookId, 0)
  const offRear1 = shiftAt('off', s, offHookId, 1)
  assert.ok(offRear0.distanceTo(offClear1) < 0.5,
    `${s}: stud-clearance and rearward phases are discontinuous`)
  assert.ok(offRear1.x < offRear0.x - 8 * mm,
    `${s}: rearward travel did not follow stud clearance`)
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const p = shiftAt('off', s, offHookId, t)
    assert.ok(sign * p.z >= sign * offClear1.z - 0.5,
      `${s}: lateral clearance was lost before rearward travel finished at t=${t}`)
  }

  const onHook1 = shiftAt('on', s, onHookId, 1)
  const onForward0 = shiftAt('on', s, onStudId, 0)
  const onForward1 = shiftAt('on', s, onStudId, 1)
  assert.ok(onForward0.distanceTo(onHook1) < 0.5,
    `${s}: hook-in and stud-seating phases are discontinuous`)
  const totalForward = onForward1.x - onForward0.x
  assert.ok(totalForward > 8 * mm, `${s}: panel did not move forward before stud seating`)
  // Test order across the entire path, independent of the easing curve or edit timing.
  for(let f=0;f<=180;f++){
    const p=shiftAt('on',s,onStudId,f/180)
    if(Math.abs(p.x-onForward1.x)>.1){
      assert.ok(Math.abs(p.z-onForward0.z)<.1,
        `${s}: inward engagement began before forward travel completed at sample ${f}`)
    }
  }
  assert.ok(Math.abs(onForward1.x) < 0.5 && Math.abs(onForward1.z) < 0.5,
    `${s}: fully installed panel does not return to its seated position`)
}
{
  const model = makeModel()
  pose(model, state(side.on, 'on', side.on.length - 1, 1), 'work', 'side')
  for (const s of ['R', 'L']) {
    for (const id of [`upper${s}`, `lower${s}`]) {
      const panel = find(model, id)
      assert.ok(panel.mesh.position.distanceTo(panel.home) < 0.5,
        `${s}: ${id} remains displaced after the final install step`)
    }
  }
}

for (const phase of ['off', 'on']) {
  const steps = side[phase]
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    const targetList = targets(step, phase)
    const model = makeModel()
    const start = state(steps, phase, i, 0)
    const end = state(steps, phase, i, 1)
    const seenTargets = targetList.filter(a => a.kind !== 'point' && model.pieces.some(p => p.id === a.key))
    // The locate/inspect-only radiator step intentionally changes no hardware.
    if (step.motion !== 'rad' && step.motion !== 'final') assert.ok(targetList.length > 0, `${phase}/${step.id}: catalog targets missing`)

    // Repeated pose calls are deterministic and the same step always holds a fixed focus.
    const f0 = focus(step)
    const f1 = focus(step)
    assert.deepEqual(f0, f1, `${phase}/${step.id}: camera focus changed`)
    const sample = (t) => {
      const r = state(steps, phase, i, t)
      const active = pose(model, r, 'work', 'side')
      return { r, active, snapshot: new Map(model.pieces.map(p => [p.id, vecState(p)])), locks: new Map(model.pieces.map(p => [p.id, lockY(model, p.id)])) }
    }
    const a = sample(0)
    const mid = sample(0.5)
    const z = sample(1)
    assert.ok(Number.isFinite(mid.r.t), `${phase}/${step.id}: nonfinite time`)

    if (step.motion !== 'rad') {
      for (const anchor of seenTargets) {
        const n0 = start.bolt(anchor).n
        const n1 = end.bolt(anchor).n
        const expectedStart = phase === 'off' ? 0 : 1
        const expectedEnd = phase === 'off' ? 1 : 0
        assert.ok(Math.abs(n0 - expectedStart) < 1e-6, `${phase}/${step.id}/${anchor.key}: wrong start amount ${n0}`)
        assert.ok(Math.abs(n1 - expectedEnd) < 1e-6, `${phase}/${step.id}/${anchor.key}: wrong end amount ${n1}`)
        const obj = find(model, anchor.key)
        const p0 = new T.Vector3(...a.snapshot.get(anchor.key).p)
        const p1 = new T.Vector3(...z.snapshot.get(anchor.key).p)
        const moved = p1.clone().sub(p0).dot(axis(anchor.axis))
        if (anchor.kind !== 'coupler') {
          assert.ok(phase === 'off' ? moved > 0 : moved < 0, `${phase}/${step.id}/${anchor.key}: wrong fastener direction ${moved.toFixed(3)}mm`)
          const displacement = p1.clone().sub(p0)
          const offAxis = displacement.addScaledVector(axis(anchor.axis), -moved).length()
          assert.ok(offAxis < 0.01, `${phase}/${step.id}/${anchor.key}: moved off its axis by ${offAxis.toFixed(3)}mm`)
        } else {
          const lock = obj.mesh.getObjectByName('lock')
          assert.ok(lock, `${anchor.key}: connector lock missing`)
          const otherSide = anchor.side === 'R' ? 'L' : 'R'
          if (step.side === 'B' || step.side === 'C') continue
          if (anchor.side === step.side) {
            assert.ok(mid.snapshot.get(anchor.key), 'target connector missing')
            const serial = targetList.indexOf(anchor)
            const startT = phase === 'on' && step.motion === 'indicator' ? 0.23 : 0.16
            const stopT = phase === 'off' && ['seat', 'guard', 'high', 'low', 'indicator'].includes(step.motion) ? 0.68 : 0.91
            const lockT = startT + ((serial + 0.42) / targetList.length) * (stopT - startT)
            const lockSample = sample(lockT)
            assert.ok(Math.abs(lockSample.locks.get(anchor.key) - a.locks.get(anchor.key)) > 0.25, `${phase}/${step.id}/${anchor.key}: latch did not move during its interval`)
          }
          else assert.ok(equalState(a.snapshot.get(anchor.key), z.snapshot.get(anchor.key)), `${phase}/${step.id}: opposite connector moved`)
        }
      }
    }

    if (phase === 'off' && step.motion !== 'rad') {
      for (const anchor of seenTargets.filter(a => a.kind !== 'point')) {
        const obj = find(model, anchor.key)
        assert.ok(obj.mesh.visible, `${step.id}/${anchor.key}: part vanished before the current release animation completed`)
        if (i + 1 < steps.length) {
          pose(model, state(steps, phase, i + 1, 0), 'work', 'side')
          if (anchor.kind === 'coupler') {
            if (anchor.motion === 'indicator') {
              assert.equal(obj.mesh.visible, false, `${step.id}/${anchor.key}: removed indicator connector stayed on the bike`)
            } else {
              assert.equal(obj.mesh.visible, true, `${step.id}/${anchor.key}: disconnected regulator socket disappeared with the still-installed panel`)
              assert.ok(obj.mesh.getObjectByName('plug').position.z > 1, `${step.id}/${anchor.key}: separated regulator plug was lost instead of retained`)
            }
          } else if (anchor.kind === 'screw' || anchor.kind === 'rivet' || anchor.kind === 'terminal') {
            assert.equal(obj.mesh.visible, false, `${step.id}/${anchor.key}: released part remained installed at the next step`)
          }
          pose(model, end, 'work', 'side')
        }
      }
    }

    // A side-specific stage must not move fasteners on the opposite side.
    if (step.side === 'R' || step.side === 'L') {
      for (const anchor of anchors.filter(x => x.side !== step.side && x.side !== 'C' && x.kind !== 'point')) {
        const p = find(model, anchor.key)
        if (!p) continue
        assert.ok(equalState(a.snapshot.get(anchor.key), z.snapshot.get(anchor.key)), `${phase}/${step.id}: non-target ${anchor.side} anchor ${anchor.key} changed`)
      }
    }

    // Ordered panel releases may shift in their slots, but the large withdrawal
    // must wait until the electrical connector has actually been uncoupled.
    if (phase === 'off') {
      for (const s of ['R', 'L']) {
        const panel = find(model, `upper${s}`)
        const moved = new T.Vector3(...z.snapshot.get(`upper${s}`).p).distanceTo(new T.Vector3(...panel.home.toArray()))
        const disconnectIndex = oi[s === 'R' ? 'indicator-off-r' : 'indicator-off-l']
        if (i < disconnectIndex) assert.ok(moved < 120, `${step.id}: ${s} panel moved ${moved.toFixed(1)}mm before electrical disconnect`)
        if (i === disconnectIndex) assert.ok(moved > 400, `${step.id}: ${s} panel did not withdraw after connector release (${moved.toFixed(1)}mm)`)
      }
    }
  }
}

// The standalone chain guide must animate the modeled guard, use a left-side
// view, and identify the part during the inspection-only step. This exercises
// the guide catalog rather than assuming the primary side procedure.
{
  const chainGuide = sideMod.guides.find(guide => guide.key === 'chain')
  assert.ok(chainGuide, 'chain guide missing from catalog')
  const offIndex = chainGuide.off.findIndex(step => step.id === 'chain-off-fend-chain')
  const clearIndex = chainGuide.off.findIndex(step => step.id === 'chain-off-clear')
  assert.equal(clearIndex, offIndex+1)
  const onIndex = chainGuide.on.findIndex(step => step.id === 'chain-on-align')
  const checkIndex = chainGuide.off.findIndex(step => step.id === 'chain-off-fend-identify')
  assert.ok(offIndex >= 0, 'chain removal motion step missing')
  assert.ok(onIndex >= 0, 'chain installation motion step missing')
  assert.ok(checkIndex >= 0, 'chain identification step missing')
  assert.equal(chainGuide.off[offIndex].motion, 'fend-chain')
  assert.equal(chainGuide.on[onIndex].motion, 'fend-chain-hole')
  for (const step of [chainGuide.off[offIndex], chainGuide.on[onIndex], chainGuide.off[checkIndex]]) {
    assert.ok(focus(step).dir[2] < 0, `${step.id}: camera should view the motorcycle from its left`)
  }

  const guard = (model) => find(model, 'chain')
  const offModel = makeModel()
  const guardOff = guard(offModel)
  assert.ok(guardOff, 'chain guard model piece missing')
  const identification = pose(offModel, state(chainGuide.off, 'off', checkIndex, 0), 'work', 'chain')
  assert.equal(guardOff.mesh.visible, true, 'chain guard should be visible during identification')
  assert.ok(identification.has('chain'), 'chain-check should highlight the chain guard')

  const offStart = guardOff.home.clone()
  pose(offModel, state(chainGuide.off, 'off', offIndex, 0), 'work', 'chain')
  assert.equal(guardOff.mesh.visible, true, 'chain guard should start installed and visible')
  assert.ok(guardOff.mesh.position.distanceTo(offStart) < 0.5,
    'chain guard removal should start at its installed position')
  pose(offModel, state(chainGuide.off, 'off', offIndex, 1), 'work', 'chain')
  assert.ok(guardOff.mesh.position.distanceTo(offStart) < 0.5, 'support the guard until both screws are clear')
  pose(offModel, state(chainGuide.off, 'off', clearIndex, 1), 'work', 'chain')
  assert.ok(guardOff.mesh.position.distanceTo(offStart) > 20,
    'fend-chain removal step did not move the guard')
  assert.equal(guardOff.mesh.visible, true, 'keep the detached guard in view until the next chapter')

  const onModel = makeModel()
  const guardOn = guard(onModel)
  const onStart = guardOn.home.clone()
  pose(onModel, state(chainGuide.on, 'on', onIndex, 0), 'work', 'chain')
  assert.equal(guardOn.mesh.visible, true, 'show the detached guard at the start of installation')
  assert.ok(guardOn.mesh.position.distanceTo(guardOff.mesh.position) < 0.5, 'both phases should agree on the detached pose')
  pose(onModel, state(chainGuide.on, 'on', onIndex, 1), 'work', 'chain')
  assert.ok(guardOn.mesh.position.distanceTo(onStart) < 0.5,
    'fend-chain-hole installation endpoint should return the guard to its fitted position')
  assert.equal(guardOn.mesh.visible, true, 'installed chain guard should be visible at the installation endpoint')
}

// The bottom fairing joint is hand-started as a pair before either screw is
// driven home. Keep each screw on its catalogued axis throughout the stroke.
{
  const stepIndex = side.on.findIndex(step => step.id === 'fairing-join-two-on')
  assert.ok(stepIndex >= 0, 'lower fairing join installation step missing')
  const step = side.on[stepIndex]
  const model = makeModel()
  const joint = targets(step, 'on')
  assert.equal(joint.length, 2, 'lower fairing join should target both catalogued screws')
  assert.ok(joint.every(anchor => anchor.side === 'C' && anchor.motion === 'both'),
    'lower fairing join should use the two central both anchors')

  for (const anchor of joint) {
    const screw = find(model, anchor.key)
    const driver = model.tools.get(anchor.key)
    assert.ok(screw && driver, `${anchor.key}: screw or driver fixture missing`)
    const n = axis(anchor.axis)
    for (const t of [0, .2, .49, .5, .6, .75, .9, 1]) {
      pose(model, state(side.on, 'on', stepIndex, t), 'work', 'side')
      const delta = screw.mesh.position.clone().sub(screw.home)
      const along = delta.dot(n)
      const offAxis = delta.addScaledVector(n, -along).length()
      assert.ok(offAxis < .01, `${anchor.key}: screw left its specified anchor axis at t=${t}`)
    }
  }

  const before = state(side.on, 'on', stepIndex, .499)
  const atHalf = state(side.on, 'on', stepIndex, .5)
  for (const anchor of joint) {
    assert.ok(Math.abs(before.bolt(anchor).n-atHalf.bolt(anchor).n)<1e-6,
      anchor.key + ': hand-start to tool transition must preserve axial position')
  }
  pose(model, atHalf, 'work', 'side')
  for (const anchor of joint) {
    const amount = atHalf.bolt(anchor).n
    assert.ok(amount > 0 && amount < .15,
      `${anchor.key}: expected a lightly hand-started screw at t=.5, got ${amount}`)
    assert.equal(model.tools.get(anchor.key).visible, false,
      `${anchor.key}: driver should not appear before both screws are hand-started`)
  }
  for (const anchor of joint) {
    const driver = model.tools.get(anchor.key)
    let appeared = false
    for (const t of [.51, .56, .62, .7, .8, .9, .98]) {
      pose(model, state(side.on, 'on', stepIndex, t), 'work', 'side')
      appeared ||= driver.visible
    }
    assert.ok(appeared, `${anchor.key}: driver never appeared for final tightening`)
  }
}

// On installation, the locating hooks must already be forward in their
// slots while the lower locating stud stays out; inward seating is a later
// distinct motion. Check both sides against the same sampled state.
for (const s of ['R', 'L']) {
  const stepIndex = side.on.findIndex(step => step.id === `fairing-stud-on-${s.toLowerCase()}`)
  assert.ok(stepIndex >= 0, `${s}: locating stud installation step missing`)
  const steps = side.on
  const fitted = state(steps, 'on', stepIndex, 1).shift(s)
  for (const t of [.42, .65]) {
    const r = state(steps, 'on', stepIndex, t)
    const forward = r.shift(s)
    const hookStep = steps.findIndex(item => item.id === `fairing-hookin-${s.toLowerCase()}`)
    const hookEnd = state(steps, 'on', hookStep, 1).shift(s)
    assert.ok(Math.abs(forward.x-fitted.x)<.01 && forward.x>hookEnd.x+8*mm,
      `${s}: hook should be fully advanced before the stud-seating phase at t=${t}`)
    // A molded stud is part of the shell, so measure the actual lateral
    // offset, not the progress value for a threaded fastener.
    assert.ok(Math.abs(forward.z-hookEnd.z)<.01 && Math.abs(forward.z-fitted.z)>8*mm,
      `${s}: lower locating stud was pushed in before hook alignment at t=${t}`)
  }
  const r42 = state(steps, 'on', stepIndex, .42)
  const r65 = state(steps, 'on', stepIndex, .65)
  assert.ok(r42.shift(s).distanceTo(r65.shift(s)) < .01,
    `${s}: hook/stud movement should hold between t=.42 and t=.65`)
}


// The on-screen arrow is coupled to axial plug travel, not lock pressing.
// Check both indicator sides and the two regulator plugs using actual connector
// meshes, including the sequential A/B windows.
for (const phase of ['off','on']) {
  const steps = side[phase]
  for (const step of steps.filter(s => ['indicator','reg'].includes(s.motion))) {
    const stepIndex = steps.indexOf(step)
    const list = targets(step,phase).filter(a => a.kind === 'coupler')
    assert.ok(list.length, `${phase}/${step.id}: no coupler targets`)
    const model = makeModel()
    const timeline = state(steps,phase,stepIndex,0)
    const sample = (a,u) => {
      const {from,to} = timeline.segment(list.indexOf(a))
      const r = state(steps,phase,stepIndex,from+(to-from)*u)
      pose(model,r,'work','side')
      const obj = find(model,a.key)
      const plug = obj.mesh.getObjectByName('plug')
      const lock = obj.mesh.getObjectByName('lock')
      assert.ok(plug && lock, `${a.key}: connector internals missing`)
      return {r,z:plug.position.z,lockY:lock.position.y,restY:lock.userData.rest}
    }
    for (const a of list) {
      const before = sample(a,0)
      if (phase === 'off') {
        const pressed = sample(a,.1)
        assert.equal(couplerMoving(pressed.r,a),false,
          `${step.id}/${a.key}: movement arrow shown during latch press only`)
        assert.ok(Math.abs(pressed.z-before.z)<.01,
          `${step.id}/${a.key}: plug moved during latch press only`)
        assert.ok(Math.abs(pressed.lockY-pressed.restY)>.1,
          `${step.id}/${a.key}: release-only sample did not press the lock`)
        for (const u of [.4,.7]) {
          const moving = sample(a,u)
          assert.equal(couplerMoving(moving.r,a),true,
            `${step.id}/${a.key}: arrow absent during plug withdrawal at u=${u}`)
          assert.ok(moving.z>before.z+.1 && moving.z<29,
            `${step.id}/${a.key}: arrow does not coincide with partial plug withdrawal at u=${u}`)
        }
        const released = sample(a,.9)
        assert.equal(couplerMoving(released.r,a),false,
          `${step.id}/${a.key}: arrow remains after plug withdrawal ended`)
        assert.ok(released.z>28.9,`${step.id}/${a.key}: plug did not reach separated position`)
      } else {
        const seated = sample(a,.01)
        assert.equal(couplerMoving(seated.r,a),false,
          `${step.id}/${a.key}: connection arrow shown before plug starts moving`)
        assert.ok(Math.abs(seated.z-before.z)<.01,
          `${step.id}/${a.key}: plug moved before connection stroke`)
        const moving = sample(a,.35)
        assert.equal(couplerMoving(moving.r,a),true,
          `${step.id}/${a.key}: connection arrow absent while plug moves`)
        assert.ok(moving.z>0 && moving.z<29,
          `${step.id}/${a.key}: arrow does not coincide with plug insertion`)
        const joined = sample(a,.8)
        assert.equal(couplerMoving(joined.r,a),false,
          `${step.id}/${a.key}: arrow remains after plug seated`)
        assert.ok(joined.z<.1,`${step.id}/${a.key}: plug did not reach seated position`)
      }
    }
  }
}

// Cockpit trim is represented and posed per side. Verify the active locator
// matches the panel moving at each half of off4/on16, with absolute poses that
// remain stable when the timeline is sought back and forth.
for (const phase of ['off', 'on']) {
  const steps = side[phase]
  const id = phase === 'off' ? 'cockpit-trim-lift' : 'cockpit-infill-on'
  const stepIndex = steps.findIndex(step => step.id === id)
  assert.ok(stepIndex >= 0, `${phase}/${id}: cockpit trim step missing`)
  const step = steps[stepIndex]
  const list = targets(step, phase).filter(a => a.motion === 'lift')
  assert.deepEqual(list.map(a => a.side), ['R', 'L'], `${phase}/${id}: expected right then left locators`)
  const model = makeModel()
  const sample = (t) => {
    const r = state(steps, phase, stepIndex, t)
    pose(model, r, 'work', 'side')
    const active = r.list.find(a => {
      const u = r.bolt(a).u
      return u > 0 && u < 1
    })
    return {
      r,
      active,
      trim: Object.fromEntries(['R', 'L'].map(s => [s, vecState(find(model, `trim${s}`))])),
      marker: active && marker(active, r, model).toArray(),
    }
  }
  const early = sample(.30)
  const late = sample(.60)
  assert.equal(early.active?.side, 'R', `${phase}/${id}: first active locator must be right`)
  assert.equal(late.active?.side, 'L', `${phase}/${id}: second active locator must be left`)
  assert.ok(early.marker?.every(Number.isFinite), `${phase}/${id}: active marker is not finite`)
  const moved = (a, b, s) =>
    Math.hypot(...a.trim[s].p.map((v, i) => v - b.trim[s].p[i])) > 0.1 ||
    Math.abs(a.trim[s].q.reduce((sum, v, i) => sum + v * b.trim[s].q[i], 0)) < .999999
  const atStart = sample(0)
  const atEnd = sample(1)
  assert.ok(moved(atStart, early, 'R'), `${phase}/${id}: right panel did not move in first interval`)
  assert.ok(!moved(atStart, early, 'L'), `${phase}/${id}: left panel moved with right in first interval`)
  assert.ok(moved(late, atEnd, 'L'), `${phase}/${id}: left panel did not move in second interval`)
  assert.ok(!moved(late, atEnd, 'R'), `${phase}/${id}: right panel moved with left in second interval`)

  // Repeated forward/back seeks must reproduce the same absolute pose and
  // returning to either end must restore the phase's expected end state.
  const repeated = sample(.30)
  assert.deepEqual(repeated.trim, early.trim, `${phase}/${id}: pose drift after seek back to start`)
  const final = sample(1)
  assert.deepEqual(final.trim, atEnd.trim, `${phase}/${id}: pose drift after repeated end seek`)
}

console.log('PASS kinematics: 19 off / 20 on steps, supported travel, electrical locks, hook seating, two-pass joints and coupler arrows')

// Mirror fastening is staged per side: remove/refit both caps, then both nuts,
// and only then move the mirror. Check the real nut, cap, socket, mounting
// plane, and mirror mesh through the same state/pose path used by the guide.
const screen = guides.find(g => g.key === 'screen')
assert.ok(screen, 'screen/mirror guide missing')
function zBounds(object) {
  object.updateMatrixWorld(true)
  const bounds = new T.Box3()
  object.traverse(child => {
    if (!child.isMesh || !child.geometry) return
    child.geometry.computeBoundingBox()
    const b = child.geometry.boundingBox
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z])
      bounds.expandByPoint(new T.Vector3(x, y, z).applyMatrix4(child.matrixWorld))
  })
  return [bounds.min.z, bounds.max.z]
}
const planeDot = (a, b, n) => a.clone().sub(b).dot(n)
for (const s of ['R', 'L']) {
  const sign = s === 'R' ? 1 : -1
  const mount = mirrorMount(sign)
  const n = axis(mount.axis)
  const pair = anchors.filter(a => a.motion === 'mirror' && a.side === s)
  assert.equal(pair.length, 2, `${s}: expected front/rear mirror nuts`)
  assert.deepEqual(pair.map(a => a.label), ['前側ナット', '後側ナット'])
  for (const a of pair) {
    assert.equal(a.kind, 'nut', `${a.key}: mirror fastener must be a nut`)
    assert.deepEqual(a.axis, mount.axis, `${a.key}: mount axis drifted`)
    assert.ok(Math.abs(planeDot(home(a.position), home(mount.center), n)) < 1e-5,
      `${a.key}: bearing center is not on the shared mounting plane`)
  }
  assert.ok(Math.abs(planeDot(home(pair[0].position), home(pair[1].position), n)) < 1e-5,
    `${s}: two nut seats are not coplanar`)
  const root = home([1070, 135, sign * 84])
  assert.ok(root.clone().sub(home(mount.center)).distanceTo(n.clone().multiplyScalar(-4 * mm)) < 1e-5,
    `${s}: mirror stalk root no longer meets the estimated mount plane offset`)

  const fastener = hardware.mirrorNut()
  const seat = fastener.getObjectByName('seat-ring-estimate')
  const hex = fastener.getObjectByName('hollow-hex-nut-estimate')
  const cap = hardware.mirrorCap().getObjectByName('hollow-rounded-cap-estimate')
  const socket = hardware.mirrorSocket()
  const mouth = socket.getObjectByName('socket-shell-hollow')
  assert.ok(seat && hex && cap && mouth, `${s}: mirror hardware geometry missing`)
  assert.ok(Math.abs(zBounds(seat)[1]) < .02 && Math.abs(zBounds(hex)[0]) < .02,
    `${s}: nut bearing face no longer contacts the seat ring at z=0`)
  const capRange = zBounds(cap)
  assert.ok(capRange[0] > -.02 && capRange[1] > zBounds(hex)[1],
    `${s}: cap skirt does not cover the installed nut`)
  const mouthRange = zBounds(mouth)
  assert.ok(Math.abs(mouthRange[0]) < .02 && mouthRange[1] > zBounds(hex)[1],
    `${s}: socket mouth cannot reach over the nut from its bearing plane`)

  function inspect(phase, offset) {
    const steps = screen[phase]
    const stepIndex = steps.findIndex(step => step.id === `screen-${phase}-mirror`)
    assert.ok(stepIndex >= 0, `${phase}: mirror stage missing`)
    const t = Math.min(1, (s === 'L' ? .52 : .02) + offset)
    const r = state(steps, phase, stepIndex, t)
    const model = makeModel()
    pose(model, r, 'work', 'side')
    const mirror = find(model, `mirror${s}`).mesh
    const items = pair.map(a => {
      const nut = find(model, a.key).mesh
      const cover = nut.getObjectByName('mirror-nut-cap-estimate')
      const tool = model.tools.get(a.key)
      const track = r.bolt(a)
      const travel = nut.position.clone().sub(home(a.position)).dot(axis(a.axis))
      const toolAxis = new T.Vector3(0, 0, 1).applyQuaternion(tool.quaternion).normalize()
      return {
        n: track.n,
        travel,
        capVisible: cover.visible,
        capZ: cover.position.z,
        toolVisible: tool.visible,
        toolAxialGap: tool.position.clone().sub(nut.position).dot(axis(a.axis)),
        toolAxisDot: Math.abs(toolAxis.dot(axis(a.axis))),
      }
    })
    return { mirror: mirror.position.toArray(), items }
  }
  const offZero = inspect('off', 0)
  const offCaps = inspect('off', .198)
  const offNut = inspect('off', .235)
  const offClear = inspect('off', .39)
  const offMirror = inspect('off', .45)
  assert.ok(offZero.items.every(x => x.travel < .01 && x.capVisible && x.capZ < .01), `${s}: removal starts unseated`)
  assert.ok(offCaps.items.every(x => !x.capVisible && x.travel < .01), `${s}: both caps must clear before nut removal`)
  assert.ok(offNut.items[0].travel > .1 && offNut.items[0].travel < 37 && offNut.items[1].travel < .01,
    `${s}: front nut should move before rear nut`)
  assert.ok(offNut.items[0].toolVisible && offNut.items[0].toolAxialGap < .1 && offNut.items[0].toolAxisDot > .999,
    `${s}: removal socket does not engage the nut along its center axis ${JSON.stringify(offNut.items[0])}`)
  assert.ok(offClear.items.every(x => x.travel > 36 && !x.capVisible), `${s}: both nuts must clear before mirror lift`)
  assert.ok(offMirror.mirror.some((v, i) => Math.abs(v - offClear.mirror[i]) > .1), `${s}: mirror did not move after nut removal`)

  const onBefore = inspect('on', .10)
  const onFrontNut = inspect('on', .195)
  const onAllNuts = inspect('on', .301)
  const onFrontCap = inspect('on', .34)
  const onRearCap = inspect('on', .43)
  const onComplete = inspect('on', .46)
  assert.ok(onBefore.items.every(x => x.travel > 36 && !x.capVisible), `${s}: installation must start with uncapped, loose nuts`)
  assert.ok(onFrontNut.items[0].travel < .1 && onFrontNut.items[1].travel > 36,
    `${s}: front nut should seat before rear nut ${JSON.stringify(onFrontNut.items)}`)
  assert.ok(onFrontNut.items[0].toolVisible && onFrontNut.items[0].toolAxialGap < .1 && onFrontNut.items[0].toolAxisDot > .999,
    `${s}: installation socket does not engage the seated nut on-axis`)
  assert.ok(onAllNuts.items.every(x => x.travel < .1 && !x.capVisible), `${s}: caps started before both nuts were seated`)
  assert.ok(onFrontCap.items[0].capVisible && onFrontCap.items[0].capZ > 1 && !onFrontCap.items[1].capVisible,
    `${s}: front cap must move after nut seating and before rear cap`)
  assert.ok(onRearCap.items[0].capZ < 1 && onRearCap.items[1].capVisible && onRearCap.items[1].capZ > 1,
    `${s}: rear cap must finish after the front cap`)
  assert.ok(onComplete.items.every(x => x.travel < .01 && x.capVisible && x.capZ < .01), `${s}: installation did not restore both caps`)
  assert.ok(onComplete.mirror.every(v => Math.abs(v) < .01), `${s}: mirror did not return to its mount`)

  // Seeking backwards and forwards must reproduce the same absolute geometry.
  for (const phase of ['off', 'on']) {
    const offsets = phase === 'off' ? [0, .08, .198, .24, .39, .45, .49] : [0, .10, .165, .25, .301, .34, .43, .46, .48]
    const expected = new Map(offsets.map(t => [t, inspect(phase, t)]))
    for (const t of [...offsets].reverse()) assert.deepEqual(inspect(phase, t), expected.get(t),
      `${phase}/${s}: reverse seek changed cap/nut/tool/mirror pose at ${t}`)
  }
}

console.log('PASS mirror kinematics: R/L mount plane, seat/nut/cap/socket fit, ordered release/refit, axial tool contact and reverse-seek stability')
