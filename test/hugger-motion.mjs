import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as T from 'three'
import huggerPattern from '../vehicles/daytona-675r-2014/hugger.json' with { type: 'json' }
import vehicle from '../vehicles/daytona-675r-2014/vehicle.json' with { type: 'json' }

// CPU-only regression for the rear hugger sequence. This checks the schematic
// animation and its ordering, not real-bike fit, access, or service accuracy.
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const out = path.resolve('.local/vehicle/hugger-motion')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild',
  'src/motion.ts', 'src/catalog/side.ts', 'src/catalog/vehicle.ts',
  'src/hardware.ts', 'src/infill.ts', 'src/canopy.ts', 'src/exterior.ts', 'src/hugger.ts',
  '--bundle', '--format=esm', '--platform=node', '--outbase=src', `--outdir=${out}`,
], { stdio: 'inherit' })

const [motion, sideModule, catalog, hardware, huggerModule] = await Promise.all([
  import(pathToFileURL(path.join(out, 'motion.js'))),
  import(pathToFileURL(path.join(out, 'catalog/side.js'))),
  import(pathToFileURL(path.join(out, 'catalog/vehicle.js'))),
  import(pathToFileURL(path.join(out, 'hardware.js'))),
  import(pathToFileURL(path.join(out, 'hugger.js'))),
])
const { state, pose } = motion
const { guides } = sideModule
const { anchors, targets } = catalog
const { rearHugger, huggerSeats } = huggerModule
const guide = guides.find(row => row.key === 'rear')
assert.ok(guide, 'rear hugger course exists')
assert.equal(guide.off.length, 3)
assert.equal(guide.off[0].motion, 'fend-identify')
assert.equal(guide.off[1].motion, 'fend-rear')
assert.equal(guide.on.length, 4)
assert.equal(guide.on[0].motion, 'fend-rear-hole')

const mm = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const [rearX, rearH] = vehicle.registration.rear
const at = ([x, h, d]) => new T.Vector3(x - rearX, rearH - h, d).multiplyScalar(mm)
const unit = axis => new T.Vector3(...axis).normalize()

// Exercise the production mesh in the same CPU test. The checks cover closed
// inner/outer skins, open centers and continuous annular seats; these are
// generated-mesh properties, not measured OEM dimensions or fitment.
{
  const geometry = rearHugger((x, h, d) => at([x, h, d]))
  const positions = geometry.getAttribute('position')
  const normals = geometry.getAttribute('normal')
  const uv = geometry.getAttribute('uv')
  const index = geometry.index
  assert.ok(positions && normals && uv && index, 'hugger has position, normal, UV and indexed triangle data')
  assert.equal(index.count % 3, 0, 'hugger index count forms triangles')
  assert.equal(normals.count, positions.count, 'normal count matches vertices')
  assert.equal(uv.count, positions.count, 'UV count matches vertices')

  for (let i = 0; i < positions.count; i++) {
    const values = [positions.getX(i), positions.getY(i), positions.getZ(i),
      normals.getX(i), normals.getY(i), normals.getZ(i), uv.getX(i), uv.getY(i)]
    assert.ok(values.every(Number.isFinite), `hugger vertex ${i} has finite attributes`)
    assert.ok(Math.abs(Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) - 1) < 1e-5,
      `hugger vertex ${i} has a unit normal`)
  }

  const edges = new Map()
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  let signedVolume6 = 0
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2)
    a.fromBufferAttribute(positions, ia)
    b.fromBufferAttribute(positions, ib)
    c.fromBufferAttribute(positions, ic)
    const area2 = b.clone().sub(a).cross(c.clone().sub(a)).length()
    assert.ok(Number.isFinite(area2) && area2 > 1e-10, `triangle ${i / 3} has nonzero finite area`)
    signedVolume6 += a.dot(b.clone().cross(c))
    for (const [from, to] of [[ia, ib], [ib, ic], [ic, ia]]) {
      const lo = Math.min(from, to), hi = Math.max(from, to), key = `${lo}:${hi}`
      const edge = edges.get(key) ?? { count: 0, winding: 0 }
      edge.count++
      edge.winding += from < to ? 1 : -1
      edges.set(key, edge)
    }
  }
  assert.ok(Math.abs(signedVolume6) > 1e-8, 'hugger inner and outer shells enclose nonzero volume')
  // A single closed two-sided shell with three through-bores has genus 3.
  assert.equal(positions.count - edges.size + index.count / 3, 2 - 2 * 3, 'exactly three through holes')
  for (const [edge, use] of edges) {
    assert.equal(use.count, 2, `inner/outer skin and edge walls close shared edge ${edge}`)
    assert.equal(use.winding, 0, `shared edge ${edge} has opposing face winding`)
  }

  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }))
  mesh.updateMatrixWorld(true)
  const ray = new T.Raycaster()
  const rayHits = (x, h, z, originY, directionY) => {
    const point = at([x, h, z])
    ray.set(new T.Vector3(point.x, originY, point.z), new T.Vector3(0, directionY, 0))
    return ray.intersectObject(mesh, false)
  }
  for (const { center: [x, h, z] } of huggerPattern.mounts) {
    assert.equal(rayHits(x, h, z, -1000, 1).length, 0,
      `mount opening at ${x},${h},${z} is clear through the part`)
    let outerRing = 0
    let innerRing = 0
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8
      const px = x + 3.5 * Math.cos(angle), pz = z + 3.5 * Math.sin(angle)
      if (rayHits(px, h, pz, -1000, 1).length > 0) outerRing++
      if (rayHits(px, h, pz, 1000, -1).length > 0) innerRing++
    }
    assert.equal(outerRing, 16, `outer annular seat is continuous at ${x},${h},${z}`)
    assert.equal(innerRing, 16, `inner annular seat is continuous at ${x},${h},${z}`)

    // Away from the bore, a cross-part ray should meet both skin surfaces.
    const skinHits = rayHits(x - 18, h, z, 1000, -1)
    assert.ok(skinHits.length >= 2, `inner and outer skin exist beside mount ${x},${h},${z}`)
    const surfaces = []
    for (const hit of skinHits.map(hit => hit.distance).sort((p, q) => p - q)) {
      if (!surfaces.length || hit - surfaces[surfaces.length - 1] > 1e-4) surfaces.push(hit)
    }
    assert.ok(surfaces.length >= 2,
      `inner and outer skin are distinct beside mount ${x},${h},${z}`)
    assert.ok(Math.abs(surfaces[1] - surfaces[0] - huggerPattern.thicknessMm) < .01,
      `inner skin keeps the modeled separation beside mount ${x},${h},${z}`)
  }
  geometry.dispose()
  mesh.material.dispose()
}

