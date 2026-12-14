import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as T from 'three'
import vehicle from '../vehicles/daytona-675r-2014/vehicle.json' with { type: 'json' }

// CPU-only sequence check for rear indicator hanger and connector. This is a
// model-state test, not a claim about measured fastener locations.
const out = path.resolve('.local/vehicle/tail-hanger')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild',
  'src/motion.ts', 'src/seat-lock.ts', 'src/catalog/side.ts', 'src/catalog/vehicle.ts', 'src/hardware.ts', 'src/hanger-plate.ts',
  '--bundle', '--format=esm', '--platform=node', '--outbase=src', `--outdir=${out}`,
], { stdio: 'inherit' })
const [motion, catalog, vehicleCatalog, hardware, support] = await Promise.all([
  import(pathToFileURL(path.join(out, 'motion.js'))),
  import(pathToFileURL(path.join(out, 'catalog/side.js'))),
  import(pathToFileURL(path.join(out, 'catalog/vehicle.js'))),
  import(pathToFileURL(path.join(out, 'hardware.js'))),
  import(pathToFileURL(path.join(out, 'hanger-plate.js'))),
])
const {lockTiming} = await import(pathToFileURL(path.join(out,'seat-lock.js')))
const { state, pose, marker } = motion
const { guides } = catalog
const { anchors, targets } = vehicleCatalog
const { connector, screw } = hardware
const scale = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const pos = ([x, h, d]) => new T.Vector3(
  (x - vehicle.registration.rear[0]) * scale,
  (vehicle.registration.rear[1] - h) * scale,
  d * scale,
)
const delta = (x, h, d) => new T.Vector3(x, -h, d).multiplyScalar(scale)
const byId = (guide, phase, id) => {
  const index = guide[phase].findIndex(step => step.id === id)
  assert.notEqual(index, -1, `${guide.key}/${phase}: missing ${id}`)
  return { index, step: guide[phase][index] }
}
const plugAnchor = anchors.find(anchor => anchor.motion === 'tail-02')
const hangerAnchors = anchors.filter(anchor => anchor.motion === 'tail-03')
assert.ok(plugAnchor && plugAnchor.kind === 'coupler', 'rear indicator plug anchor exists')
assert.equal(hangerAnchors.length, 4, 'hanger has four modeled fixings')

// Sample the generated plate itself, including the rolled edge. The driver
// model's thread must clear each hole and its washer must seat on solid faces.
const plate = support.hangerPlate(hangerAnchors, scale, new T.MeshBasicMaterial({side:T.DoubleSide}))
plate.position.copy(pos(support.hangerCentre(hangerAnchors[0].position[1], scale)))
plate.updateMatrixWorld()
const example = screw('screw')
const washer = new T.Box3().setFromObject(example.getObjectByName('washer'))
const thread = new T.Box3().setFromObject(example.getObjectByName('approximate-thread'))
const outer = Math.max(thread.max.x, thread.max.y, -thread.min.x, -thread.min.y)
for (const a of hangerAnchors) {
  const seat = pos(a.position)
  for(let i=0;i<16;i++){
    const angle = Math.PI*i/8
    const atRadius = r => new T.Raycaster(
      seat.clone().add(new T.Vector3(r*Math.cos(angle), 12, r*Math.sin(angle))),
      new T.Vector3(0,-1,0)
    ).intersectObject(plate, false)
    assert.equal(atRadius(outer+.1).length,0,a.key+' thread passes through bore')
    const contact = atRadius(washer.max.x-.5)[0]
    assert.ok(contact && Math.abs(contact.point.y-seat.y-washer.min.z)<.01,a.key+' washer seats on plate')
  }
}
console.log('PASS illustration fit: all four bores clear the thread and support the washer at 16 angles each')

