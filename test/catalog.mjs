import assert from 'node:assert/strict'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { outputFiles } = await build({
  entryPoints: [resolve(project, 'src/catalog/vehicle.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
})
const { catalog, savedStepId, stepForSide } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)
const guides = catalog()
const byKey = new Map(guides.map(guide => [guide.key, guide]))
for(const phase of ['off','on']){
  const combined = byKey.get('indicator')[phase].find(s=>s.selectSide)
  for(const side of ['R','L']){
    const displayed = stepForSide(combined,side)
    const lamp = byKey.get('lamp')[phase].find(s=>s.side===side)
    assert.equal(displayed.id,combined.id)
    for(const field of ['title','loc','side','body','alert','check','note','tool','torque','ref']){
      assert.equal(displayed[field],lamp[field])
    }
  }
}

// Existing combined-course bookmarks and checkmarks must not leak into the
// standalone guide, even though both now read the same step records.
{
  const bundle = await build({entryPoints:[resolve(project,'src/progress.ts')],write:false,format:'esm'})
  const {progress} = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))
  const prior = {
    last:{guide:'all',phase:'off',step:'all-off-tail-08'},
    done:{'all/off/all-off-tail-08':true,'all/on/all-on-tail-08':true,'all/on/tail-on-tail-08':false},
    notes:{'tray/left':'A'},
  }
  let raw = JSON.stringify({version:1,vehicles:{bike:prior,spare:prior}})
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:()=>raw,setItem:(_,value)=>{raw=value},
  }})
  try {
    const saved = progress('bike',savedStepId)
    assert.equal(saved.last.step,'tail-off-tail-08')
    assert(saved.has('all/off/tail-off-tail-08'))
    assert(!saved.has('tail/off/tail-off-tail-08'))
    assert(!saved.has('all/on/tail-on-tail-08'))
    saved.mark('all/off/tail-off-tail-08',false)
    const reopened = progress('bike',savedStepId)
    assert(!reopened.has('all/off/tail-off-tail-08'))
    assert.equal(reopened.note('tray/left'),'A')
    assert.deepEqual(JSON.parse(raw).vehicles.spare,prior)
  } finally {
    if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor)
    else delete globalThis.localStorage
  }
}
const motions = steps => steps.map(step => `${step.motion}/${step.side}`)
const at = (steps, id) => steps.findIndex(step => step.id === id)

const side = byKey.get('side')
const join = side.on.find(step => step.id === 'fairing-join-two-on')
assert.equal(join.torque, '3 N·m')
assert.match(join.ref, /取扱説明書.*94/)
const infill = side.off.find(step => step.id === 'radiator-infill-locate')
assert.match(infill.ref, /純正部品図 13/)
assert.match(infill.body, /T3701170/)
const regulatorDisconnect = side.off.find(step => step.id === 'regulator-off-l')
assert.match(regulatorDisconnect.check, /マルチプラグ2個/)
assert.equal(regulatorDisconnect.partNo, undefined,
  'the catalogued regulator assembly number must not be presented as a multiplug part number')
assert.doesNotMatch([regulatorDisconnect.title, regulatorDisconnect.body, regulatorDisconnect.note].join(' '), /T1305123/)
assert.deepEqual(motions(side.off), [
  'seat/C', 'battery/C', 'trim/B', 'lift/B', 'rad/B', 'low/B', 'high/B', 'three/B', 'both/B', 'guard/B',
  'two/R', 'stud/R', 'hook/R', 'indicator/R', 'two/L', 'stud/L', 'hook/L', 'reg/L', 'indicator/L',
])
assert.deepEqual(motions(side.on), [
  'indicator/R', 'hookin/R', 'stud/R', 'three/R', 'two/R',
  'indicator/L', 'reg/L', 'hookin/L', 'stud/L', 'three/L', 'two/L',
  'both/B', 'guard/B', 'high/B', 'low/B', 'lift/B', 'trim/B', 'battery/C', 'seatback/C', 'final/B',
])

// Stable guide counts catch missing shared steps while allowing the deliberate
// side-guide expansion and per-side installation breakdown.
const expectedCounts = {
  side: [19, 20], nose: [26, 27], tail: [12, 12], screen: [2, 2], trim: [4, 5], rad: [7, 7],
  lamp: [2, 2], indicator: [20, 21], front: [4, 4], rear: [3, 4], chain: [3, 4], all: [36, 36],
}
assert.deepEqual(Object.fromEntries(guides.map(g => [g.key, [g.off.length, g.on.length]])), expectedCounts)

for (const key of ['nose','all']) {
  const {on}=byKey.get(key)
  assert.equal(on.at(-2).id,'nose-on-check')
  assert.equal(on.at(-1).id,'final')
  const power=on.findIndex(s=>s.id==='battery-on')
  assert.ok(power>=0 && power<on.length-2)
  assert.match(on.at(-2).check,/ヘッドライトとホーン/)
}

// Both guides must keep the same disconnect warnings and restoration checks.
for (const phase of ['off','on']) {
  const cockpit = key => byKey.get(key)[phase].filter(step =>
    ['mirror','glass','sensor','loomr','looml','nose','rubber','cockpit-check'].includes(step.motion)
  ).map(step => step.id)
  assert.deepEqual(cockpit('all'),cockpit('nose'))
  const tail = key => byKey.get(key)[phase].filter(s => s.motion.startsWith('tail-'))
  assert.deepEqual(tail('all'),tail('tail'))
  for(const step of tail('tail')){
    const legacy=step.id.replace(/^tail-/,'all-')
    assert.equal(savedStepId('all',phase,legacy),step.id)
    assert.equal(savedStepId('tail',phase,legacy),legacy)
  }
}