// The private receiver proposal models a seat on the swingarm under each
// illustrated hole. Verify contact from the actual generated shell/back-face
// and an open screw axis; this is internal consistency only, not OEM fitment.
const screwCorridorHits = []
{
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide })
  const shell = new T.Mesh(rearHugger((x, h, d) => at([x, h, d])), material)
  const receivers = huggerSeats((x, h, d) => at([x, h, d]))
  const seats = receivers.children.filter(child => child.name === 'swingarm-seat-estimate')
  assert.equal(receivers.children.filter(child => child.name === 'swingarm-bridge-estimate').length, 1)
  assert.equal(seats.length, 3, 'one modeled swingarm receiver exists for each of the three lug positions')
  const assembly = new T.Group()
  assembly.add(shell, receivers)
  assembly.updateMatrixWorld(true)
  const ray = new T.Raycaster()
  const hitAt = (object, x, h, z, originY = 1000, directionY = -1) => {
    const point = at([x, h, z])
    ray.set(new T.Vector3(point.x, originY, point.z), new T.Vector3(0, directionY, 0))
    return ray.intersectObject(object, true)
  }
  const radiiMm = [5, 6, 7]
  let checkedSeats = 0
  for (let i = 0; i < huggerPattern.mounts.length; i++) {
    const { center: [x, h, z] } = huggerPattern.mounts[i]
    let ringSamples = 0
    for (const radiusMm of radiiMm) for (let angleIndex = 0; angleIndex < 24; angleIndex++) {
      const angle = angleIndex * 2 * Math.PI / 24
      const profileRadius = radiusMm / mm
      const px = x + profileRadius * Math.cos(angle), pz = z + profileRadius * Math.sin(angle)
      const shellHits = hitAt(shell, px, h, pz)
      const receiverHits = hitAt(seats[i], px, h, pz)
      assert.ok(shellHits.length, `mount ${i + 1} shell underside reaches its ${radiusMm}mm seat ring sample ${angleIndex}`)
      assert.ok(receiverHits.length, `mount ${i + 1} receiver top reaches its ${radiusMm}mm seat ring sample ${angleIndex}`)
      const shellBackY = Math.min(...shellHits.map(hit => hit.point.y))
      const receiverTopY = Math.max(...receiverHits.map(hit => hit.point.y))
      assert.ok(Math.abs(shellBackY - receiverTopY) <= .03,
        `mount ${i + 1} receiver top seats against hugger back at radius ${radiusMm}mm sample ${angleIndex}: ${shellBackY.toFixed(3)} vs ${receiverTopY.toFixed(3)}mm`)
      ringSamples++
    }
    assert.equal(ringSamples, 72, `mount ${i + 1} checks three complete 5–7mm seat rings`)

    // Check the axis, core and estimated helical crest envelope within
    // the modeled 2.65mm receiver bore. Do not infer a real screw tolerance.
    for (const radiusMm of [0, 2, 2.55]) for (let angleIndex = 0; angleIndex < (radiusMm ? 24 : 1); angleIndex++) {
      const angle = angleIndex * 2 * Math.PI / 24
      const profileRadius = radiusMm / mm
      const px = x + profileRadius * Math.cos(angle), pz = z + profileRadius * Math.sin(angle)
      for (const direction of [-1, 1]) {
        const hits = hitAt(assembly, px, h, pz, direction > 0 ? -1000 : 1000, direction)
        if (hits.length) screwCorridorHits.push({
          mount: i + 1, radiusMm, angleDeg: +(angle * 180 / Math.PI).toFixed(1), direction,
          hits: hits.map(hit => ({ object: hit.object.name, y: +hit.point.y.toFixed(3), distance: +hit.distance.toFixed(3) })),
        })
      }
    }
    checkedSeats++
  }
  assert.equal(checkedSeats, 3, 'right recess and both left lugs have receiver contact and clear screw axes')
  shell.geometry.dispose()
  material.dispose()
  for (const child of receivers.children) child.geometry?.dispose?.()
}

