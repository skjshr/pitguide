import * as T from 'three'
import vehicle from '../vehicles/daytona-675r-2014/vehicle.json'

export interface TrimPose {
  rotation: T.Quaternion
  offset: T.Vector3
}

// Workshop Manual 3856909 p.16.26 specifies lifting the panel rear before
// pulling rearwards. The pivot is the supplied projected front tongue. Its
// world-mm conversion uses vehicle registration, not raw projection pixels.
// Angle and travel remain schematic estimates, not factory dimensions.
const mm = vehicle.wheelbase / (vehicle.registration.front[0] - vehicle.registration.rear[0])
const frontPixel: Record<'R' | 'L', [number, number, number]> = {
  R: [1044, 189, 96],
  L: [1044, 189, -96],
}
const front = frontPixel.R.map((value, axis) => axis === 0
  ? (value - vehicle.registration.rear[0]) * mm
  : axis === 1
    ? (vehicle.registration.rear[1] - value) * mm
    : value * mm) as [number, number, number]
const FRONT_TONGUE: Record<'R' | 'L', [number, number, number]> = {
  R: front,
  L: [front[0], front[1], -front[2]],
}
const LIFT_RADIANS = 12 * Math.PI / 180
const REARWARD_MM = 80
const OFF_LIFT_COMPLETE = 0.3
const OFF_SLIDE_START = 0.42
const ON_SLIDE_COMPLETE = 0.52
const ON_LOWER_START = 0.4

function smooth(value: number, start: number, end: number): number {
  const t = T.MathUtils.clamp((value - start) / (end - start), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Absolute pose of one cockpit infill panel in registered model millimetres.
 * `n` is removal fraction: off moves 0 -> 1 and on moves 1 -> 0.
 *
 * Removal: first raise the rear around the front tongue, then translate rearward.
 * Installation has separate timing and a short hold: slide forward while
 * raised, hold for the locating tongue to seat, then lower the rear.
 */
export function trimPose(side: string, n: number, on: boolean): TrimPose {
  if (side !== 'R' && side !== 'L') throw new Error(`Invalid trim side: ${side}`)
  const removed = T.MathUtils.clamp(n, 0, 1)
  const pivot = new T.Vector3(...FRONT_TONGUE[side])
  // Projected profile is converted to a +Y-up frame. A negative Z rotation
  // raises points behind (smaller X than) the front tongue.
  const angle = -LIFT_RADIANS * smooth(removed, 0, on ? ON_LOWER_START : OFF_LIFT_COMPLETE)
  const rotation = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), angle)
  const rearward = REARWARD_MM * smooth(removed, on ? ON_SLIDE_COMPLETE : OFF_SLIDE_START, 1)
  const translation = new T.Vector3(-rearward, 0, 0)

  // For an absolute point P, P' = P * rotation + offset. This pivot correction
  // keeps the front locating tongue stationary during the initial lift and
  // avoids rotating the panel around the motorcycle origin.
  const offset = pivot.clone().sub(pivot.clone().applyQuaternion(rotation)).add(translation)
  return { rotation, offset }
}
