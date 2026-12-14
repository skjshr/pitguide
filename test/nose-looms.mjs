import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import * as T from 'three'

// CPU checks for the schematic nose loom: separate sensor/headlamp actions,
// wire endpoints and length, fixed retainer behavior, and reversible seeking.
// This tests model consistency only, not a measured motorcycle route.
const root = new URL('../', import.meta.url)
const out = new URL('../.local/qa/nose-looms/', import.meta.url)
await mkdir(out, { recursive: true })
const bundle = new URL('bundle.mjs', out)
await build({
  stdin: {
    contents: `
      export { noseLoom, nosePairStroke, setNoseLoom } from './src/nose-loom'
      export { pos } from './src/model'
      export { tieState, noseRetainer } from './src/nose-retainer'
      export { cockpitTravel, state } from './src/motion'
      export { catalog } from './src/catalog/vehicle'
    `,
    resolveDir: fileURLToPath(root), loader: 'ts',
  },
  bundle: true, platform: 'node', external: ['three', 'three/*'], format: 'esm',
  outfile: fileURLToPath(bundle),
})
const { noseLoom, nosePairStroke, setNoseLoom, pos, cockpitTravel, state, catalog } = await import(bundle)

const eps = 1e-5
// Check the pause between unplugged support and final removal, as well
// as the separate line-up pause before refitting. No cross-axis motion
// is allowed during the part of the stroke where the pins are seated.
const guide = catalog().find(g=>g.key==='nose')
for (const phase of ['off','on']) {
  const list = guide[phase], index = list.findIndex(s=>s.motion==='rubber')
  const at = t => cockpitTravel(state(list,phase,index,t).amount('rubber'))
  const gap = at(.5)
  assert(gap.x>0 && gap.y===0 && gap.z===0)
  assert(gap.distanceTo(at(.53))<eps)
  const frames = Array.from({length:101},(_,i)=>at(i/100))
  if(phase==='on')frames.reverse()
  assert(frames[0].length()<eps && frames.at(-1).x>gap.x)
  for(const [i,p] of frames.entries()) {
    assert(p.z===0 && (!i || p.x+eps>=frames[i-1].x))
    if(p.x<=gap.x)assert.equal(Math.abs(p.y),0)
  }
  assert(at(.5).distanceTo(gap)<eps)
}
// Check the actual per-screw pose on both sides of the hand-to-tool transition.
// Both screws must be started before either is brought fully home.
for(const phase of ['off','on']){
  const list=guide[phase], index=list.findIndex(s=>s.motion==='nose')
  const bolts=t=>{
    const r=state(list,phase,index,t)
    assert.equal(r.list.length,2)
    return r.list.map(a=>r.bolt(a))
  }
  const distance=t=>bolts(t).map(b=>Number(b.n.toFixed(5)))
  if(phase==='on'){
    assert.deepEqual(distance(0),[1,1])
    assert.deepEqual(distance(.25),[.12,1])
    assert.deepEqual(distance(.49),[.12,.12])
    assert.deepEqual(distance(.5),[.12,.12])
    assert.deepEqual(distance(.72),[.12,0])
    assert.deepEqual(distance(1),[0,0])
    assert(bolts(.14)[0].hand && bolts(.39)[1].hand)
    assert(!bolts(.60)[1].hand && !bolts(.85)[0].hand)
  }else{
    assert.deepEqual(distance(0),[0,0])
    assert.deepEqual(distance(.5),[1,0])
    assert.deepEqual(distance(1),[1,1])
  }
  let last=distance(0)
  for(let i=1;i<=200;i++){
    const now=distance(i/200)
    for(const j of [0,1]){
      const shift=(now[j]-last[j])*(phase==='on'?-1:1)
      assert(shift>=0 && shift<.08,phase+' screw travel should be continuous and one-way')
    }
    last=now
  }
}

