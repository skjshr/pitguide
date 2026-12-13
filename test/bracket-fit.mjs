import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as T from 'three'

// Module-only model fit check. This does not test src/model.ts integration or
// claim measured OEM dimensions; it checks the current bracket against the
// existing regulator and left indicator stem coordinate systems.
const out = path.resolve('.local/bracket-fit')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild',
  'src/regulator-bracket.ts', 'src/regulator.ts', 'src/indicator.ts',
  '--bundle', '--format=esm', '--platform=node', '--packages=external', `--outdir=${out}`,
], { stdio: 'inherit' })
const [bracketModule, regulatorModule, indicatorModule] = await Promise.all([
  import(pathToFileURL(path.join(out, 'regulator-bracket.js'))),
  import(pathToFileURL(path.join(out, 'regulator.js'))),
  import(pathToFileURL(path.join(out, 'indicator.js'))),
])

const vehicle = JSON.parse(await readFile('vehicles/daytona-675r-2014/vehicle.json', 'utf8'))
const scale = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const [rearX, rearH] = vehicle.registration.rear
const pos = (x, h, d) => new T.Vector3((x - rearX) * scale, -(h - rearH) * scale, d * scale)
const fromWorld = point => [point.x / scale + rearX, -point.y / scale + rearH, point.z / scale]

const bracket = bracketModule.regulatorBracket(pos)
const regulator = regulatorModule.regulator(pos)
const signal = indicatorModule.indicator(-1)
signal.position.copy(pos(1013, 336, -149))
bracket.updateMatrixWorld(true)
regulator.updateMatrixWorld(true)
signal.updateMatrixWorld(true)

const meshByName = (root, name) => {
  const mesh = root.getObjectByName(name)
  assert.ok(mesh?.isMesh, `missing ${name}`)
  return mesh
}
const expectedParts = [
  'bracket-carrier-plate', 'bracket-folded-bridge', 'bracket-indicator-receiver',
]
assert.deepEqual(bracket.children.map(child => child.name), expectedParts,
  'bracket should contain only the documented carrier, folded bridge, receiver and return lip')
for (const mesh of bracket.children) {
  assert.ok(mesh.isMesh, `${mesh.name}: expected a mesh`)
  const positions = mesh.geometry.attributes.position
  assert.ok(positions?.count > 0, `${mesh.name}: empty geometry`)
  for (let i = 0; i < positions.count; i++) {
    assert.ok(Number.isFinite(positions.getX(i)) && Number.isFinite(positions.getY(i)) && Number.isFinite(positions.getZ(i)),
      `${mesh.name}: non-finite vertex ${i}`)
  }
}

// The carrier should touch the existing housing rather than float beside it.
// First confirm both real surfaces cross the same projected sample, then
// measure their model-space bounds overlap along the depth axis.
const carrier = meshByName(bracket, 'bracket-carrier-plate')
const housing = meshByName(regulator, 'cast-housing')
for (const mesh of [carrier, housing]) mesh.material.side = T.DoubleSide
const contactRay = new T.Raycaster(pos(927.5, 359, -110), new T.Vector3(0, 0, 1), 0, 40 * scale)
const contactHits = contactRay.intersectObjects([carrier, housing], true)
assert.ok(contactHits.some(hit => hit.object === carrier), 'carrier misses the regulator projected contact point')
assert.ok(contactHits.some(hit => hit.object === housing), 'housing misses the regulator projected contact point')
const bounds = mesh => {
  mesh.geometry.computeBoundingBox()
  return mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
}
const a = bounds(carrier), b = bounds(housing)
const overlap = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z)
assert.ok(overlap >= 0 && overlap < 1,
  `carrier/housing depth gap or excessive overlap: ${overlap.toFixed(4)} model units`)

