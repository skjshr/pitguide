import chain from '../vehicles/daytona-675r-2014/chain-guard.json'
import { baseSeats, sideSeats, topSeat, onSide, locating } from './tail-fit'
import guard from '../vehicles/daytona-675r-2014/front-guard.json'
import type { Anchor } from './catalog/vehicle'
import type { Point, Side } from './types'
import hugger from '../vehicles/daytona-675r-2014/hugger.json'

/** Close-up camera definition compatible with motion.ts's focus table. */
export interface Shot {
  center: Point
  dir: Point
  span: number
}

/**
 * A detached-part transform. offset and pivot use the existing handbook
 * coordinates consumed by model.delta/pos: (forward, height, rider-right).
 * The two rotations share the front lug as pivot and are given in radians.
 * All path lengths and pivot positions are schematic visual estimates.
 */
export interface ExteriorTransform {
  offset: Point
  pivot?: Point
  pitch?: number
  yaw?: number
}

const anchor = (
  motion: string,
  side: Side,
  label: string,
  position: Point,
  axis: Point,
  kind: Anchor['kind'],
): Anchor => ({
  key: `ex-${motion}-${side}-${exteriorAnchors.filter(a => a.motion === motion && a.side === side).length}`,
  motion,
  side,
  label,
  position,
  axis,
  kind,
})

/**
 * A `point` is a locating tongue, lug, slot or latch reference only. It does
 * not represent a screw/rivet and must not produce a driver or fastener mesh.
 * Its coordinates indicate the schematic engagement area, not a dimensioned
 * factory feature.
 */
export const exteriorAnchors: Anchor[] = []

function add(motion: string, side: Side, label: string, p: Point, kind: Anchor['kind'], axis: Point = [0, 1, 0]) {
  exteriorAnchors.push(anchor(motion, side, label, p, axis, kind))
}

// Normal to the estimated root section used in canopy.ts, pointing into the
// cockpit. Shared references keep the studs and nuts on the same backing pad.
export function mirrorMount(sign:number){
  const c=1/Math.hypot(1,.57)
  const axis:Point=[0,-.57*c,-sign*c]
  function seat(dx:number,dh:number):Point{
    return [1070+dx,135+dh-4*axis[1],(84+dh*.57)*sign+4*axis[2]]
  }
  return {axis,center:seat(0,0),front:seat(6,4),rear:seat(-6,-4)}
}

// Workshop manual 16.30: two mirror nuts on each side and two screen fixings per side.
// Their coordinates are schematic. The source confirms counts, not locations.
for (const [side, sign] of [['R', 1], ['L', -1]] as const) {
  // Manual 16.31 confirms one rear fixing per side, not its coordinates.
  // This estimated point is fitted to the current nose-wing seam surface;
  // it is not a measured bore or a verified OEM bracket location.
  add('nose', side, '後端・フレーム接合部（位置推定）', [896.972, 249.314, 145.25 * sign], 'screw', [0, 0, sign])
  const foot=mirrorMount(sign)
  add('mirror', side, '前側ナット', foot.front, 'nut', foot.axis)
  add('mirror', side, '後側ナット', foot.rear, 'nut', foot.axis)
  add('glass', side, 'スクリーン固定・内側', [957, 102, sign * 112], 'screw')
  add('glass', side, 'スクリーン固定・外側', [1093, 150, sign * 86], 'screw')
}

// Both fasteners belong to the left-hand part. Facing is independent
// of vehicle side. Which face is used on the actual bike needs inspection.
for(const mount of chain.mounts){
  add('fend-chain','L',mount.label,mount.center as Point,'screw',mount.axis as Point)
}

// Three screws in the workshop diagram. These estimated seats follow
// the loose part. The outlying tab's handedness is not verified on a bike.
for(const mount of hugger.mounts){
  add('fend-rear',mount.side as Side,mount.label,mount.center as Point,'screw')
}
for(const [s,side] of [[1,'R'],[-1,'L']] as const){
  for(const {label,point:[x,h,z]} of guard.fixings)add('fend-front',side,label,[x,h,z*s],'screw',[0,0,s])
}

// Rear bodywork counts and engagements follow Service Manual 16.19, 16.21–16.23.
add('tail-01', 'C', '後席前端の位置決め舌', [311, 145, 0], 'point')
add('tail-01', 'C', '後席後端のロック部', [172, 121, 0], 'point')