const {tieState,noseRetainer}=await import(bundle)
for(const side of [-1,1]){
  const {root:clip,pose}=noseRetainer(new T.Vector3(),new T.Vector3(1,.1,0),side)
  const band=clip.getObjectByName('nose-loom-strap')
  const latch=clip.getObjectByName('nose-loom-strap-latch')
  const points=band.geometry.getAttribute('position')
  const p=i=>new T.Vector3().fromBufferAttribute(points,i)
  for(const [step,on] of [['loomr',false],['looml',false],['looml',true]]){
    for(let i=0;i<=100;i++){
      const {open,release}=tieState(step,on,i/100,side)
      if(release>0)assert.equal(open,1,'free the tie before moving the harness')
      pose(open)
      assert.equal(band.visible,open<1)
      assert.equal(latch.visible,band.visible)
      let length=0
      for(let j=2;j<points.count;j+=2)length+=p(j).distanceTo(p(j-2))
      assert(Math.abs(length-2*Math.PI*3.87)<.05,'tie must unwrap rather than stretch')
      assert(p(0).lerp(p(1),.5).distanceTo(latch.position)<eps)
    }
  }
  assert.deepEqual(tieState('loomr',false,1,side),tieState('looml',false,0,side))
  assert.deepEqual(tieState('looml',false,1,side),tieState('looml',true,0,side))
  assert.deepEqual(tieState('looml',true,1,side),{open:0,release:0})
}
const right = noseLoom(1, pos)
const left = noseLoom(-1, pos)
const rightData = right.userData.noseLoom
const leftData = left.userData.noseLoom
assert(rightData && leftData, 'both sides expose the real loom mesh data')
assert.equal(rightData.plugs.length, 2, 'MAP and headlamp connections are modeled once on the illustrated side')
assert.equal(leftData.plugs.length, 0, 'left side does not duplicate the two shared electrical plugs')
assert(right.getObjectByName('nose-loom-estimated-retainer'), 'right retaining point exists')
assert(left.getObjectByName('nose-loom-estimated-retainer'), 'left retaining point exists')
assert(left.getObjectByName('horn-lead-schematic'), 'left horn lead exists')

const pairDefs = [
  { index: 0, id: 'map-sensor-pair-estimate', plugLead: 'map-plug-lead-schematic', socketLead: 'map-socket-lead-schematic' },
  { index: 1, id: 'headlamp-pair-estimate', plugLead: 'lamp-plug-lead-schematic', socketLead: 'lamp-socket-lead-schematic' },
]
const pairMeshes = pairDefs.map(pair => {
  const joint = right.getObjectByName(pair.id)
  const plugLead = right.getObjectByName(pair.plugLead)
  const socketLead = right.getObjectByName(pair.socketLead)
  assert(joint && plugLead && socketLead, `${pair.id}: connector and both wire sides exist`)
  return { ...pair, joint, plug: joint.getObjectByName('plug'), socket: joint.getObjectByName('socket'), plugLead, socketLead }
})
const pathOf = mesh => mesh.geometry.parameters.path
const endPoint = (mesh, u) => pathOf(mesh).getPoint(u)
const length28 = mesh => pathOf(mesh).getLengths(28)[28]
const bootTip = (half, z) => half.localToWorld(new T.Vector3(0, 0, z))
const update = (group, sign, detached, on, t) => {
  setNoseLoom(group, sign, 0, detached, { on, t })
  group.updateMatrixWorld(true)
}

// Establish the animated t=0 curves before taking the baseline; sensor leads
// are rebuilt into their controlled-slack shape on the first update.
update(right, 1, 0, false, 0)
const rest = new Map(pairMeshes.map(pair => [pair.id, {
  plug: pair.plug.getWorldPosition(new T.Vector3()),
  socket: pair.socket.getWorldPosition(new T.Vector3()),
  plugFarEnd: endPoint(pair.plugLead, 1).clone(),
  socketFarEnd: endPoint(pair.socketLead, 0).clone(),
  plugLength: length28(pair.plugLead),
  socketLength: length28(pair.socketLead),
}]))