function makeModel() {
  const pieces = [], tools = new Map()
  const hardwareMap = new Map([...hangerAnchors, plugAnchor].map(anchor => [anchor.key, anchor]))
  const lampHome = new T.Vector3(42, 71, -15)
  pieces.push({ id: 'tailLamp', group: 'frame', mesh: new T.Group(), home: lampHome.clone() })
  for (const [id, group, x, y, z, side] of [
    ['tailBaseC', 'frame', 320, 120, 0, 'C'],
    ['tailLens', 'frame', 300, 112, 0, 'C'],
    ['rearSignalR', 'frame', 62, 81, 44, 'R'],
    ['rearSignalL', 'frame', 62, 81, -44, 'L'],
  ]) {
    const home = new T.Vector3(x, y, z)
    pieces.push({ id, group, side, mesh: new T.Group(), home: home.clone() })
  }
  for (const anchor of [...hangerAnchors, plugAnchor]) {
    const mesh = anchor.kind === 'coupler' ? connector() : screw('screw')
    mesh.position.copy(pos(anchor.position))
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(...anchor.axis).normalize())
    if (anchor.motion === 'tail-02') mesh.rotateZ(Math.PI)
    pieces.push({ id: anchor.key, group: anchor.kind === 'coupler' ? 'connector' : 'fastener', mesh, home: mesh.position.clone() })
    tools.set(anchor.key, new T.Group())
  }
  return { pieces, tools, hardware: hardwareMap }
}

const piece = (model, id) => model.pieces.find(row => row.id === id)
function snapshot(model) {
  return model.pieces.map(({ id, mesh }) => ({
    id,
    position: mesh.position.toArray(),
    quaternion: mesh.quaternion.toArray(),
    visible: mesh.visible,
    plug: mesh.getObjectByName('plug')?.position.toArray() ?? null,
  }))
}
function sameSnapshot(a, b) {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].id, b[i].id)
    assert.equal(a[i].visible, b[i].visible, `${a[i].id} visibility`)
    for (const key of ['position', 'quaternion', 'plug']) {
      if (!a[i][key]) continue
      assert.equal(a[i][key].length, b[i][key].length)
      a[i][key].forEach((value, j) => assert.ok(Math.abs(value - b[i][key][j]) < 1e-7,
        `${a[i].id} ${key}[${j}] changed`))
    }
  }
}