// Compare the actual indicator shank centre to the bracket's modeled aperture.
// The profile position is a model datum, not an OEM measurement.
const shank = meshByName(signal, 'indicator-shank')
const shankCenter = fromWorld(shank.getWorldPosition(new T.Vector3()))
const modeledHoleX = 1013 - 10 / scale
assert.ok(Math.abs(shankCenter[0] - modeledHoleX) < 1e-4 && Math.abs(shankCenter[1] - 336) < 1e-4,
  `left indicator shank profile center ${shankCenter[0].toFixed(3)},${shankCenter[1].toFixed(3)} differs from module-derived ${modeledHoleX.toFixed(3)},336`)
const shankAxis = new T.Vector3(0, 1, 0).transformDirection(shank.matrixWorld)
assert.ok(Math.abs(Math.abs(shankAxis.dot(new T.Vector3(0, 0, 1))) - 1) < 1e-6,
  'left indicator shank axis is not normal to the receiver tab')

const receiver = meshByName(bracket, 'bracket-indicator-receiver')
receiver.material.side = T.DoubleSide
const fitProblems = []
// Trace the actual stud travel, including both receiver faces. The far leg
// of the U-fold is behind the end of the stud, not part of its travel.
const fromDepth = -150
const throughDepth = bounds(shank).max.z - fromDepth * scale + 1
assert.ok(bounds(shank).max.z > pos(modeledHoleX, 336, -138.95).z, 'shank must reach the inner face')
assert.ok(apertureHeadRadius() > 1.65 * scale, 'fastener head must not fit through the receiver')
function apertureHeadRadius(){
  const head = signal.getObjectByName('indicator-fixing').children[0]
  return bounds(head).getSize(new T.Vector3()).x/2
}
const throughHole = new T.Raycaster(pos(modeledHoleX, 336, fromDepth), new T.Vector3(0, 0, 1), 0, throughDepth)
const blocked = throughHole.intersectObject(bracket, true)
if (blocked.length) fitProblems.push(`receiver bore is obstructed by ${blocked[0].object.name}`)
const shankCenterWorld = shank.getWorldPosition(new T.Vector3())
const apertureCenter = pos(modeledHoleX, 336, 0)
const centerOffset = Math.hypot(shankCenterWorld.x - apertureCenter.x, shankCenterWorld.y - apertureCenter.y)
const shankPosition = shank.geometry.attributes.position
let shankRadius = 0
for (let i = 0; i < shankPosition.count; i++) {
  const vertex = new T.Vector3().fromBufferAttribute(shankPosition, i).applyMatrix4(shank.matrixWorld)
  shankRadius = Math.max(shankRadius, Math.hypot(vertex.x - shankCenterWorld.x, vertex.y - shankCenterWorld.y))
}
const apertureRadius = 1.65 * scale
if (!(centerOffset + shankRadius < apertureRadius)) fitProblems.push(
  `indicator shank envelope exceeds receiver aperture: offset ${centerOffset.toFixed(3)} + radius ${shankRadius.toFixed(3)} > ${apertureRadius.toFixed(3)} model units (profile center ${shankCenter[0].toFixed(3)},${shankCenter[1].toFixed(3)})`)
const shankPath = new T.Raycaster(pos(shankCenter[0], shankCenter[1], fromDepth), new T.Vector3(0, 0, 1), 0, throughDepth)
const shankBlocked = shankPath.intersectObject(bracket, true)
if (shankBlocked.length) fitProblems.push(`indicator shank path is obstructed by ${shankBlocked[0].object.name}`)
const ringHits = []
for (let i = 0; i < 12; i++) {
  const theta = i * Math.PI / 6
  const start = pos(modeledHoleX + 2.5 * Math.cos(theta), 336 + 2.5 * Math.sin(theta), -150)
  ringHits.push(new T.Raycaster(start, new T.Vector3(0, 0, 1), 0, 30 * scale).intersectObject(receiver, false).length > 0)
}
if (!ringHits.every(Boolean)) fitProblems.push(`receiver retaining ring is incomplete at ${ringHits.filter(Boolean).length}/12 samples`)

assert.deepEqual(fitProblems, [], 'bracket/indicator fit failures')

console.log(`PASS regulator bracket module fit; carrier overlap ${overlap.toFixed(4)} model units; receiver bore clear; ring ${ringHits.length}/12`)
