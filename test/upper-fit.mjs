import { checkCapture, separateTabs } from './slot-capture.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

// Geometric consistency check for the modeled upper flange. Hole centers and
// hook feet are estimates; these thresholds are not OEM/service tolerances.
const bytes = await readFile('render/bike.glb')
const loader = new GLTFLoader().register(() => ({
  name: 'no-textures',
  loadTexture: () => Promise.resolve(null),
}))
const { scene } = await loader.parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '',
)
scene.updateMatrixWorld(true)

const mm = 1000
const locate = name => {
  const object = scene.getObjectByName(name)
  assert.ok(object, `render/bike.glb is missing ${name}`)
  return object
}
const meshes = object => {
  const found = []
  object.traverse(child => {
    if (!child.isMesh) return
    child.material = Array.isArray(child.material)
      ? child.material.map(m => m.clone()) : child.material.clone()
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      material.side = T.DoubleSide
    }
    found.push(child)
  })
  return found
}
const axisOf = object => new T.Vector3(0, 0, 1)
  .transformDirection(object.matrixWorld).normalize()

function rayHits(object, origin, direction, length) {
  const ray = new T.Raycaster(origin, direction, 0, length)
  return ray.intersectObject(object, true)
}

function radialBasis(axis) {
  const helper = Math.abs(axis.dot(new T.Vector3(1, 0, 0))) < 0.85
    ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 0, 1)
  const u = new T.Vector3().crossVectors(axis, helper).normalize()
  return [u, new T.Vector3().crossVectors(axis, u).normalize()]
}

function worldTriangles(object) {
  const triangles = []
  for (const mesh of meshes(object)) {
    const position = mesh.geometry.attributes.position
    const index = mesh.geometry.index?.array
    const count = index ? index.length : position.count
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index[i] : i
      const b = index ? index[i + 1] : i + 1
      const c = index ? index[i + 2] : i + 2
      triangles.push([
        new T.Vector3().fromBufferAttribute(position, a).applyMatrix4(mesh.matrixWorld),
        new T.Vector3().fromBufferAttribute(position, b).applyMatrix4(mesh.matrixWorld),
        new T.Vector3().fromBufferAttribute(position, c).applyMatrix4(mesh.matrixWorld),
      ])
    }
  }
  return triangles
}

function closestDistance(point, triangles) {
  const closest = new T.Vector3()
  let distanceSq = Infinity
  for (const [a, b, c] of triangles) {
    new T.Triangle(a, b, c).closestPointToPoint(point, closest)
    distanceSq = Math.min(distanceSq, closest.distanceToSquared(point))
  }
  return Math.sqrt(distanceSq)
}

const issues = []
const fail = message => issues.push(message)
const holeChecks = []
const seatChecks = []
const hookChecks = []

for (const side of ['R', 'L']) {
  const flange = locate(`flange${side}`)
  const flangeMeshes = meshes(flange)
  const holes = []
  const seats = []

  for (let i = 0; i < 3; i++) {
    const id = `three-${side}-${i}`
    const anchor = locate(id)
    const center = anchor.getWorldPosition(new T.Vector3())
    const axis = axisOf(anchor)
    const centerHits = [
      ...rayHits(flange, center.clone().addScaledVector(axis, -0.025), axis, 0.05),
    ]
    const obstructing = centerHits.filter(hit =>
      Math.abs(hit.point.clone().sub(center).dot(axis)) < 0.02)
    holes.push({ id, obstructing: obstructing.length })
    if (obstructing.length) fail(`${id}: flange hole axis intersects ${obstructing.length} surface(s)`)

    const [u, v] = radialBasis(axis)
    const rings = []
    for (const radiusMm of [5, 7]) {
      let supported = 0
      let maxSeatMm = 0
      for (let k = 0; k < 12; k++) {
        const angle = k * Math.PI / 6
        const radial = u.clone().multiplyScalar(Math.cos(angle))
          .addScaledVector(v, Math.sin(angle)).multiplyScalar(radiusMm / mm)
        const sample = center.clone().add(radial)
        const hits = [
          ...rayHits(flange, sample.clone().addScaledVector(axis, -0.025), axis, 0.05),
        ]
        const near = hits
          .map(hit => Math.abs(hit.point.clone().sub(center).dot(axis)) * mm)
          .filter(distance => distance <= 2)
        if (near.length) {
          supported++
          maxSeatMm = Math.max(maxSeatMm, Math.min(...near))
        }
      }
      rings.push({ radiusMm, supported, maxSeatMm })
      if (supported < 9) fail(`${id}: only ${supported}/12 flange seat rays within 2 mm at radius ${radiusMm} mm`)
    }
    seats.push({ id, rings })
  }
  holeChecks.push({ side, holes })
  seatChecks.push({ side, seats })

  const groups = separateTabs(worldTriangles(locate('hooks'+side)), 'hooks'+side)
  const lips = separateTabs(worldTriangles(locate('slotBridge'+side)), 'slotBridge'+side)
  const flangeTris = worldTriangles(flange)
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]
    assert.ok(group.length, `${side}: hook root ${i + 1} has no triangles`)
    let gap = Infinity
    for (const triangle of group) {
      for (const vertex of triangle) gap = Math.min(gap, closestDistance(vertex, flangeTris))
    }
    const gapMm = gap * mm
    const fit = checkCapture(group, lips[i], side + ' hook ' + (i+1))
    hookChecks.push({ side, root: i + 1, triangles: group.length, gapMm: +gapMm.toFixed(3), ...fit })
    if (gapMm > 1) fail(`${side}: hook root ${i + 1} is ${gapMm.toFixed(2)} mm from flange (threshold 1 mm estimate)`)
  }
}

console.log(JSON.stringify({ holeChecks, seatChecks, hookChecks, issues }, null, 2))
assert.equal(issues.length, 0,
  `${issues.length} upper flange fit issue(s); these are model consistency thresholds, not OEM tolerances`)
console.log('PASS upper flange fit: six estimated holes/seats and four independent hook roots and receiver gaps')