const removalTargets = targets(guide.off[1], 'off')
const installTargets = targets(guide.on[1], 'on')
assert.deepEqual(targets(guide.on[2], 'on'), installTargets)
for(const step of [guide.off[2],guide.on[0],guide.on[3]])assert.equal(targets(step,'on').length,0)
assert.deepEqual(guide.on.map(step=>step.torque), [undefined,undefined,'4 N·m',undefined])
assert.equal(removalTargets.length, 3, 'removal targets are the three illustrated hugger fixings')
assert.deepEqual(installTargets.map(a => a.key), removalTargets.map(a => a.key),
  'both phases use the same three anchor identities and order')
const sideCounts = Object.groupBy(removalTargets, a => a.side)
assert.equal(sideCounts.R?.length, 1, 'one fixing is assigned to the vehicle right')
assert.equal(sideCounts.L?.length, 2, 'two fixings are assigned to the vehicle left')
for (const a of removalTargets) {
  assert.ok((a.side === 'R' && a.position[2] > 0) || (a.side === 'L' && a.position[2] < 0),
    `${a.key}: catalog side and signed lateral position disagree`)
}

function makeModel() {
  const pieces = []
  const tools = new Map()
  const add = (id, group, mesh, home = new T.Vector3()) => {
    mesh.position.copy(home)
    pieces.push({ id, group, mesh, home: home.clone() })
    return mesh
  }
  add('rear', 'rear', new T.Mesh(new T.BoxGeometry(80, 5, 120), new T.MeshBasicMaterial()))
  for (const a of removalTargets) {
    const screw = hardware.huggerScrew()
    screw.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), unit(a.axis))
    add(a.key, 'fastener', screw, at(a.position))
    const tool = hardware.huggerDriver()
    tools.set(a.key, tool)
  }
  return { pieces, tools }
}

const find = (model, id) => model.pieces.find(piece => piece.id === id)
const transform = object => ({
  position: object.position.toArray(),
  quaternion: object.quaternion.toArray(),
  visible: object.visible,
})
const snapshot = model => ({
  pieces: model.pieces.map(({ id, mesh }) => [id, transform(mesh)]),
  // Hidden tools may retain an old pose; only their visibility affects this step.
  tools: [...model.tools].map(([id, tool]) => [id, tool.visible, ...(tool.visible ? [transform(tool)] : [])]),
})
const renderAt = (model, phase, stepIndex, t) => {
  const steps = guide[phase]
  const r = state(steps, phase, stepIndex, t)
  pose(model, r, 'work', 'rear')
  return r
}
const boltProjection = (model, a) => {
  const piece = find(model, a.key)
  return piece.mesh.position.clone().sub(piece.home).dot(unit(a.axis))
}

