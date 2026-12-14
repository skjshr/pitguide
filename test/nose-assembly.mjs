import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import * as T from 'three'

// CPU regression for the modeled headlamp/cockpit locating system. The
// service manual establishes four locators and their forward release, but
// not their exact bore coordinates, shape, or clearance.
const root = new URL('../', import.meta.url)
const out = new URL('../.local/qa/nose-assembly/', import.meta.url)
await mkdir(out, { recursive: true })
const bundlePath = new URL('bundle.mjs', out)
await build({
  stdin: {
    contents: `
      export { headlampBack, lampSeats } from './src/headlamp-back'
      export { pos, delta, mm } from './src/model'
      export { guides } from './src/catalog/side'
      export { state, pose, cockpitTravel } from './src/motion'
    `,
    resolveDir: fileURLToPath(root), loader: 'ts',
  },
  bundle: true, platform: 'node', external: ['three', 'three/*'], format: 'esm',
  outfile: fileURLToPath(bundlePath),
})
const { headlampBack, lampSeats, pos, mm, guides, state, pose, cockpitTravel } =
  await import(bundlePath)

const guide = guides.find(g => g.key === 'nose')
assert(guide, 'nose service guide exists')
const offIndex = guide.off.findIndex(step => step.motion === 'rubber')
const onIndex = guide.on.findIndex(step => step.motion === 'rubber')
assert(offIndex >= 0 && onIndex >= 0, 'both phases include the locator-release step')

const rearLamp = headlampBack(pos)
assert.equal(lampSeats.length, 4, 'two projected locators per side, four total')
assert.equal(new Set(lampSeats.map(p => `${p.index}:${p.sign}`)).size, 4, 'four distinct locator centers')
assert.deepEqual(new Set(lampSeats.map(p => p.sign)), new Set([-1, 1]), 'both sides represented')
for (const index of [0, 1]) {
  const r = lampSeats.find(p => p.index === index && p.sign === 1)
  const l = lampSeats.find(p => p.index === index && p.sign === -1)
  assert(r && l, `locator ${index} exists on both sides`)
  assert.equal(r.x, l.x)
  assert.equal(r.h, l.h)
  assert.equal(r.d, -l.d, 'paired estimated points are mirrored across the centerline')
}

const named = (group, prefix) => group.getObjectByName(prefix)
assert(named(rearLamp.housing, 'lamp rear casing moulding'), 'real lamp rear housing geometry exists')
assert(named(rearLamp.posts, 'lamp locating projections pin'), 'four locating projections are generated')
assert(named(rearLamp.seats, 'subframe holes receiver'), 'receiver/grommet geometry exists')
assert(named(rearLamp.frame, 'front intake stay casting'), 'fixed support frame geometry exists')

const ray = (object, origin, direction, far = 80 * mm) => {
  object.updateMatrixWorld(true)
  return new T.Raycaster(origin, direction, 0, far).intersectObject(object, true)
}
const plusX = new T.Vector3(1, 0, 0)
for (const p of lampSeats) {
  const center = pos(p.x, p.h, p.d)
  const along = center.clone().addScaledVector(plusX, -14 * mm)
  assert(ray(rearLamp.posts, along, plusX).length > 0,
    `projection reaches the receiver axis at ${p.index}/${p.sign}`)

  // The centerline remains open through the receiver; points on its annulus
  // contact the modeled seat. This is a shape-consistency check, not a fit
  // tolerance or a claim about the physical grommet dimensions.
  assert.equal(ray(rearLamp.seats, along, plusX).length, 0,
    `receiver center is open at ${p.index}/${p.sign}`)
  const annulusRadius = 4.6 * mm // estimated aperture from headlamp-back.json
  const seatRadius = 6.3 * mm
  let seatHits = 0
  let supportHits = 0
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6
    const sample = along.clone().add(new T.Vector3(0, Math.cos(a) * seatRadius, Math.sin(a) * seatRadius))
    if (ray(rearLamp.seats, sample, plusX).length) seatHits++
    const supportSample = along.clone().add(new T.Vector3(0, Math.cos(a) * 9 * mm, Math.sin(a) * 9 * mm))
    if (ray(rearLamp.frame, supportSample, plusX).length) supportHits++
  }
  assert.equal(seatHits, 12, `receiver annulus is continuous around locator ${p.index}/${p.sign}`)
  assert.equal(supportHits, 12, `fixed support ring surrounds locator ${p.index}/${p.sign}`)

  // Compare actual generated projection vertices at the seat plane against
  // the modeled aperture. A broad positive radial margin catches gross
  // overlap without presenting the estimate as an OEM clearance.
  const projection = named(rearLamp.posts, 'lamp locating projections pin')
  const points = projection.geometry.getAttribute('position')
  let maxRadius = 0
  for (let i = 0; i < points.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(points, i)
    if (Math.abs(v.x - center.x) > 8 * mm) continue
    const radius = Math.hypot(v.y - center.y, v.z - center.z)
    if (radius < 14 * mm) maxRadius = Math.max(maxRadius, radius)
  }
  assert(maxRadius > 0 && maxRadius < annulusRadius - .25 * mm,
    `modeled projection fits inside its estimated aperture (${p.index}/${p.sign}; radial margin ${(annulusRadius - maxRadius).toFixed(2)} mm)`)
}

