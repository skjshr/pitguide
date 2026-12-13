import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import * as T from 'three'

const out = path.resolve('.local/qa/lamp-motion')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild',
  'src/motion.ts', 'src/catalog/side.ts', 'src/catalog/vehicle.ts',
  'src/indicator.ts', 'src/regulator.ts', 'src/regulator-bracket.ts',
  '--bundle', '--format=esm', '--platform=node', '--outbase=src', `--outdir=${out}`,
], { stdio: 'inherit' })

const [motion, catalog, indicators, regulators, brackets] = await Promise.all([
  import(pathToFileURL(path.join(out, 'motion.js'))),
  import(pathToFileURL(path.join(out, 'catalog/side.js'))),
  import(pathToFileURL(path.join(out, 'indicator.js'))),
  import(pathToFileURL(path.join(out, 'regulator.js'))),
  import(pathToFileURL(path.join(out, 'regulator-bracket.js'))),
])
const { duration, pose, state } = motion
const guide = catalog.guides.find(row => row.key === 'lamp')
assert.ok(guide, 'lamp guide exists')
assert.deepEqual(guide.off.map(step => step.id), ['lamp-off-r', 'lamp-off-l'])
assert.deepEqual(guide.on.map(step => step.id), ['lamp-on-r', 'lamp-on-l'])

const mm = 1375 / 845
const pos = (x, h, d) => new T.Vector3((x - 260) * mm, (533 - h) * mm, d * mm)

function makeModel() {
  const pieces = [], tools = new Map()
  const add = (id, group, mesh, home = new T.Vector3()) => {
    mesh.position.copy(home)
    pieces.push({ id, group, mesh, home: home.clone() })
    return mesh
  }
  for (const side of ['R', 'L']) {
    const sign = side === 'R' ? 1 : -1
    add(`blinker${side}`, 'indicator', indicators.indicator(sign), pos(1013, 336, sign * 149))
    add(`upper${side}`, 'side', new T.Mesh(new T.BoxGeometry(20, 20, 4), new T.MeshStandardMaterial()))
  }
  // Use the actual generated support meshes; the assemble() roots are at the
  // origin while these generators place their children in profile coordinates.
  const reg = add('regL', 'reg', regulators.regulator(pos))
  const bracket = add('regulatorBracketL', 'reg', brackets.regulatorBracket(pos))
  add('harnessL', 'harness', new T.Group())
  return { pieces, tools, reg, bracket }
}

const find = (model, id) => model.pieces.find(piece => piece.id === id)
const values = object => ({
  position: object.position.toArray(),
  quaternion: object.quaternion.toArray(),
  visible: object.visible,
})
function treeValues(root) {
  const rows = []
  root.traverse(object => rows.push([object.name, values(object)]))
  return JSON.stringify(rows)
}
const wireValues = lamp => [...lamp.getObjectByName('indicator-lead-wire').geometry.getAttribute('position').array]
const close = (actual, expected, epsilon = 1e-5) => assert.ok(Math.abs(actual - expected) <= epsilon,
  `${actual} differs from ${expected}`)

