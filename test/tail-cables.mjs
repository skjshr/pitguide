import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as T from 'three'
import vehicle from '../vehicles/daytona-675r-2014/vehicle.json' with { type: 'json' }

// CPU-only mesh and pose regression for the schematic tail loom and seat lock.
// No renderer, browser, or GPU context is created.
const out = path.resolve('.local/vehicle/tail-cables')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild',
  'src/tail-loom.ts', 'src/seat-lock.ts',
  '--bundle', '--format=esm', '--platform=node', '--outbase=src', `--outdir=${out}`,
], { stdio: 'inherit' })
const [loomModule, lockModule] = await Promise.all([
  import(pathToFileURL(path.join(out, 'tail-loom.js'))),
  import(pathToFileURL(path.join(out, 'seat-lock.js'))),
])
const { tailLoom, setTailLoom } = loomModule
const { seatLock, poseSeatLock, lockTiming } = lockModule
const V = T.Vector3
const mm = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const project = (x, h, d) => new V(x - vehicle.registration.rear[0], vehicle.registration.rear[1] - h, d).multiplyScalar(mm)
const finiteGeometry = mesh => {
  const attr = mesh.geometry?.getAttribute('position')
  return !!attr && Array.from(attr.array).every(Number.isFinite)
}
const snapshot = object => {
  const rows = []
  object.traverse(node => {
    rows.push({
      name: node.name,
      position: node.position.toArray(),
      quaternion: node.quaternion.toArray(),
      scale: node.scale.toArray(),
      geometry: node.geometry?.getAttribute('position')
        ? Array.from(node.geometry.getAttribute('position').array)
        : null,
    })
  })
  return rows
}
const closeSnapshot = (a, b, epsilon = 1e-7) => {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].name, b[i].name)
    for (const key of ['position', 'quaternion', 'scale', 'geometry']) {
      assert.equal(a[i][key]?.length, b[i][key]?.length, `${a[i].name}: ${key} length`)
      if (!a[i][key]) continue
      for (let j = 0; j < a[i][key].length; j++) {
        assert.ok(Math.abs(a[i][key][j] - b[i][key][j]) <= epsilon,
          `${a[i].name}: ${key}[${j}] differs (${a[i][key][j]} vs ${b[i][key][j]})`)
      }
    }
  }
}

// Tail lamp: support the panel while still mated, unplug only after support,
// reconnect before returning the panel, then verify random-seek reset.
const loom = tailLoom(project)
const frameHalf = loom.getObjectByName('tail-lamp-frame-side-half-estimate')
const panelHalf = loom.getObjectByName('tail-lamp-panel-side-half-estimate')
const frameLead = loom.getObjectByName('tail-lamp-frame-loom-estimate')
const panelLead = loom.getObjectByName('tail-lamp-panel-lead-estimate')
assert.ok(frameHalf && panelHalf && frameLead && panelLead, 'tail loom has both connector halves and both leads')
const installed = snapshot(loom)
const held = new V(-28 * mm, -18 * mm, 0)
setTailLoom(loom, held, 0)
assert.ok(frameHalf.position.distanceTo(panelHalf.position) < 1e-7,
  'tail connectors remain mated while the lower panel is supported')
const supported = snapshot(loom)
for (const separation of [0.15, 0.4, 0.75, 1]) {
  setTailLoom(loom, held, separation)
  assert.ok(frameHalf.position.distanceTo(new V(248 - vehicle.registration.rear[0], vehicle.registration.rear[1] - 121, 0).multiplyScalar(mm).add(held)) < 1e-7,
    `frame-side connector remains at supported position at separation=${separation}`)
  assert.ok(panelHalf.position.distanceTo(frameHalf.position) > 0,
    `panel connector separates after support at separation=${separation}`)
  assert.ok(finiteGeometry(frameLead) && finiteGeometry(panelLead),
    `tail cable geometry is finite at separation=${separation}`)
}
const fullySeparated = panelHalf.position.clone().sub(frameHalf.position)
assert.ok(fullySeparated.length() > 0 && Math.abs(fullySeparated.x) < 1e-7 && Math.abs(fullySeparated.z) < 1e-7,
  'tail connector separation follows its schematic axis')

// Reinsert the coupler at the held pose first. Only then return the panel home.
setTailLoom(loom, held, 0)
assert.ok(frameHalf.position.distanceTo(panelHalf.position) < 1e-7,
  'tail connector is re-mated before panel return')
setTailLoom(loom, new V(), 0)
closeSnapshot(snapshot(loom), installed)

// Seek through arbitrary intermediate poses and return to an earlier sample.
setTailLoom(loom, held.clone().multiplyScalar(0.5), 0.43)
const seekPose = snapshot(loom)
setTailLoom(loom, held, 0.9)
setTailLoom(loom, new V(), 0)
setTailLoom(loom, held.clone().multiplyScalar(0.5), 0.43)
closeSnapshot(snapshot(loom), seekPose)

// Seat lock: pose is absolute in time, so reverse/random seeking must produce
// the same mechanical and cable state for a repeated (t,on) sample.
const lock = seatLock()
lock.visible = true
const lockSamples = [
  [0, false], [0.12, false], [0.28, false], [0.47, false], [0.62, false], [0.9, false], [1, false],
  [0, true], [0.18, true], [0.36, true], [0.55, true], [0.74, true], [1, true],
]
for (const [t, on] of lockSamples) {
  const timing = lockTiming(t, on)
  assert.ok(Object.values(timing).filter(v => typeof v === 'number').every(Number.isFinite),
    `seat-lock timing is finite at t=${t}, on=${on}`)
  poseSeatLock(lock, t, on)
  assert.ok(snapshot(lock).every(row => [...row.position, ...row.quaternion, ...row.scale].every(Number.isFinite)),
    `seat-lock transforms are finite at t=${t}, on=${on}`)
  const route = lock.getObjectByName('seat-lock-route')
  assert.ok(route && finiteGeometry(route), `seat-lock route is finite at t=${t}, on=${on}`)
}
for (const [t, on] of [[0.28, false], [0.55, true], [0.9, false]]) {
  poseSeatLock(lock, t, on)
  const expected = snapshot(lock)
  poseSeatLock(lock, 0.8, !on)
  poseSeatLock(lock, 0.04, on)
  poseSeatLock(lock, t, on)
  closeSnapshot(snapshot(lock), expected)
}

console.log('PASS tail cables: supported unplug/reconnect order, home reset, seek determinism, finite tail and seat-lock meshes')