// The independent lamp course handles one turn-signal body per side. Keep the
// order and mounting cautions explicit so the two sides cannot collapse into
// an ambiguous combined action.
const lamp = byKey.get('lamp')
assert.deepEqual(lamp.off.map(step => step.id), ['lamp-off-r', 'lamp-off-l'])
assert.deepEqual(lamp.on.map(step => step.id), ['lamp-on-r', 'lamp-on-l'])
assert.deepEqual(motions(lamp.off), ['indy/R', 'indy/L'])
assert.deepEqual(motions(lamp.on), ['indy/R', 'indy/L'])
for (const [step, partNo] of [
  [lamp.off[0], 'T2701036'], [lamp.off[1], 'T2701037'],
  [lamp.on[0], 'T2701036'], [lamp.on[1], 'T2701037'],
]) {
  assert.equal(step.partNo, partNo)
  assert.match(`${step.body} ${step.check}`, /固定具1本/)
}
for (const step of lamp.on) {
  assert.equal(step.torque, '3 N·m')
  assert.match(step.check, /3 N·m/)
}
for (const step of [lamp.off[1], lamp.on[1]]) {
  assert.match(`${step.body} ${step.note}`, /レギュレーター.*共締め/)
}
const leftLampInstall = `${lamp.on[1].body} ${lamp.on[1].check} ${lamp.on[1].note}`
assert.match(leftLampInstall, /受け/)
assert.match(leftLampInstall, /座り|着座|収ま/)

// The standalone front-fender course must not imply a rideable state while
// the wheel/calipers are still removed by its documented fork-service setup.
const front = byKey.get('front')
assert.deepEqual(front.off.map(s => s.motion), ['fend-front-view', 'fend-hose', 'fend-front', 'fend-front'])
assert.deepEqual(front.on.map(s => s.motion), ['fend-front-hole', 'fend-front-hole', 'fend-front-hole', 'fend-hose'])
assert.match(front.off[1].note, /ABS.*停止/)
assert.match(front.off[1].body, /継手.*分解しない/)
assert.match(front.on.at(-1).check, /走行不可/)
assert.match(front.off.find(step => step.id === 'front-off-fend-front-view').note,
  /前輪とキャリパーを外した条件にできなければ中止/)
assert.match(front.on.find(step => step.id === 'front-on-fend-front-hole').note,
  /前輪・キャリパーの復旧.*走行しない/)
assert.match(front.on.find(step => step.id === 'front-on-fend-front-hole').check,
  /本ガイド完了だけでは走行不可/)

// Check the common order and multiplicity after each course is assembled.
for (const key of ['nose', 'all']) {
  const stages = ['mirror', 'glass', 'nose']
  for (const phase of ['off', 'on']) {
    const actual = byKey.get(key)[phase].map(s => s.motion).filter(m => stages.includes(m))
    assert.deepEqual(actual, phase === 'on' ? [...stages].reverse() : stages,
      `${key}/${phase}: mirror, screen and nose dependencies`)
  }
}

// The combined removal guide must disconnect each side's indicator only after
// that fairing has been released; neither connector may disappear in merging.
for (const key of ['nose', 'indicator', 'all']) {
  const steps = byKey.get(key).off
  const rIndicator = at(steps, 'indicator-off-r')
  const lFrame = at(steps, 'fairing-frame-two-off-l')
  const lReg = at(steps, 'regulator-off-l')
  const lIndicator = at(steps, 'indicator-off-l')
  assert.ok(rIndicator >= 0 && lFrame >= 0 && lReg >= 0 && lIndicator >= 0, `${key}: both indicator connectors retained`)
  assert.ok(at(steps, 'fairing-hook-off-r') < rIndicator, `${key}: right fairing releases before unplug`)
  assert.ok(lFrame < lReg && lReg < lIndicator, `${key}: left fairing releases before regulator and indicator plugs`)
  const shared = new Set(side.off.map(step => step.id))
  assert.deepEqual(steps.filter(step => shared.has(step.id)).map(step => step.id), side.off.map(step => step.id),
    `${key}: removal preserves the complete side-guide sequence and both sides`)
}

// Preserve the source order of left-side installation and leave the final
// inspection after guide-specific work, including passenger-seat refitting.
for (const key of ['side', 'nose', 'indicator', 'all']) {
  const steps = byKey.get(key).on
  const ordered = ['indicator-on-l', 'regulator-on-l', 'fairing-hookin-l', 'fairing-stud-on-l',
    'fairing-cockpit-three-on-l', 'fairing-frame-two-on-l']
  const positions = ordered.map(id => at(steps, id))
  assert.ok(positions.every(i => i >= 0), `${key}: left fairing installation steps retained`)
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `${key}: left fairing install order`)
  const align = steps[at(steps, 'fairing-hookin-l')]
  assert.match(align.body, /左カウルとレギュレーター本体を支え/, `${key}: support both parts even when resuming at alignment`)
  assert.match(align.note, /重さを配線にかけない.*ウインカーの配線に余裕.*挟まない/, `${key}: avoid strain and pinching`)
  if (['nose', 'indicator', 'all'].includes(key)) {
    const shared = new Set(side.on.map(step => step.id))
    assert.deepEqual(steps.filter(step => shared.has(step.id)).map(step => step.id), side.on.map(step => step.id),
      `${key}: installation preserves the complete side-guide sequence and both sides`)
  }
}
for (const key of ['tail', 'all']) {
  const steps = byKey.get(key).on
  const passengerSeat = steps.findIndex(step => step.id.endsWith('-tail-01'))
  const final = steps.findIndex(step => step.motion === 'final')
  assert.ok(passengerSeat >= 0 && final > passengerSeat, `${key}: final inspection follows passenger-seat refit`)
}

console.log(`PASS ${guides.length} catalog guides; side order, merge completeness, counts, and final checks`)