for (const side of ['R', 'L']) {
  const sign = side === 'R' ? 1 : -1
  const offIndex = guide.off.findIndex(step => step.id === `lamp-off-${side.toLowerCase()}`)
  const onIndex = guide.on.findIndex(step => step.id === `lamp-on-${side.toLowerCase()}`)
  assert.ok(offIndex >= 0 && onIndex >= 0, `${side}: removal and install steps exist`)
  const offStep = guide.off[offIndex], onStep = guide.on[onIndex]
  assert.equal(offStep.side, side)
  assert.equal(onStep.side, side)
  assert.equal(duration(offStep, 'off'), 10, `${side}: removal duration is 10 seconds`)
  assert.equal(duration(onStep, 'on'), 10, `${side}: installation duration is 10 seconds`)

  const model = makeModel()
  const lamp = find(model, `blinker${side}`).mesh
  const opposite = find(model, `blinker${side === 'R' ? 'L' : 'R'}`).mesh
  const home = find(model, `blinker${side}`).home
  const fixing = lamp.getObjectByName('indicator-fixing')
  const shank = fixing.getObjectByName('indicator-shank')
  const wire = lamp.getObjectByName('indicator-lead-wire')
  assert.ok(fixing && shank && wire, `${side}: real lamp fixing and attached lead are present`)

  const supportIds = ['regL', 'regulatorBracketL']
  const supportRest = new Map(supportIds.map(id => [id, treeValues(find(model, id).mesh)]))
  const selectedPanel = find(model, `upper${side}`).mesh
  const otherPanel = find(model, `upper${side === 'R' ? 'L' : 'R'}`).mesh
  const sample = (phase, index, t) => {
    const steps = guide[phase]
    const r = state(steps, phase, index, t)
    const active = pose(model, r, 'work', 'lamp')
    assert.equal(lamp.visible, true, `${side}/${phase}/${t}: selected lamp visible`)
    assert.equal(opposite.visible, false, `${side}/${phase}/${t}: opposite lamp hidden`)
    assert.equal(selectedPanel.visible, true, `${side}/${phase}/${t}: selected cowl visible`)
    assert.equal(otherPanel.visible, false, `${side}/${phase}/${t}: opposite cowl hidden`)
    assert.equal(wire.visible, true, `${side}/${phase}/${t}: lamp wire visible`)
    assert.equal(shank.visible, true, `${side}/${phase}/${t}: fixing shank visible`)
    if (side === 'R') {
      assert.equal(find(model, 'regL').mesh.visible, false, `${phase}/${t}: left regulator hidden for right lamp`)
      assert.equal(find(model, 'regulatorBracketL').mesh.visible, false, `${phase}/${t}: left bracket hidden for right lamp`)
      assert.ok(!active.has('regL') && !active.has('regulatorBracketL'))
    } else {
      assert.equal(find(model, 'regL').mesh.visible, true, `${phase}/${t}: regulator visible beside left lamp`)
      assert.equal(find(model, 'regulatorBracketL').mesh.visible, true, `${phase}/${t}: bracket visible beside left lamp`)
      assert.ok(active.has('regL') && active.has('regulatorBracketL'), 'left support stays in the work context')
      for (const id of supportIds) assert.equal(treeValues(find(model, id).mesh), supportRest.get(id),
        `${phase}/${t}: ${id} remains in its assembled transform`)
    }
    return {
      lamp: values(lamp), fixing: values(fixing), shank: values(shank),
      wire: wireValues(lamp),
    }
  }

  const offStart = sample('off', offIndex, 0)
  const offScrewOut = sample('off', offIndex, .32)
  const offPullStart = sample('off', offIndex, .33)
  const offEnd = sample('off', offIndex, 1)
  const offReverse = sample('off', offIndex, .33)
  assert.deepEqual(offPullStart, offReverse, `${side}: arbitrary reverse seek is deterministic`)
  assert.deepEqual(offPullStart, sample('off', offIndex, .33), `${side}: repeated seek is deterministic`)
  assert.ok(new T.Vector3(...offScrewOut.lamp.position).distanceTo(home) < 1e-6,
    `${side}: fixing is withdrawn before lamp travel starts`)
  close(offScrewOut.fixing.quaternion[2], Math.sin(sign * 5 * Math.PI / 2), 1e-5)
  close(offEnd.lamp.position[2] - home.z, sign * 72 * mm, 1e-4)
  assert.notDeepEqual(offStart.wire, offEnd.wire, `${side}: lead path changes as it is pulled out`)

  const onStart = sample('on', onIndex, 0)
  assert.deepEqual(onStart, offEnd, `${side}: install starts at the fully removed pose`)
  const onLampSeated = sample('on', onIndex, .69)
  assert.ok(new T.Vector3(...onLampSeated.lamp.position).distanceTo(home) < 1e-6,
    `${side}: lamp is seated before fastener tightening`)
  assert.ok(Math.abs(onLampSeated.fixing.quaternion[2]) > .5,
    `${side}: fastener remains parked until the lamp is seated`)
  const onEnd = sample('on', onIndex, 1)
  assert.deepEqual(onEnd, offStart, `${side}: install returns to assembled lamp pose`)
  assert.deepEqual(onEnd, sample('on', onIndex, 1), `${side}: repeated endpoint seek is stable`)
}

process.stdout.write('PASS lamp motion: 10 s phases, R/L lamp and attached lead selection, left regulator support fixed, screw-before-lamp removal and lamp-before-screw installation, arbitrary seek\n')
