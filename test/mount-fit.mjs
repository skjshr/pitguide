import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

// This is a model-relative assembly check, not a claim about measured OEM
// dimensions or an in-vehicle clearance tolerance.
const bytes = await readFile('render/bike.glb')
const vehicle = JSON.parse(await readFile('vehicles/daytona-675r-2014/vehicle.json', 'utf8'))
const loader = new GLTFLoader().register(() => ({
  name: 'no-textures',
  loadTexture: () => Promise.resolve(null),
}))
const { scene } = await loader.parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '',
)
scene.updateMatrixWorld(true)
const mm = value => value * 1000
const locate = name => {
  const object = scene.getObjectByName(name)
  assert.ok(object, `render/bike.glb is missing ${name}`)
  return object
}
const direction = object => new T.Vector3(0, 0, 1)
  .applyQuaternion(object.getWorldQuaternion(new T.Quaternion())).normalize()

// The locating stud and its frame receiver should share an axis. Their origins
// may be separated along that axis; only the transverse offset is tested.
for (const side of ['R', 'L']) {
  const stud = locate(`stud${side}`)
  const receiver = locate(`receiver${side}`)
  const panel = locate(`lower${side}`)
  const studCenter = stud.getWorldPosition(new T.Vector3())
  const receiverCenter = receiver.getWorldPosition(new T.Vector3())
  const studAxis = direction(stud)
  const receiverAxis = direction(receiver)
  assert.ok(Math.abs(studAxis.dot(receiverAxis)) > 0.9999,
    `${side}: stud and receiver axes are not parallel`)
  const transverse = studCenter.clone().sub(receiverCenter)
    .addScaledVector(studAxis, -studCenter.clone().sub(receiverCenter).dot(studAxis))
  assert.ok(mm(transverse.length()) < 0.25,
    `${side}: stud/receiver centerline offset=${mm(transverse.length()).toFixed(3)} mm`)

  // Find the stud's outer endpoint from its actual mesh bounds, then ray from
  // just outside it back toward the lower shell. DoubleSide avoids a false
  // miss from shell winding; the hit distance is a model intersection only.
  let outerExtent = -Infinity
  stud.traverse(object => {
    if (!object.isMesh) return
    const vertices = object.geometry.attributes.position
    for (let i = 0; i < vertices.count; i++) {
      const point = new T.Vector3().fromBufferAttribute(vertices, i).applyMatrix4(object.matrixWorld)
      outerExtent = Math.max(outerExtent, point.sub(studCenter).dot(studAxis))
    }
  })
  assert.ok(Number.isFinite(outerExtent), `${side}: locating stud mesh has no vertices`)
  const endpoint = studCenter.clone().addScaledVector(studAxis, outerExtent)
  const rayOrigin = endpoint.clone().addScaledVector(studAxis, 0.002)
  panel.traverse(object => {
    if (!object.material) return
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      material.side = T.DoubleSide
    }
  })
  const hits = new T.Raycaster(rayOrigin, studAxis.clone().negate(), 0, 0.02)
    .intersectObject(panel, true)
  assert.ok(hits.length, `${side}: locating stud outer end does not ray-hit lower${side}`)
  assert.ok(mm(hits[0].distance) < 5,
    `${side}: stud-to-lower-shell root gap=${mm(hits[0].distance).toFixed(2)} mm`)
}

// The first two seat morphs are consumed by the animation bridge by index.
// Confirm the names and verify each deformation affects only its matching
// lateral half of the seat geometry.
const seat = locate('seat')
const dictionary = seat.morphTargetDictionary
const morphs = seat.geometry.morphAttributes.position
assert.ok(dictionary && Object.hasOwn(dictionary, 'pad-right') && Object.hasOwn(dictionary, 'pad-left'),
  'seat morph dictionary must contain left and right pads')
assert.equal(dictionary['pad-right'], 0, 'right pad must remain the first tracked seat morph')
assert.equal(dictionary['pad-left'], 1, 'left pad must remain the second tracked seat morph')
assert.equal(morphs.length, 2, 'seat should expose exactly two tracked positional morphs')
const base = seat.geometry.attributes.position
assert.equal(seat.geometry.morphTargetsRelative, true, 'seat morph offsets should be relative')
for (const [name, sign] of [['pad-right', 1], ['pad-left', -1]]) {
  const target = morphs[dictionary[name]]
  let expectedWeight = 0
  let oppositeWeight = 0
  for (let i = 0; i < target.count; i++) {
    const dz = target.getZ(i)
    const weight = Math.abs(dz)
    if (weight < 1e-9) continue
    if (sign * base.getZ(i) > 0) expectedWeight += weight
    else oppositeWeight += weight
  }
  assert.ok(expectedWeight > 0, `${name}: no deformation on its corresponding side`)
  assert.ok(oppositeWeight < expectedWeight * 1e-6,
    `${name}: morph also deforms the opposite seat side`)
}