// Compare the actual driver geometry to the button head, independent of
// the camera. The cap index must rotate with the screw during axial travel.
function checkContact(model, phase, step, segment, anchor) {
  const driver = model.tools.get(anchor.key)
  const screw = find(model, anchor.key).mesh
  const witness = driver.getObjectByName('cap-index')
  const bit = driver.getObjectByName('hex-bit')
  const socket = screw.getObjectByName('drive-recess-estimate')
  let previous, angle = 0
  const initial = phase === 'off' ? .20 : .25
  const final = phase === 'off' ? .66 : .81
  for (let i = 0; i <= 48; i++) {
    const u = initial + (final - initial) * i / 48
    renderAt(model, phase, step, segment.from + u * (segment.to - segment.from))
    assert.ok(driver.visible, 'driver visible while turning')
    const tip = bit.localToWorld(new T.Vector3(0, -1.6, 0))
    assert.ok(tip.distanceTo(socket.getWorldPosition(new T.Vector3())) < .08, 'bit meets socket on axis')
    assert.ok(driver.quaternion.angleTo(screw.quaternion) < 1e-5)
    const radial = witness.getWorldPosition(new T.Vector3()).sub(driver.position).projectOnPlane(unit(anchor.axis))
    if (previous) angle += Math.atan2(previous.clone().cross(radial).dot(unit(anchor.axis)), previous.dot(radial))
    previous = radial
  }
  assert.ok(phase === 'off' ? angle > Math.PI * 3 : angle < -Math.PI, 'visible rotation follows the intended direction')
}

// The three fixings complete their removal intervals before the hugger starts
// moving away. Sample around the interval boundary computed by state().
{
  const model = makeModel()
  const steps = guide.off
  const index = steps.findIndex(step => step.motion === 'fend-rear')
  const sample = state(steps, 'off', index, .5)
  const lastRemoval = Math.max(...removalTargets.map((_, i) => sample.chapterSegment(i).to))
  const start = state(steps, 'off', index, 0)
  pose(model, start, 'work', 'rear')
  const rear = find(model, 'rear')
  const home = rear.home.clone()
  assert.ok(rear.mesh.position.distanceTo(home) < 1e-8, 'hugger starts fitted')

  for (const a of removalTargets) {
    const segment = sample.chapterSegment(removalTargets.indexOf(a))
    checkContact(model, 'off', index, segment, a)
    renderAt(model, 'off', index, segment.from)
    assert.ok(boltProjection(model, a) < 1e-6, `${a.key}: fixing starts seated`)
    renderAt(model, 'off', index, segment.to)
    assert.ok(!find(model, a.key).mesh.visible, `${a.key}: removed fixing is hidden at its end`)
  }
  renderAt(model, 'off', index, lastRemoval)
  assert.ok(rear.mesh.position.distanceTo(home) < 1e-8,
    'hugger remains supported until all three removal intervals finish')
  renderAt(model, 'off', index, 1)
  assert.ok(rear.mesh.position.distanceTo(home) < 1e-8, 'support until a separate lift step starts')
  const afterRelease = .25
  renderAt(model, 'off', index + 1, afterRelease)
  assert.ok(rear.mesh.position.distanceTo(home) > 0.1,
    'hugger begins moving only after the three fixings are removed')
  renderAt(model, 'off', index + 1, 1)
  assert.ok(rear.mesh.position.distanceTo(home) > 1,
    'hugger reaches its separated illustration at the removal endpoint')
  for (const a of removalTargets) assert.ok(!find(model, a.key).mesh.visible,
    `${a.key}: remains removed at the removal endpoint`)
}

