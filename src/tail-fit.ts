import type { Point } from './types'

// Points on the right profile in registration units, before scaling to mm.
// x increases forward and h down. Only the exterior contours are constrained
// by the photograph. Widths, depths and all concealed interfaces are estimates.
export const capX = 178, capZ = 39
export const capHeight = (x:number, z:number) => {
 const d = Math.abs(z) / 58
 const ramp = Math.max(0, Math.min(1, (x-141-19*d*d)/9))
 return 111 + .147*(x-125) + 2.7*d*d + 6.2*ramp*ramp*(3-2*ramp)
}
export const topSeat = (s:number):Point => [capX, capHeight(capX,capZ)-1.2, s*capZ]
export const sideSeats = [[347,183,72],[225,143,67]] as const
// The forward side screw sits close to the curved inner flank. Keep a small
// relief on the hidden return so it cannot intrude into the estimated axial
// washer and shaft envelope. This is a model-fit clearance, not OEM geometry.
export const sideFrontRelief = { center: sideSeats[0], radius: 14, lift: 3.5 } as const
export const baseSeats = [[374,222,69],[232,164,62]] as const
export const locating = {
 rear:[176,145,37], middle:[262,182,72], front:[351,214,79],
} as const
export function onSide(p:readonly [number,number,number],s:number):Point {
 return [p[0],p[1],s*p[2]]
}