for (let i = 0; i < 4; i++) {
  const side: Side = i < 2 ? 'R' : 'L'
  const sign = side === 'R' ? 1 : -1
  add('tail-03', side, `ウインカーステー固定 ${i % 2 + 1}`, [235 + (i % 2) * 46, 189, sign * 62], 'screw')
}
for (const [i, p] of [[0, topSeat(1)], [1, topSeat(-1)]] as const) {
  add('tail-04', 'C', `テール上側パネル固定 ${i + 1}`, p as Point, 'screw')
}
for (const [side, sign] of [['R', 1], ['L', -1]] as const) {
  add('tail-05', side, 'テール側面パネル固定・前', onSide(sideSeats[0],sign), 'screw')
  add('tail-05', side, 'テール側面パネル固定・後', onSide(sideSeats[1],sign), 'screw')
  if(side==='L'){
    add('tail-07', side, '左後ろのツメ', onSide(locating.rear,sign), 'point', [-1,0,0])
    add('tail-07', side, '左中央のツメ', onSide(locating.middle,sign), 'point', [0,1,0])
  }
  add('tail-07', side, (side==='R'?'右':'左')+'前のツメ', onSide(locating.front,sign), 'point', [-.24,0,sign])
  add('tail-09', side, '下側パネル固定・前', onSide(baseSeats[0],sign), 'screw')
  add('tail-09', side, '下側パネル固定・後', onSide(baseSeats[1],sign), 'screw')
}
add('tail-06', 'R', '右後ろのツメ', onSide(locating.rear,1), 'point', [-1,0,0])
add('tail-06', 'R', '右中央のツメ', onSide(locating.middle,1), 'point', [0,1,0])
add('tail-08', 'L', 'アウター端の受け', [263, 169, -60], 'point')
add('tail-08', 'L', 'インナー先端とレバーの溝', [246, 169, -60], 'point')
add('tail-10', 'C', 'テールランプの多極コネクター', [248, 121, 0], 'coupler')
add('tail-02', 'C', 'リアウインカーの多極コネクター', [267, 160, 0], 'coupler')

/** Tight views for the non-side procedures, in the same project coordinate system. */
export const exteriorShots: Record<string, Shot> = {
  sensor:{center:[1110,234,33],dir:[.13,.68,1],span:113},
  loomr:{center:[1010,253,81],dir:[-.6,1,.24],span:132},
  looml:{center:[1010,253,81],dir:[-.6,1,.24],span:132},
  nose:{center:[913,245,0],dir:[-.69,.7,1],span:510},
  rubber:{center:[1142,229,0],dir:[.37,.25,1],span:696},
  'chain-check':{center:[377,454,78],dir:[.22,.48,1],span:490},
  'fend-chain':{center:[349,439,75],dir:[-.34,.4,1],span:480},
  'fend-chain-hole':{center:[349,439,75],dir:[-.34,.4,1],span:480},
  'fend-rear':{center:[420,373,0],dir:[.42,1,-.43],span:345},
  'fend-front':{center:[1141,413,0],dir:[.59,.33,1],span:508},
  'fend-front-hole':{center:[1141,413,0],dir:[.59,.33,1],span:508},
  'fend-hose':{center:[992,381,0],dir:[-1,.64,.25],span:410},
  mirror: { center: [1036, 72, 0], dir: [0.87, 0.32, 1], span: 540 },
  glass: { center: [996, 101, 0], dir: [0.35, 0.32, 1], span: 494 },
  'tail-01': { center: [246, 146, 0], dir: [-0.66, 0.34, 1], span: 370 },
  'tail-02': { center: [267, 160, 0], dir: [-0.62, 0.34, 1], span: 310 },
  'tail-03': { center: [260, 184, 0], dir: [-0.46, 0.55, 1], span: 425 },
  'tail-04': { center: [190, 122, 0], dir: [-.3, 1, .32], span: 292 },
  'tail-05': { center: [286, 157, 0], dir: [-.31, 1, .42], span: 399 },
  'tail-06': { center: [258, 168, 92], dir: [-0.55, 0.38, 1], span: 300 },
  'tail-07': { center: [325, 179, 100], dir: [-0.42, 0.40, 1], span: 350 },
  'tail-08': { center: [255, 135, -116], dir: [-0.38, 0.22, -1], span: 330 },
  'tail-09': { center: [282, 192, 0], dir: [-.27, 1, .36], span: 381 },
  'tail-10': { center: [248, 121, 0], dir: [-0.5, 0.25, 1], span: 300 },
}

