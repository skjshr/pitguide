import assert from 'node:assert/strict'

// Both sides have a rear and a front tab. Measuring the largest centroid gap
// makes the pairing independent of triangle order and mesh tessellation.
export function separateTabs(triangles, label) {
  const center = ([a,b,c]) => (a.x+b.x+c.x)/3
  const sorted = [...triangles].sort((a,b) => center(a)-center(b))
  let split = 0, gap = 0
  for (let i=1; i<sorted.length; i++) {
    const dx = center(sorted[i])-center(sorted[i-1])
    if (dx > gap) { gap=dx; split=i }
  }
  assert.ok(gap>.02, label + ': expected two tabs separated along X')
  return [sorted.slice(0,split),sorted.slice(split)]
}

const GRID_M = 0.0005
// Rasterize each solid's top-view projection and retain its vertical envelope.
// For the moving tongue we use the underside; for the fixed lip we use its top.
function projectedEnvelope(rows) {
  const cells = new Map()
  for (const [a, b, c] of rows) {
    const area = (b.x-a.x)*(c.z-a.z) - (b.z-a.z)*(c.x-a.x)
    if (Math.abs(area) < 1e-10) continue
    const minX = Math.floor(Math.min(a.x,b.x,c.x)/GRID_M)
    const maxX = Math.floor(Math.max(a.x,b.x,c.x)/GRID_M)
    const minZ = Math.floor(Math.min(a.z,b.z,c.z)/GRID_M)
    const maxZ = Math.floor(Math.max(a.z,b.z,c.z)/GRID_M)
    for (let ix=minX; ix<=maxX; ix++) for (let iz=minZ; iz<=maxZ; iz++) {
      const x=(ix+.5)*GRID_M,z=(iz+.5)*GRID_M
      const w0=((b.x-x)*(c.z-z)-(b.z-z)*(c.x-x))/area
      const w1=((c.x-x)*(a.z-z)-(c.z-z)*(a.x-x))/area
      const w2=1-w0-w1
      if (w0>=-1e-7&&w1>=-1e-7&&w2>=-1e-7) {
        const y=w0*a.y+w1*b.y+w2*c.y
        const key=`${ix},${iz}`
        const range=cells.get(key)
        if(range){range.min=Math.min(range.min,y);range.max=Math.max(range.max,y)}
        else cells.set(key,{min:y,max:y})
      }
    }
  }
  return cells
}


function axisAlignment(triangles) {
  const points=triangles.flat()
  const x=points.reduce((s,p) => s+p.x,0)/points.length
  const z=points.reduce((s,p) => s+p.z,0)/points.length
  let xx=0, zz=0, xz=0
  for (const p of points) {
    xx+=(p.x-x)**2
    zz+=(p.z-z)**2
    xz+=(p.x-x)*(p.z-z)
  }
  return Math.cos(.5*Math.atan2(2*xz,xx-zz))
}

// Regression limits for the modeled pair, not actual slot tolerances.
// A detached lip, a buried tongue and a gap wider than the lip thickness
// plus the nominal clearance must all fail even if the boxes overlap.
export function checkCapture(hook, receiver, label) {
  const tongue=projectedEnvelope(hook), lip=projectedEnvelope(receiver)
  const gaps=[]
  for (const [cell, range] of tongue) {
    const target=lip.get(cell)
    if (target) gaps.push(1000*(range.min-target.max))
  }
  const area=gaps.length*(1000*GRID_M)**2
  const minimum=Math.min(...gaps), maximum=Math.max(...gaps)
  assert.ok(area>=20 && gaps.length>=tongue.size*.2, label + ': no sufficient bearing overlap')
  assert.ok(minimum>0 && maximum<8, label + ': out-of-range vertical gap in mm ' + [minimum,maximum])
  assert.ok(axisAlignment(hook)>.8 && axisAlignment(receiver)>.8, label + ': misaligned insertion axis')
  return { projectedAreaMm2:area, minGapMm:+minimum.toFixed(3), maxGapMm:+maximum.toFixed(3) }
}