function assertWireMates(label) {
  right.updateMatrixWorld(true)
  for (const pair of pairMeshes) {
    const plugTipPosition = bootTip(pair.plug, 20.43)
    const socketTipPosition = bootTip(pair.socket, -20.43)
    const plugStart = endPoint(pair.plugLead, 0)
    const socketEnd = endPoint(pair.socketLead, 1)
    assert(plugStart.distanceTo(plugTipPosition) < 4.5,
      `${label}/${pair.id}: moving wire stays at its connector boot (gap ${plugStart.distanceTo(plugTipPosition).toFixed(3)} mm)`)
    assert(socketEnd.distanceTo(socketTipPosition) < 4.5,
      `${label}/${pair.id}: fixed wire stays at its socket boot (gap ${socketEnd.distanceTo(socketTipPosition).toFixed(3)} mm)`)
    const baseline = rest.get(pair.id)
    assert(endPoint(pair.plugLead, 1).distanceTo(baseline.plugFarEnd) < eps,
      `${label}/${pair.id}: far end of moving lead remains fixed`)
    assert(endPoint(pair.socketLead, 0).distanceTo(baseline.socketFarEnd) < eps,
      `${label}/${pair.id}: far end of fixed lead remains fixed`)
    assert(Math.abs(length28(pair.plugLead) - baseline.plugLength) < .3,
      `${label}/${pair.id}: moving lead length remains stable`)
    assert(Math.abs(length28(pair.socketLead) - baseline.socketLength) < eps,
      `${label}/${pair.id}: fixed lead length remains unchanged`)
  }
}

function snapshot(group) {
  group.updateMatrixWorld(true)
  return {
    plugs: (group.userData.noseLoom.plugs).map(({ plug, lock }) => [
      plug.position.toArray(), lock.position.toArray(), !!plug.userData.disconnected,
    ]),
    routes: group.userData.noseLoom.routes.map(route => ({
      name: route.mesh.name,
      vertices: route.mesh.geometry.getAttribute('position').array.slice(),
      length: length28(route.mesh),
    })),
    retainer: group.getObjectByName('nose-loom-estimated-retainer').position.toArray(),
  }
}

// Separate actions must never withdraw both plugs in the same interval.
for (const on of [false, true]) {
  let previous = [null, null]
  for (let i = 0; i <= 1000; i++) {
    const t = i / 1000
    const gaps = pairDefs.map(pair => nosePairStroke(on, t, pair.index).gap)
    if (previous[0]) {
      const moving = gaps.map((gap, n) => Math.abs(gap - previous[0][n]) > 1e-8)
      assert(!(moving[0] && moving[1]), `${on ? 'on' : 'off'} t=${t}: MAP and headlamp do not move in parallel`)
    }
    previous = [gaps]
    update(right, 1, 0, on, t)
    for (const pair of pairMeshes) {
      const expected = 13 * (pos(1, 0, 0).distanceTo(pos(0, 0, 0))) * gaps[pair.index]
      assert(Math.abs(pair.plug.position.z - expected) < 1e-8,
        `${on ? 'on' : 'off'} ${pair.id}: connector travel follows only its own stroke`)
      assert.equal(!!pair.plug.userData.disconnected, gaps[pair.index] > .5,
        `${pair.id}: disconnected state follows its own separation`)
    }
    assertWireMates(`${on ? 'on' : 'off'} t=${t}`)
  }
}