// The main lamp shell and projections are one moving cowl assembly. The stay,
// seats and mirror pads remain on the frame while the four locators withdraw.
const all = [
  ['lampBack', 'nose', rearLamp.housing], ['lampPins', 'nose', rearLamp.posts],
  ['frontMask', 'nose', new T.Group()], ['noseStay', 'frame', rearLamp.frame],
  ['lampSeats', 'frame', rearLamp.seats], ['mirrorPads', 'frame', rearLamp.rubbers],
]
const pieces = all.map(([id, group, mesh]) => ({ id, group, mesh, home: new T.Vector3() }))
const model = { pieces, tools: new Map() }
const position = id => pieces.find(p => p.id === id).mesh.position.clone()
const stable = ['noseStay', 'lampSeats', 'mirrorPads'].map(position)
const sample = (phase, index, t) => {
  const r = state(guide[phase], phase, index, t)
  const amount = r.amount('rubber')
  pose(model, r, 'work', 'nose')
  const expected = cockpitTravel(amount)
  for (const id of ['lampBack', 'lampPins', 'frontMask']) {
    assert(position(id).distanceTo(expected) < 1e-6, `${phase} ${t}: ${id} follows the shared cowl stroke`)
  }
  for (let i = 0; i < stable.length; i++) {
    assert(position(['noseStay', 'lampSeats', 'mirrorPads'][i]).distanceTo(stable[i]) < 1e-6,
      `${phase} ${t}: frame support remains fixed`)
  }
  return { amount, expected }
}

for (const phase of ['off', 'on']) {
  const index = phase === 'off' ? offIndex : onIndex
  const frames = Array.from({ length: 101 }, (_, i) => sample(phase, index, i / 100))
  if (phase === 'off') {
    assert(frames[0].expected.length() < 1e-6, 'removal starts at the seated position')
    assert(frames.at(-1).expected.x > 0, 'removal ends forward of the fixed receivers')
    for (let i = 1; i < frames.length; i++) {
      assert(frames[i].expected.x >= frames[i - 1].expected.x - 1e-6, 'removal stroke is forward and monotone')
      assert(frames[i].expected.y >= frames[i - 1].expected.y - 1e-6, 'carry-height offset is monotone after axial release')
      if (frames[i].amount < .32) assert(Math.abs(frames[i].expected.y) < 1e-6,
        'cowl remains level through the initial axial clearance')
    }
    const axialClear = frames.find(f => f.amount >= .32)
    assert(axialClear && axialClear.expected.x > (1057 - 1040 + 4) * mm,
      'initial straight pull exceeds the estimated engagement depth before height change')
  } else {
    assert(frames[0].amount === 1, 'installation starts with locators withdrawn')
    assert(frames.at(-1).amount === 0, 'installation ends seated')
    for (let i = 1; i < frames.length; i++) {
      assert(frames[i].expected.x <= frames[i - 1].expected.x + 1e-6, 'installation reverses the axial stroke')
      assert(frames[i].expected.y <= frames[i - 1].expected.y + 1e-6, 'installation returns the carry-height offset')
    }
  }
}

console.log('PASS nose assembly: four estimated locating projections/seats, open receiver centers, annular support, clear modeled radial margin, shared cowl motion, fixed frame parts, and reversible axial-first sequence. Geometry is an estimate; this does not validate OEM dimensions or physical fit.')

// The combined course visits the back of the bike with the entire cockpit
// already off. Use lightweight scene nodes to isolate the actual pose logic
// from camera culling, clipping and transparency. This is not a fit test.
const combined = guides.find(g => g.key === 'all')
const groups = {
  tail: ['seat','passenger','tailTopC','tailR','tailL','tailBaseC'],
  frame: ['tailLens','tailLamp','rearSignalR','rearSignalL','noseStay','lampSeats'],
  screen: ['mirrorR','mirrorL','screenC'],
  nose: ['frontMask','lampBack','lampPins','noseWingL','noseWingR'],
  indicator: ['blinkerR','blinkerL'],
}
const nodes = Object.entries(groups).flatMap(([group,names])=>names.map(id=>({
  id, group, mesh:new T.Group(), home:new T.Vector3(),
})))
const fixture = {pieces:nodes,tools:new Map()}
const at = (phase,i,t)=>{
  const r=state(combined[phase],phase,i,t)
  pose(fixture,r,'work','all')
  return Object.fromEntries(nodes.map(({id,mesh})=>{
    const transform=[...mesh.position.toArray(),...mesh.quaternion.toArray()]
    assert(transform.every(Number.isFinite),id+' has a finite transform')
    return [id,mesh.visible ? transform : null]
  }))
}
for(const phase of ['off','on']){
  const steps=combined[phase]
  const samples=[]
  for(const [i,step] of steps.entries()){
    for(const t of [0,.5,1]){
      const snapshot=at(phase,i,t)
      assert(snapshot.noseStay && snapshot.lampSeats,'the receiver stays on the frame')
      if(step.motion.startsWith('tail-') && !['tail-01','tail-02'].includes(step.motion)){
        for(const id of [...groups.nose,...groups.screen,...groups.indicator]){
          assert.equal(snapshot[id],null,phase+'/'+step.id+': unexpected '+id)
        }
      }
      if(step.motion==='rubber'){
        assert(snapshot.tailR && snapshot.tailL && snapshot.tailTopC && snapshot.tailBaseC)
        assert(!snapshot.seat && !snapshot.passenger)
        assert.deepEqual(snapshot.lampBack,snapshot.frontMask)
      }
      const previous=samples.at(-1)?.snapshot
      if(previous)for(const {id} of nodes){
        if(phase==='off' && !previous[id])assert.equal(snapshot[id],null,id+' reappeared at '+step.id)
        if(phase==='on' && previous[id])assert(snapshot[id],id+' vanished at '+step.id)
      }
      samples.push({i,t,snapshot})
    }
  }
  for(const {i,t,snapshot} of samples.reverse()){
    assert.deepEqual(at(phase,i,t),snapshot,phase+'/'+steps[i].id+' is seek-dependent')
  }
}
console.log('PASS combined guide: staged visibility, fixed stay and reverse seeks across both phases')