for (const key of ['tail', 'all']) {
  const guide = guides.find(row => row.key === key)
  assert.ok(guide, `${key} guide exists`)
  const frame = (phase,code,t) => state(guide[phase],phase,byId(guide,phase,`${key}-${phase}-tail-${code}`).index,t)
  const lugs = frame('off','07',0).list
  assert.deepEqual(lugs.map(a=>a.side),['R','L','L','L'])
  assert.deepEqual(frame('on','07',0).list.map(a=>a.side),['R'])
  const returned = frame('on','08',1)
  assert.deepEqual(returned.list.map(a=>a.key),[...lugs.slice(1).reverse(),...frame('off','08',0).list.slice().reverse()].map(a=>a.key))
  assert.ok(returned.step.body.indexOf('テールランプ') < returned.step.body.indexOf('インナーワイヤー'))
  // The front tab travels along its channel until the panel swings away.
  // Sample the real transforms the viewer and movie recorder consume.
  const empty = {pieces:[]}
  for(let i=0;i<=100;i++){
    const t=i/100
    for(const phase of ['off','on']){
      const r=frame(phase,'06',t)
      const p=marker(lugs[0],r,empty).sub(pos(lugs[0].position))
      assert.ok(Math.hypot(p.y,p.z)<1e-5 && p.x<=1e-5 && p.x>=-22*scale-1e-5,'front tongue remains in its channel')
    }
    const release=frame('off','07',t)
    if(release.amount('tail-07','L')>0)assert.equal(release.amount('tail-07','R'),1)
    const install=frame('on','08',t), cable=lockTiming(t,true)
    const leftFront=marker(lugs[3],install,empty)
    if(cable.tip<1)assert.ok(leftFront.distanceTo(pos(lugs[3].position))<1e-5,'left lugs before cable')
    if(cable.lift<1)assert.equal(cable.tip+cable.turn,0,'inner before sleeve')
    if(frame('off','08',t).amount('tail-08','L')>0)assert.equal(lockTiming(t,false).tip,1,'release before lifting away')
  }
  console.log('PASS '+key+' lugs, rigid front pivot and cable order in 101 samples per phase')
  const offPlug = byId(guide, 'off', `${key === 'tail' ? 'tail' : 'all'}-off-tail-02`)
  const offHanger = byId(guide, 'off', `${key === 'tail' ? 'tail' : 'all'}-off-tail-03`)
  const onHanger = byId(guide, 'on', `${key === 'tail' ? 'tail' : 'all'}-on-tail-03`)
  const onCheck = byId(guide, 'on', `${key === 'tail' ? 'tail' : 'all'}-on-tail-02`)
  const offLower = byId(guide, 'off', `${key}-off-tail-09`)
  const onLower = byId(guide, 'on', `${key}-on-tail-09`)
  assert.ok(offPlug.index < offHanger.index, `${key}: unplug before removing hanger`)
  assert.ok(onHanger.index < onCheck.index, `${key}: mount hanger before powered check`)

  assert.deepEqual(targets(offPlug.step, 'off').map(a => a.key), [plugAnchor.key], `${key}: removal plug is isolated first`)
  assert.equal(targets(offHanger.step, 'off').length, 4, `${key}: hanger removal operates its four fixings`)
  const mountTargets = targets(onHanger.step, 'on')
  assert.equal(mountTargets.filter(a => a.motion === 'tail-03').length, 4, `${key}: mount has four hanger fixings`)
  assert.deepEqual(mountTargets.filter(a => a.kind === 'coupler').map(a => a.key), [plugAnchor.key], `${key}: mount includes plug after fixings`)
  assert.deepEqual(targets(onCheck.step, 'on'), [], `${key}: later inspection has no plug operation`)

  for (const step of [...guide.off, ...guide.on].filter(s => s.motion.startsWith('tail-'))) {
    if (/^tail-(01|02|06|07|08|10)$/.test(step.motion))
      assert.doesNotMatch(step.tool, /ねじ|頭部|工具|レンチ/, step.id + ' must not prompt for a screw tool')
    if (step.motion === 'tail-03') assert.match(step.legend, /外装を透か.*位置は推定/, step.id)
  }
  const model = makeModel()
  const offPlugState = state(guide.off, 'off', offPlug.index, 1)
  pose(model, offPlugState, 'bench', '')
  assert.equal(offPlugState.amount('tail-03'), 0, `${key}: hanger stays seated during initial unplug`)
  assert.equal(offPlugState.bolt(plugAnchor).n, 1, `${key}: plug is disconnected before hanger release`)
  assert.ok(piece(model, 'tailLamp').mesh.position.distanceTo(piece(model, 'tailLamp').home) < 1e-7,
    `${key}: lamp/hanger remains in place while unplugging`)

  const offHangerState = state(guide.off, 'off', offHanger.index, 1)
  pose(model, offHangerState, 'bench', '')
  assert.equal(offHangerState.amount('tail-02'), 1, `${key}: plug remains disconnected during hanger removal`)
  assert.ok(piece(model, 'tailLamp').mesh.position.distanceTo(piece(model, 'tailLamp').home.clone().add(delta(-78, 52, 0))) < 1e-7,
    `${key}: hanger/lamp travel follows tail-03 state`)
  hangerAnchors.forEach(anchor => assert.equal(offHangerState.bolt(anchor).n, 1, `${key}: fixing removed ${anchor.key}`))

  const onHangerState = state(guide.on, 'on', onHanger.index, 0.75)
  const screwEnds = hangerAnchors.map(anchor => {
    const index = onHangerState.list.findIndex(item => item.key === anchor.key)
    assert.notEqual(index, -1)
    return onHangerState.segment(index).to
  })
  const plugIndex = onHangerState.list.findIndex(item => item.key === plugAnchor.key)
  assert.notEqual(plugIndex, -1)
  const plugStart = onHangerState.segment(plugIndex).from
  assert.ok(Math.max(...screwEnds) <= plugStart, `${key}: all hanger fixings seat before plug reconnects`)
  const beforePlug = state(guide.on, 'on', onHanger.index, plugStart - 1e-5)
  hangerAnchors.forEach(anchor => assert.ok(beforePlug.bolt(anchor).n < 1e-7, `${key}: seated before plug ${anchor.key}`))
  assert.equal(beforePlug.bolt(plugAnchor).n, 1, `${key}: plug remains disconnected until fixings seat`)
  pose(model, beforePlug, 'bench', '')
  assert.ok(piece(model, plugAnchor.key).mesh.getObjectByName('plug').position.z > 20,
    `${key}: plug halves remain visibly separated before reconnection`)

  const onHangerEnd = state(guide.on, 'on', onHanger.index, 1)
  pose(model, onHangerEnd, 'bench', '')
  assert.ok(onHangerEnd.bolt(plugAnchor).n < 1e-7, `${key}: plug reconnects after hanger fixings`)
  assert.ok(piece(model, plugAnchor.key).mesh.getObjectByName('plug').position.length() < 1e-7,
    `${key}: connector halves mate after hanger assembly`)
  const onCheckState = state(guide.on, 'on', onCheck.index, 0.5)
  assert.equal(onCheckState.list.length, 0, `${key}: inspection animation has no fastening operation`)
  assert.equal(onCheckState.amount('tail-02'), 0, `${key}: inspection leaves connected plug unchanged`)

  // The lens belongs to the moving lower panel; both rear signals belong to
  // the hanger assembly. Check their pose deltas, not estimated coordinates.
  for (const [steps, phase, step, t] of [
    [guide.off, 'off', offLower, 0.82],
    [guide.on, 'on', onLower, 0.2],
  ]) {
    const lowerState = state(steps, phase, step.index, t)
    pose(model, lowerState, 'bench', '')
    const baseDelta = piece(model, 'tailBaseC').mesh.position.clone().sub(piece(model, 'tailBaseC').home)
    const lensDelta = piece(model, 'tailLens').mesh.position.clone().sub(piece(model, 'tailLens').home)
    assert.ok(baseDelta.length() > 1e-5, `${key}/${phase}: lower panel moves`)
    assert.ok(lensDelta.distanceTo(baseDelta) < 1e-7, `${key}/${phase}: tailLens follows lower panel`)
  }

  const signalState = state(guide.off, 'off', offHanger.index, 0.7)
  pose(model, signalState, 'bench', '')
  const hangerDelta = piece(model, 'tailLamp').mesh.position.clone().sub(piece(model, 'tailLamp').home)
  assert.ok(hangerDelta.length() > 1e-5, `${key}: hanger moves`)
  for (const id of ['rearSignalR', 'rearSignalL']) {
    const signal = piece(model, id)
    assert.ok(signal.mesh.position.clone().sub(signal.home).distanceTo(hangerDelta) < 1e-7,
      `${key}: ${id} follows hanger pose`)
  }

  const samples = [
    [guide.off, 'off', offPlug.index, 0.61],
    [guide.off, 'off', offHanger.index, 0.83],
    [guide.on, 'on', onHanger.index, plugStart - 1e-5],
    [guide.on, 'on', onHanger.index, 0.9],
    [guide.on, 'on', onCheck.index, 0.5],
  ]
  for (const [steps, phase, index, t] of samples) {
    const expectedState = state(steps, phase, index, t)
    pose(model, expectedState, 'bench', '')
    const expected = snapshot(model)
    for (const [otherSteps, otherPhase, otherIndex, otherT] of samples) pose(model, state(otherSteps, otherPhase, otherIndex, otherT), 'bench', '')
    pose(model, state(steps, phase, index, t), 'bench', '')
    sameSnapshot(snapshot(model), expected)
  }
}

console.log('PASS tail hanger: unplug/removal order, seated-before-reconnect, lower lens and rear signals follow their assemblies, inspection no-op, tail/all and reverse seeking')