// Installation first returns the part to its seats. Derive the three hand
// start and three tightening windows from the motion state rather than baking
// in each anchor's timing constants.
{
  const model = makeModel()
  const steps = guide.on
  const index = 1, drive = 2
  const handPlan = state(steps, 'on', index, .5)
  const handSegments = installTargets.map((_, i) => handPlan.chapterSegment(i))
  const handStart = Math.min(...handSegments.map(segment => segment.from))
  const handEnd = Math.max(...handSegments.map(segment => segment.to))
  const tightenPlan = state(steps, 'on', drive, .8)
  const tightenSegments = installTargets.map((_, i) => tightenPlan.chapterSegment(i))
  assert.ok(tightenSegments.every(s => s.from >= 0 && s.to <= 1 && s.to > s.from))
  const tightenEnd = Math.max(...tightenSegments.map(segment => segment.to))
  const rear = find(model, 'rear')
  const home = rear.home.clone()

  renderAt(model, 'on', 0, 0)
  assert.ok(rear.mesh.position.distanceTo(home) > 1,
    'installation starts with the hugger separated')
  const initialProjections = installTargets.map(a => boltProjection(model, a))
  renderAt(model, 'on', index, handStart)
  assert.ok(rear.mesh.position.distanceTo(home) < 1e-8,
    'hugger returns to its aligned position before the first hand-start interval')

  for (let i = 0; i < handSegments.length; i++) {
    const segment = handSegments[i]
    const t = (segment.from + segment.to) / 2
    renderAt(model, 'on', index, t)
    const current = boltProjection(model, installTargets[i])
    assert.ok(current < initialProjections[i] * .9,
      `${installTargets[i].key}: hand-start moves toward its hole`)
    if (i > 0) {
      assert.ok(boltProjection(model, installTargets[i - 1]) < current,
        `${installTargets[i - 1].key} is hand-started before ${installTargets[i].key}`)
    }
    assert.ok(![...model.tools.values()].some(tool => tool.visible),
      'driver stays away during the hand-start pass')
  }
  renderAt(model, 'on', index, handEnd)
  for (const [i, a] of installTargets.entries()) {
    assert.ok(Math.abs(boltProjection(model, a)) < initialProjections[i] * .15,
      `${a.key}: all three fixings are hand-started before the tool phase`)
  }
  assert.ok(rear.mesh.position.distanceTo(home) < 1e-8,
    'hugger remains aligned while all fixings are hand-started')
  assert.ok(![...model.tools.values()].some(tool => tool.visible),
    'no driver appears before all three fixings are hand-started')

  for (let i = 0; i < tightenSegments.length; i++) {
    const segment = tightenSegments[i]
    checkContact(model, 'on', drive, segment, installTargets[i])
    renderAt(model, 'on', drive, (segment.from + segment.to) / 2)
    assert.ok(model.tools.get(installTargets[i].key).visible,
      `${installTargets[i].key}: driver appears for its final tightening interval`)
    for (let j = 0; j < model.tools.size; j++) {
      if (j !== i) assert.ok(!model.tools.get(installTargets[j].key).visible,
        `only fixing ${installTargets[i].key} is driven in its interval`)
    }
  }
  renderAt(model, 'on', drive, tightenEnd)
  assert.ok(rear.mesh.position.distanceTo(home) < 1e-8, 'hugger remains seated after tightening')
  for (const a of installTargets) {
    assert.ok(boltProjection(model, a) < 1e-6, `${a.key}: final position returns to its hole`)
    assert.ok(find(model, a.key).mesh.visible, `${a.key}: fixing is present after installation`)
    assert.ok(!model.tools.get(a.key).visible, `${a.key}: driver leaves after tightening`)
  }
}

// The pose API is absolute: replaying times in reverse or out of order must
// reproduce the same visible part and fastener positions on both phases.
for (const phase of ['off','on']) for(const [stepIndex,step] of guide[phase].entries()) {
  const model = makeModel()
  const plan = state(guide[phase], phase, stepIndex, .5)
  const intervals = plan.list.map((_, i) => plan.chapterSegment(i))
  for (const slot of intervals) assert.ok(slot.from>=0 && slot.from<slot.to && slot.to<=1+1e-8)
  if(step.clip && stepIndex>0){
    renderAt(model,phase,stepIndex-1,1)
    const before=snapshot(model)
    renderAt(model,phase,stepIndex,0)
    assert.deepEqual(snapshot(model),before,step.id+' must not jump on entry')
  }
  const sampleTimes = [...new Set([
    0, 1,
    ...intervals.flatMap(({ from, to }) => [from, (from + to) / 2, to]),
  ])].sort((a, b) => a - b)
  const expected = new Map()
  for (const t of sampleTimes) {
    renderAt(model, phase, stepIndex, t)
    expected.set(t, snapshot(model))
  }
  for (const t of [...sampleTimes].reverse()) {
    renderAt(model, phase, stepIndex, t)
    assert.deepEqual(snapshot(model), expected.get(t), `${phase}: reverse seek at ${t} changes pose`)
  }
}

const corridorSummary = Object.entries(Object.groupBy(screwCorridorHits, hit => hit.mount)).map(([mount, hits]) => ({
  mount: Number(mount), count: hits.length, objects: [...new Set(hits.flatMap(hit => hit.hits.map(row => row.object)))],
  first: hits.slice(0, 2),
}))
assert.equal(screwCorridorHits.length, 0,
  `receiver/web geometry must leave each screw corridor open: ${JSON.stringify(corridorSummary)}`)
console.log('PASS rear hugger: geometry integrity and three open rings; 3 fixing order, aligned hand-start/final drive, R/L anchors, reverse seek')