/** Primary guide motion for each piece. Side panels also respond to tail-06. */
export function exteriorMotion(pieceId: string): string | undefined {
  if (pieceId === 'screenC') return 'glass'
  if (pieceId === 'mirrorR' || pieceId === 'mirrorL') return 'mirror'
  if (pieceId === 'passenger') return 'tail-01'
  if (pieceId === 'tailTopC') return 'tail-04'
  if (pieceId === 'tailR' || pieceId === 'tailTongueR') return 'tail-07'
  if (pieceId === 'tailL' || pieceId === 'tailTongueL') return 'tail-08'
  if (pieceId === 'tailBaseC' || pieceId === 'tailLens') return 'tail-09'
  return undefined
}

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const smooth = (n: number) => {
  const x = clamp(n)
  return x * x * (3 - 2 * x)
}

/**
 * Return one detached-stage transform for a modeled piece, or null if the
 * current step does not move it. amount is 0 when fitted and 1 when detached.
 * Multi-stage tail panels intentionally respond to both tail-06 and tail-07;
 * callers should add their completed/current stage transforms together.
 */
export function exteriorTransform(pieceId: string, motion: string, side: Side, amount: number): ExteriorTransform | null {
  const a = clamp(amount)
  const sign = side === 'L' ? -1 : 1

  if (pieceId === 'screenC' && motion === 'glass') {
    // Manual 16.30: slide the screen upward and rearwards. Travel is schematic.
    return { offset: [-116 * a, 48 * a, 0] }
  }
  if ((pieceId === 'mirrorR' || pieceId === 'mirrorL') && motion === 'mirror') {
    // The handbook specifies removal after its retaining nuts, but no pull vector.
    return { offset: [-6 * a, 48 * a, sign * 54 * a] }
  }
  if (pieceId === 'passenger' && motion === 'tail-01') {
    // Rear seat is pressed and slid forward, then lifted clear; dimensions are estimates.
    const slide = smooth(a / 0.72)
    const lift = smooth((a - 0.65) / 0.35)
    return { offset: [54 * slide, -8 * slide + 38 * lift, 0] }
  }
  if (pieceId === 'tailTopC' && motion === 'tail-04') {
    // Manual says to release its two fixings and maneuver the upper panel away.
    return { offset: [-12 * a, 34 * a, 0] }
  }
  if (/^tail(?:R|L|TongueR|TongueL)$/.test(pieceId) && (motion === 'tail-06' || motion === 'tail-07')) {
    if (motion === 'tail-06') {
      if (pieceId.endsWith('L')) return null
      // Rearward slide then a small lift to release the rear/middle locating lugs.
      const rearward = smooth(a / 0.52)
      const raise = smooth((a - 0.52) / 0.48)
      return { offset: [-22 * rearward, 0, 0], pivot:onSide(locating.front,1), pitch:-.112*raise }
    }
    const panelSide: Side = pieceId.endsWith('L') ? 'L' : pieceId.endsWith('R') ? 'R' : side
    const panelSign = panelSide === 'L' ? -1 : 1
    // The right rear/middle tabs were released in tail-06, leaving its front lug.
    // The left panel's combined operation includes those earlier movements.
    const rearward = panelSide === 'L' ? smooth(a / 0.34) : 0
    const raise = panelSide === 'L' ? smooth((a - 0.34) / 0.31) : 0
    const swing = smooth(panelSide === 'L' ? (a - 0.65) / 0.35 : a)
    return {
      offset: [-22 * rearward - 8 * swing**3, 5 * swing**3, panelSign * 38 * swing],
      pivot: onSide(locating.front,panelSign),
      pitch: -.112 * raise,
      yaw: panelSign * 0.12 * swing,
    }
  }
  if (/^tail(?:L|TongueL)$/.test(pieceId) && motion === 'tail-08') {
    // Additional clearance after disconnecting. During installation, take
    // up this gap before the lugs engage and only then reconnect the cable.
    const settle = smooth(a)
    return { offset: [-7 * settle, 4 * settle, -22 * settle] }
  }
  if ((pieceId === 'tailBaseC' || pieceId === 'tailLens') && motion === 'tail-09') {
    // Lower cover release direction is not dimensioned; show gentle clearance only.
    return { offset: [-28 * a, -18 * a, 0] }
  }
  return null
}
