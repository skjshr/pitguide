import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as T from 'three'
import vehicle from '../vehicles/daytona-675r-2014/vehicle.json' with { type: 'json' }

const out = path.resolve('.local/vehicle/trim-motion')
mkdirSync(out, { recursive: true })
execFileSync(process.execPath, [
  'node_modules/esbuild/bin/esbuild', 'src/trim-motion.ts',
  '--bundle', '--format=esm', '--platform=node', `--outfile=${path.join(out, 'trim-motion.js')}`,
], { stdio: 'inherit' })
const { trimPose } = await import(pathToFileURL(path.join(out, 'trim-motion.js')))

const mm = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const project = ([x, h, d]) => new T.Vector3(
  (x - vehicle.registration.rear[0]) * mm,
  (vehicle.registration.rear[1] - h) * mm,
  d * mm,
)
const points = side => {
  const s = side === 'R' ? 1 : -1
  return {
    front: project([1044, 189, 96 * s]),
    rear: project([848, 233, 127 * s]),
  }
}
const apply = (point, side, n, on = false) => {
  const pose = trimPose(side, n, on)
  return point.clone().applyQuaternion(pose.rotation).add(pose.offset)
}
const near = (a, b, epsilon = 1e-7) => a.distanceTo(b) <= epsilon

for (const side of ['R', 'L']) {
  const { front, rear } = points(side)
  const homeFront = apply(front, side, 0)
  const homeRear = apply(rear, side, 0)
  assert.ok(near(homeFront, front), `${side}: installed front tongue must return home`)
  assert.ok(near(homeRear, rear), `${side}: installed panel must return home`)

  // The first removal stage pivots about the front tongue: raise the rear,
  // without starting rearward travel or moving the front engagement.
  const liftMid = apply(rear, side, 0.15)
  const liftEnd = apply(rear, side, 0.3)
  const offHold = apply(rear, side, 0.38)
  assert.ok(liftMid.y > homeRear.y, `${side}: rear edge did not rise first`)
  assert.ok(liftEnd.y > liftMid.y, `${side}: rear lift did not increase smoothly`)
  assert.ok(near(offHold, liftEnd), `${side}: removal should pause after lifting`)
  assert.ok(near(apply(front, side, 0.15), front), `${side}: front tongue moved during lift`)
  assert.ok(near(apply(front, side, 0.4), front), `${side}: front tongue moved before slide`)

  // The second removal stage holds the lift and slides the panel rearward.
  const slideMid = apply(rear, side, 0.7)
  const removed = apply(rear, side, 1)
  assert.ok(slideMid.x < liftEnd.x, `${side}: rearward slide did not start after lift`)
  assert.ok(removed.x < slideMid.x, `${side}: panel did not continue rearward`)
  assert.ok(Math.abs(slideMid.y - liftEnd.y) < 1e-6,
    `${side}: panel lowered before the forward installation phase`)

  // Installation uses the exact inverse absolute path: slide forward while
  // raised, then lower the rear only after the front tongue reaches home.
  const onSlideMid = apply(rear, side, 0.75, true)
  const onSlideEnd = apply(rear, side, 0.52, true)
  const onHold = apply(rear, side, 0.46, true)
  const onSeatMid = apply(rear, side, 0.2, true)
  const onInstalled = apply(rear, side, 0, true)
  assert.ok(onSlideMid.x > removed.x && onSlideEnd.x > onSlideMid.x,
    `${side}: installation did not slide forward first`)
  assert.ok(Math.abs(onSlideMid.y - removed.y) < 1e-6,
    `${side}: installation lowered before forward slide completed`)
  assert.ok(near(onHold, onSlideEnd), `${side}: installation should pause after insertion`)
  assert.ok(near(apply(front, side, 0.52, true), front),
    `${side}: front tongue is not seated before lowering`)
  assert.ok(onSeatMid.y < onSlideEnd.y && onInstalled.y < onSeatMid.y,
    `${side}: rear edge did not lower after insertion`)
  assert.ok(near(onInstalled, homeRear), `${side}: final installation is not at home`)

  // Check finite, normalized transforms over the full path and that both
  // sides use identical progress with mirrored lateral coordinates.
  for (const n of [0, 0.15, 0.3, 0.38, 0.42, 0.52, 0.75, 1]) {
    for (const on of [false, true]) {
      const { rotation, offset } = trimPose(side, n, on)
      assert.ok(Number.isFinite(rotation.length()) && Math.abs(rotation.length() - 1) < 1e-8,
        `${side}: non-normalized rotation at n=${n}, on=${on}`)
      assert.ok(offset.toArray().every(Number.isFinite), `${side}: invalid offset at n=${n}, on=${on}`)
    }
  }
}

// Both sides rise and travel in the same vehicle directions while remaining
// mirrored about the centre plane.
for (const n of [0.15, 0.3, 0.38, 0.42, 0.52, 0.7, 1]) {
  const r = apply(points('R').rear, 'R', n, false)
  const l = apply(points('L').rear, 'L', n, false)
  assert.ok(Math.abs(r.x - l.x) < 1e-6 && Math.abs(r.y - l.y) < 1e-6,
    `left/right motion differs at n=${n}`)
  assert.ok(Math.abs(r.z + l.z) < 1e-6, `left/right mirror was lost at n=${n}`)
}

assert.ok(near(apply(points('R').rear, 'R', -1), points('R').rear), 'n<0 must clamp to home')
assert.ok(near(apply(points('L').rear, 'L', 2), apply(points('L').rear, 'L', 1)), 'n>1 must clamp to removed')
assert.throws(() => trimPose('C', 0, false), /Invalid trim side/)
console.log('PASS trim motion: rear lift then rearward release; forward insertion, hold, then seating; R/L mirrored')
