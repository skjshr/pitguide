import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as T from 'three'
import vehicle from '../vehicles/daytona-675r-2014/vehicle.json' with { type: 'json' }

// CPU regression check for estimated rear-panel fit. It checks the generated
// meshes against catalog anchor coordinates; these are model consistency
// tolerances, not factory dimensions or measured service tolerances.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, '.local/vehicle/tail-panels')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/esbuild/bin/esbuild'),
  'src/tail.ts', 'src/exterior.ts', '--bundle', '--format=esm', '--platform=node',
  '--outbase=src', `--outdir=${out}`,
], { cwd: root, stdio: 'inherit' })
const [{ tail, tailTop, tailBase, tailTongue }, { exteriorAnchors }] = await Promise.all([
  import(pathToFileURL(path.join(out, 'tail.js'))),
  import(pathToFileURL(path.join(out, 'exterior.js'))),
])

const scale = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const point = ([x, h, z]) => new T.Vector3(
  (x - vehicle.registration.rear[0]) * scale,
  (vehicle.registration.rear[1] - h) * scale,
  z * scale,
)
const target = new Map([
  ['tail-04', () => tailTop()],
  ['tail-05', side => tail(side)],
  ['tail-09', () => tailBase()],
])
const anchors = exteriorAnchors.filter(a => ['tail-04', 'tail-05', 'tail-09'].includes(a.motion))
assert.equal(anchors.length, 10, 'tail-04/-05/-09 provide ten screw anchors')

function meshGroup(group) {
  group.updateMatrixWorld(true)
  return group
}
function hits(group, origin, direction, far = 3) {
  const ray = new T.Raycaster(origin, direction, 0, far)
  const found = ray.intersectObject(group, true)
  return found.filter(hit => hit.object.isMesh)
}
function expectedGroup(anchor) {
  const side = anchor.side === 'L' ? -1 : 1
  return meshGroup(target.get(anchor.motion)(side))
}

const report = { scaleMmPerProfileUnit: scale, anchorCount: anchors.length, seats: [], tabs: [] }
const failures = []
for (const anchor of anchors) {
  const p = point(anchor.position)
  const group = expectedGroup(anchor)
  const radial = []
  for (let i = 0; i < 16; i++) {
    const a = Math.PI * 2 * i / 16
    const origin = p.clone().add(new T.Vector3(4.25 * Math.cos(a), 2, 4.25 * Math.sin(a)))
    const hit = hits(group, origin, new T.Vector3(0, -1, 0), 4)[0]
    radial.push(hit ? { deltaY: hit.point.y - p.y, material: hit.object.material?.name || hit.object.name } : null)
  }
  const contact = radial.filter(Boolean)
  const seatDeltas = contact.map(hit => hit.deltaY)
  const center = hits(group, p.clone().add(new T.Vector3(0, 1.5, 0)), new T.Vector3(0, -1, 0), 3)
    .filter(hit => Math.abs(hit.point.y - p.y) < 1.5)
  const bore = []
  for (let i = 0; i < 12; i++) {
    const a = Math.PI * 2 * i / 12
    const origin = p.clone().add(new T.Vector3(3 * Math.cos(a), 1.5, 3 * Math.sin(a)))
    bore.push(hits(group, origin, new T.Vector3(0, -1, 0), 3)
      .some(hit => Math.abs(hit.point.y - p.y) <= 1.25))
  }
  const seat = {
    key: anchor.key, motion: anchor.motion, label: anchor.label,
    contactSamples: contact.length, sampleCount: radial.length,
    seatDeltaYRange: seatDeltas.length ? [Math.min(...seatDeltas), Math.max(...seatDeltas)] : null,
    centerAxisBlocked: center.length > 0, boreRadius3mmBlockedSamples: bore.filter(Boolean).length,
  }
  report.seats.push(seat)

  if (contact.length < 12) failures.push(`${anchor.key}: seat ring contact ${contact.length}/16, expected >=12`)
  if (seatDeltas.some(d => Math.abs(d + 0.05) > 0.05)) {
    failures.push(`${anchor.key}: washer seat is outside 0.05 mm of the reference plane 0.05 mm below the screw origin; deltaY=[${seatDeltas.map(x => x.toFixed(3)).join(', ')}]`)
  }
  if (center.length) failures.push(`${anchor.key}: screw axis intersects seat material near origin`)
  if (seat.boreRadius3mmBlockedSamples) failures.push(`${anchor.key}: ${seat.boreRadius3mmBlockedSamples}/12 samples block the ~6 mm shaft clearance`)
}

// The three locating tongues on each flank should approach the lower tray.
// Six axial rays per tab are a lightweight proximity check, not a contact
// pressure or exact tolerance test.
const tray = meshGroup(tailBase())
for (const side of [1, -1]) {
  const tongues = meshGroup(tailTongue(side))
  const refs = [
    ['rear', [176, 145, 37]], ['middle', [262, 182, 72]], ['front', [351, 214, 79]],
  ]
  for (const [name, xyz] of refs) {
    const p = point([xyz[0], xyz[1], side * xyz[2]])
    const dirs = [
      new T.Vector3(1, 0, 0), new T.Vector3(-1, 0, 0),
      new T.Vector3(0, 1, 0), new T.Vector3(0, -1, 0),
      new T.Vector3(0, 0, 1), new T.Vector3(0, 0, -1),
    ]
    const near = dirs.map(dir => hits(tray, p.clone().addScaledVector(dir, 16), dir.clone().negate(), 16)[0])
      .some(hit => hit && hit.distance <= 12)
    const own = new T.Box3().setFromObject(tongues)
    const inRange = own.distanceToPoint(p) <= 12
    report.tabs.push({ side, name, nearTray: near, tongueWithin12mm: inRange })
    if (!inRange) failures.push(`${side > 0 ? 'R' : 'L'} ${name}: tongue is >12 mm from its locating reference`)
    if (!near) failures.push(`${side > 0 ? 'R' : 'L'} ${name}: no lower-tray surface within 12 mm`)
  }
}

// Left/right panels and tongues should be geometric mirrors in this model.
function bounds(group) { return new T.Box3().setFromObject(meshGroup(group)) }
function mirrorBounds(a, b, label) {
  const aa = bounds(a), bb = bounds(b), e = 0.08
  for (const axis of ['x', 'y']) {
    assert.ok(Math.abs(aa.min[axis] - bb.min[axis]) < e && Math.abs(aa.max[axis] - bb.max[axis]) < e,
      `${label}: ${axis} range should mirror`)
  }
  assert.ok(Math.abs(aa.min.z + bb.max.z) < e && Math.abs(aa.max.z + bb.min.z) < e,
    `${label}: z range should mirror across the centerline`)
}
try { mirrorBounds(tail(1), tail(-1), 'side panels') } catch (error) { failures.push(error.message) }
try { mirrorBounds(tailTongue(1), tailTongue(-1), 'locating tongues') } catch (error) { failures.push(error.message) }

report.failures = failures
writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n')
assert.deepEqual(failures, [], `Tail panel fit findings recorded at ${path.join(out, 'results.json')}`)
console.log(`PASS estimated tail-panel checks: ${report.seats.length} screw seats, ${report.tabs.length} locating tongues; details: ${path.join(out, 'results.json')}`)