// The frame retainer stays fixed. Its tied trunk point leaves during removal
// and returns after installation, matching the release/retie operation.
for (const [group, sign, data, label] of [[right, 1, rightData, 'right'], [left, -1, leftData, 'left']]) {
  const clip = group.getObjectByName('nose-loom-estimated-retainer')
  const trunk = data.routes.find(route => route.mesh.name === 'nose-loom-trunk')
  assert(trunk, `${label}: trunk route exists`)
  const nearClip = () => pathOf(trunk.mesh).getPoint(.2).distanceTo(clip.position)
  update(group, sign, 0, false, 0)
  const seatedDistance = nearClip()
  assert(seatedDistance < 2.5, `${label}: trunk starts at the retainer (${seatedDistance.toFixed(2)} mm)`)
  const clipRest = clip.position.clone()
  const fixedEnds = [pathOf(trunk.mesh).getPoint(0).clone(), pathOf(trunk.mesh).getPoint(1).clone()]
  update(group, sign, 1, false, 1)
  assert(clip.position.distanceTo(clipRest) < eps, `${label}: frame retainer itself stays fixed`)
  const releasedDistance = nearClip()
  assert(releasedDistance > 20, `${label}: trunk releases from retainer during removal (${releasedDistance.toFixed(2)} mm)`)
  for (const [end, expected] of fixedEnds.entries()) {
    const actual = pathOf(trunk.mesh).getPoint(end)
    assert(actual.distanceTo(expected) < eps, `${label}: trunk endpoint ${end} remains attached during release`)
    assert([actual.x, actual.y, actual.z].every(Number.isFinite), `${label}: trunk endpoint ${end} is finite`)
  }
  update(group, sign, 0, true, 1)
  assert(clip.position.distanceTo(clipRest) < eps, `${label}: retainer remains fixed during installation`)
  const returnedDistance = nearClip()
  assert(returnedDistance < 2.5, `${label}: trunk returns to retainer after installation (${returnedDistance.toFixed(2)} mm)`)
  update(group, sign, 1, false, 1)
  const released = pathOf(trunk.mesh).getPoint(.2).clone()
  update(group, sign, 0, true, 1)
  update(group, sign, 1, false, 1)
  assert(pathOf(trunk.mesh).getPoint(.2).distanceTo(released) < eps, `${label}: reverse seek reproduces released route`)
}

// Arbitrary forward/backward seeks must reproduce both connector state and
// wire geometry exactly; repeating the same seek must be idempotent.
for (const on of [false, true]) {
  const times = on ? [.81, .62, .24, .9, .43, .24] : [.71, .31, .88, .18, .71, .18]
  const expected = new Map()
  for (const t of times) {
    update(right, 1, .7, on, t)
    assertWireMates(`${on ? 'on' : 'off'} seek ${t}`)
    const now = snapshot(right)
    const key = `${on}:${t}`
    if (expected.has(key)) assert.deepEqual(now, expected.get(key), `${key}: seeking back restores identical geometry`)
    else expected.set(key, now)
  }
  update(right, 1, .7, on, times[1])
  assert.deepEqual(snapshot(right), expected.get(`${on}:${times[1]}`), `${on ? 'on' : 'off'}: repeated seek is deterministic`)
}

// Left-side harness flex uses the same clip-relative check; the horn route is
// schematic and its ends remain attached while the span flexes.
const leftRetainer = left.getObjectByName('nose-loom-estimated-retainer')
const horn = left.getObjectByName('horn-lead-schematic')
assert(horn, 'horn lead mesh exists')
update(left, -1, 0, false, 0)
const hornPath = () => pathOf(horn)
const hornStart = hornPath().getPoint(0).clone()
const hornEnd = hornPath().getPoint(1).clone()
const hornLength = hornPath().getLengths(28)[28]
left.updateMatrixWorld(true)
const leftClipHome = leftRetainer.position.clone()
update(left, -1, 0, false, 0)
assert(hornPath().getPoint(0).distanceTo(hornStart) < eps, 'horn lead trunk-side end remains attached')
assert(hornPath().getPoint(1).distanceTo(hornEnd) < eps, 'horn lead branch end remains attached')
assert(Math.abs(hornPath().getLengths(28)[28] - hornLength) < .3, 'horn lead length stays stable while seated')
update(left, -1, 1, false, 1)
assert(leftRetainer.position.distanceTo(leftClipHome) < eps, 'left retainer remains stationary')
assert(hornPath().getPoint(0).distanceTo(hornStart) > eps, 'left horn lead flexes with the detached trunk')
assert(hornPath().getPoint(1).distanceTo(hornEnd) < eps, 'left horn lead stays connected at its far end')
assert(Number.isFinite(hornPath().getLength()), 'left horn route remains finite')

console.log('PASS nose loom: plugs separate sequentially, connector leads stay attached, both fixed retainers release/return, seeking is reversible')
