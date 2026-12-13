import type { Anchor } from './catalog/vehicle'
import type { Point, Side } from './types'

/** Close-up camera definition compatible with motion.ts's focus table. */
export interface Shot {
  center: Point
  dir: Point
  span: number
}

/**
 * A detached-part transform. offset and pivot use the existing handbook
 * coordinates consumed by model.delta/pos: (forward, height, rider-right).
 * axis is a normalized Three.js world-space axis; angle is radians.
 * All path lengths and pivot positions are schematic visual estimates.
 */
export interface ExteriorTransform {
  offset: Point
  pivot?: Point
  axis?: Point
  angle?: number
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
  // Two rear fixings documented at the frame. Display positions are
  // estimates located on the taper of the nose shell, not measured bores.
  add('nose', side, '後端・フレーム接合部（位置推定）', [897, 249, 144 * sign], 'screw', [0, 0, sign])
  const foot=mirrorMount(sign)
  add('mirror', side, '前側ナット', foot.front, 'nut', foot.axis)
  add('mirror', side, '後側ナット', foot.rear, 'nut', foot.axis)
  add('glass', side, 'スクリーン固定・内側', [957, 102, sign * 112], 'screw')
  add('glass', side, 'スクリーン固定・外側', [1093, 150, sign * 86], 'screw')
}

// Only the front guard has paired bore centres in the model. The
// chain guard and rear hugger show travel without guessed screw positions.
for(const [s,side] of [[1,'R'],[-1,'L']] as const){
  for(const motion of ['fend-front','fend-front-hole']){
    add(motion,side,'フェンダー・上側',[1094,425,53*s],'screw',[0,0,s])
    add(motion,side,'フェンダー・下側',[1113,473,54*s],'screw',[0,0,s])
  }
}

// Rear bodywork counts and engagements follow Service Manual 16.19, 16.21–16.23.
add('tail-01', 'C', '後席前端の位置決め舌', [311, 145, 0], 'point')
add('tail-01', 'C', '後席後端のロック部', [172, 121, 0], 'point')

for (let i = 0; i < 4; i++) {
  const side: Side = i < 2 ? 'R' : 'L'
  const sign = side === 'R' ? 1 : -1
  add('tail-03', side, `ウインカーステー固定 ${i % 2 + 1}`, [235 + (i % 2) * 46, 189, sign * 62], 'screw')
}
for (const [i, p] of [[0, [285, 177, 37]], [1, [274, 160, -37]]] as const) {
  add('tail-04', 'C', `テール上側パネル固定 ${i + 1}`, p as Point, 'screw')
}
for (const [side, sign] of [['R', 1], ['L', -1]] as const) {
  add('tail-05', side, 'テール側面パネル固定・前', [345, 198, sign * 100], 'screw')
  add('tail-05', side, 'テール側面パネル固定・後', [266, 172, sign * 112], 'screw')
  add('tail-07', side, '前側の位置決め舌', [353, 191, sign * 91], 'point')
  add('tail-09', side, '下側パネル固定・前', [286, 113, sign * 62], 'screw')
  add('tail-09', side, '下側パネル固定・後', [214, 121, sign * 63], 'screw')
}
add('tail-06', 'R', '後側の位置決め舌', [212, 170, 105], 'point')
add('tail-06', 'R', '中央の位置決め舌', [272, 153, 112], 'point')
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
  'chain-check':{center:[350,448,84],dir:[.22,.48,1],span:490},
  'fend-chain':{center:[350,402,114],dir:[-.34,.4,1],span:480},
  'fend-chain-hole':{center:[350,402,114],dir:[-.34,.4,1],span:480},
  'fend-rear':{center:[342,324,0],dir:[-.5,.55,-1],span:470},
  'fend-rear-hole':{center:[342,324,0],dir:[-.5,.55,-1],span:470},
  'fend-front':{center:[1141,413,0],dir:[.59,.33,1],span:508},
  'fend-front-hole':{center:[1141,413,0],dir:[.59,.33,1],span:508},
  mirror: { center: [1036, 72, 0], dir: [0.87, 0.32, 1], span: 540 },
  glass: { center: [996, 101, 0], dir: [0.35, 0.32, 1], span: 494 },
  'tail-01': { center: [246, 146, 0], dir: [-0.66, 0.34, 1], span: 370 },
  'tail-02': { center: [267, 160, 0], dir: [-0.62, 0.34, 1], span: 310 },
  'tail-03': { center: [260, 184, 0], dir: [-0.46, 0.55, 1], span: 425 },
  'tail-04': { center: [290, 180, 0], dir: [-0.58, 0.52, 1], span: 440 },
  'tail-05': { center: [302, 183, 0], dir: [-0.48, 0.34, 1], span: 450 },
  'tail-06': { center: [258, 168, 92], dir: [-0.55, 0.38, 1], span: 300 },
  'tail-07': { center: [325, 179, 100], dir: [-0.42, 0.40, 1], span: 350 },
  'tail-08': { center: [255, 135, -116], dir: [-0.38, 0.22, -1], span: 330 },
  'tail-09': { center: [244, 129, 0], dir: [-0.55, -0.4, 1], span: 430 },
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
  if (pieceId === 'tailBaseC') return 'tail-09'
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
    const lift = smooth((a - 0.58) / 0.42)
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
      const rearward = smooth(a / 0.62)
      const raise = smooth((a - 0.42) / 0.58)
      return { offset: [-22 * rearward, 13 * raise, 0] }
    }
    const panelSide: Side = pieceId.endsWith('L') ? 'L' : pieceId.endsWith('R') ? 'R' : side
    const panelSign = panelSide === 'L' ? -1 : 1
    // The right rear/middle tabs were released in tail-06, leaving its front lug.
    // The left panel's combined operation includes those earlier movements.
    const rearward = panelSide === 'L' ? smooth(a / 0.42) : 0
    const raise = panelSide === 'L' ? smooth((a - 0.27) / 0.4) : 0
    const swing = smooth(panelSide === 'L' ? (a - 0.58) / 0.42 : a)
    return {
      offset: [-22 * rearward - 8 * swing, 13 * raise + 5 * swing, panelSign * 38 * swing],
      pivot: [354, 190, panelSign * 91],
      axis: [0, 1, 0],
      angle: panelSign * 0.12 * swing,
    }
  }
  if (/^tail(?:L|TongueL)$/.test(pieceId) && motion === 'tail-08') {
    // Left lock cable is detached/reattached with the panel clear of its slots.
    const settle = smooth(a)
    return { offset: [-7 * settle, 4 * settle, -22 * settle] }
  }
  if (pieceId === 'tailBaseC' && motion === 'tail-09') {
    // Lower cover release direction is not dimensioned; show gentle clearance only.
    return { offset: [-28 * a, -18 * a, 0] }
  }
  return null
}