// Sample the foot around both wiring openings, in both directions. The traced
// side profile estimates a 2.4 mm round opening at x=1007 and a slot centered
// near x=1016.6; the base origin is x=1015 after its +2 mm offset. These are
// model landmarks, not measured production dimensions.
for (const side of ['R', 'L']) {
  const sign = side === 'R' ? 1 : -1
  const blinker = locate(`blinker${side}`)
  const cowl = locate(`upper${side}`)
  const bases = []
  blinker.traverse(o => { if (o.name.endsWith('-indicator-base')) bases.push(o) })
  assert.equal(bases.length, 1, `${side}: expected one indicator foot`)
  const base = bases[0]
  for (const part of [cowl, base]) part.traverse(o => {
    if (o.isMesh) o.material.side = T.DoubleSide
  })
  const axis = new T.Vector3(0, 0, sign).transformDirection(base.matrixWorld)
  const pxToMm = vehicle.wheelbase
    / (vehicle.registration.front[0] - vehicle.registration.rear[0])
  const rearX = vehicle.registration.rear[0]
  const projectionX = base.getWorldPosition(new T.Vector3()).x * 1000 / pxToMm + rearX
  const perimeter = [
    [-18,-8], [0,-9], [18,-8], [-19,0], [19,0],
    [-18,8], [0,9], [18,8], [-12,9], [12,-9],
  ]
  for (const [x,y] of perimeter) {
    const inner = base.localToWorld(new T.Vector3(x,y,-sign*20))
    const outer = base.localToWorld(new T.Vector3(x,y,sign*20))
    const foot = new T.Raycaster(inner, axis, 0, .04).intersectObject(base)[0]
    const shell = new T.Raycaster(outer, axis.clone().negate(), 0, .04).intersectObject(cowl)[0]
    assert.ok(foot && shell, `${side}: no surface at indicator offset ${x},${y}`)
    const gap = mm(foot.point.distanceTo(shell.point))
    assert.ok(gap <= 2, `${side}: indicator foot gap ${gap.toFixed(2)} mm at ${x},${y}`)
  }

  // The two openings must be clear through the shell. Convert their profile
  // landmarks to local millimetres using the vehicle's registered scale; the
  // exported scene uses millimetres while the traced points use profile units.
  // Ray only against the shell, not the indicator hardware.
  const openings = [
    { id: 'round', x: (1007 - projectionX) * pxToMm, y: 0 },
    { id: 'slot', x: ((1014.2 + 1019) / 2 - projectionX) * pxToMm, y: 0 },
  ]
  for (const opening of openings) {
    const start = base.localToWorld(new T.Vector3(opening.x, opening.y, sign*30))
    const hits = new T.Raycaster(start, axis.clone().negate(), 0, .06)
      .intersectObject(cowl, true)
    assert.equal(hits.length, 0,
      `${side}: indicator ${opening.id} aperture is blocked by upper${side}`)
  }

  // The narrow bridge between the two apertures must remain shell material.
  // In the traced profile the circular hole's right edge is x=1009.4 and the
  // oblong's left edge is x=1010.9, leaving a narrow estimated web.
  const webX = (1010.15 - projectionX) * pxToMm
  const web = base.localToWorld(new T.Vector3(webX, 0, sign*30))
  const webHits = new T.Raycaster(web, axis.clone().negate(), 0, .06)
    .intersectObject(cowl, true)
  assert.ok(webHits.length > 0, `${side}: no cowl material between indicator openings`)
}


// Cast from the accessible face using the screw's actual local Z axis and
// mesh envelope. Check the second skin separately at the overlapping seam.
// The distances below are visual regression thresholds, not OEM tolerances.
function checkClearance(id, panelId, panel, inner = false) {
  const screw = locate(id)
  const radius = suffix => {
    const mesh = screw.children.find(child => child.name.endsWith('-'+suffix))
    assert.ok(mesh, id + ' missing ' + suffix)
    const points = mesh.geometry.attributes.position
    let r = 0
    for (let i = 0; i < points.count; i++) {
      const p = screw.worldToLocal(mesh.localToWorld(new T.Vector3().fromBufferAttribute(points, i)))
      r = Math.max(r, Math.hypot(p.x, p.y))
    }
    return r
  }
  const thread = radius('approximate-thread'), head = radius('head')
  const axis = direction(screw)
  panel.traverse(m => { if (m.isMesh) m.material.side = T.DoubleSide })
  const gaps = []
  for (let i = 0; i < 16; i++) {
    const rayAt = r => {
      const a = i * Math.PI / 8
      const start = screw.localToWorld(new T.Vector3(r * Math.cos(a), r * Math.sin(a), 10))
      return new T.Raycaster(start, axis.clone().negate(), 0, .025).intersectObject(panel)[0]
    }
    assert.ok(!rayAt(thread), id + ': thread intersects ' + panelId + ' at ' + i)
    const hit = rayAt(head - .25)
    assert.ok(hit, id + ': no bearing surface on ' + panelId + ' at ' + i)
    gaps.push(mm(hit.distance) - 10)
  }
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
  const span = Math.max(...gaps) - Math.min(...gaps)
  const label = id + ' / ' + panelId
  assert.ok(span < .45, label + ': tilted seat, axial range ' + span.toFixed(2) + ' mm')
  assert.ok(inner ? mean > 2.7 && mean < 4 : Math.abs(mean) < .25,
    label + ': seat offset ' + mean.toFixed(2) + ' mm')
}
const webBytes = await readFile('public/cad/fairing.glb')
const web = await loader.parseAsync(
  webBytes.buffer.slice(webBytes.byteOffset, webBytes.byteOffset + webBytes.byteLength), '',
)
for (const side of ['L', 'R']) {
  function inspect(id, name) {
    const label = name + side
    const skin = web.scene.getObjectByName(name === 'belly' ? label : name).clone()
    // Asset units are metres. Only the left-side depth sign changes.
    skin.scale.z = side === 'L' ? -1 : 1
    skin.updateMatrixWorld()
    const inner = label === 'bellyL'
    checkClearance(id, label + ' / web', skin, inner)
    checkClearance(id, label + ' / master', locate(label), inner)
  }
  inspect('two-' + side + '-0', 'upper')
  inspect('two-' + side + '-1', 'lower')
  for (let i = 0; i < 2; i++) inspect('both-C-' + i, 'belly')
}

console.log('PASS model fit: 8 fastener-to-skin clearances on web and master, bilateral stud/receiver axes, stud-to-lower-shell ray contact, seat left/right morph mapping, 10-point indicator-foot perimeter contact, two open apertures, and intervening cowl web')
