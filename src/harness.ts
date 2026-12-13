import * as T from 'three'

// Approximate under-fairing electrical routing from the supplied rear and
// rear-left QA views. Locations hidden by the shell are inferred; no new panel
// apertures are implied. Source points use the media projection's (x,h,d).
const scale = 1375 / 845
type P = [number, number, number]

function xyz([x, h, d]: P): T.Vector3 {
  return new T.Vector3((x - 260) * scale, (533 - h) * scale, d * scale)
}

const black = new T.MeshStandardMaterial({ color: 0x171a1d, roughness: 0.82, metalness: 0.03 })
const sleeveMat = new T.MeshStandardMaterial({ color: 0x282c30, roughness: 0.76, metalness: 0.04 })

function tube(group: T.Group, points: P[], radius: number, name: string, material = black) {
  const curve = new T.CatmullRomCurve3(points.map(xyz))
  const mesh = new T.Mesh(new T.TubeGeometry(curve, 24, radius, 7, false), material.clone())
  mesh.name = name
  // Keep source-space route points so guide motion can move the lead end to
  // the connector socket without rebuilding or snapping the complete loom.
  mesh.userData.routePoints = points.map(point => xyz(point).toArray())
  mesh.userData.routeRadius = radius
  group.add(mesh)
  return mesh
}

// A loose branch bows as the supported panel moves and the plug separates.
// Solve for the amount of bow at a constant illustrative cable length.
// The last segment approaches the plug along its boot, clear of the fins.
function serviceLoop(start:T.Vector3,end:T.Vector3,side:number) {
  const target=110*scale
  const last=end.clone().add(new T.Vector3(0,13,0))
  const curveAt=(bow:number)=>{
    const mid=(t:number,k:number)=>start.clone().lerp(last,t)
      .add(new T.Vector3(side*k*bow,0,.43*k*bow))
    return new T.CatmullRomCurve3([start,mid(.23,.76),mid(.51,1),mid(.84,.48),last,end])
  }
  let lo=0,hi=target*.6
  for(let i=0;i<11;i++){
    const bow=(lo+hi)*.5
    if(curveAt(bow).getLengths(40)[40]<target)lo=bow
    else hi=bow
  }
  return curveAt((lo+hi)*.5)
}

/** Endpoint in harness-local millimetres. Seek positions are independent. */
export function setHarnessLeadEnd(group: T.Group, name: string, endpoint: T.Vector3) {
  const lead = group.getObjectByName(name) as T.Mesh | null
  if (!lead || !lead.userData.routePoints) return false
  const prev=lead.userData.end as T.Vector3|undefined
  if(prev&&prev.distanceToSquared(endpoint)<.0001)return true
  lead.userData.end=endpoint.clone()
  const points = (lead.userData.routePoints as P[]).map(point => [...point] as P)
  const last = points.length - 1
  points[last] = [endpoint.x, endpoint.y, endpoint.z]
  const curve = lead.userData.branch
    ? serviceLoop(new T.Vector3(...points[0]),endpoint,lead.userData.branch)
    : new T.CatmullRomCurve3(points.map(point => new T.Vector3(...point)))
  const geometry = new T.TubeGeometry(curve, 24, Number(lead.userData.routeRadius), 7, false)
  lead.geometry.dispose()
  lead.geometry = geometry
  return true
}

function box(group: T.Group, center: P, size: [number, number, number], name: string, material = sleeveMat) {
  const mesh = new T.Mesh(new T.BoxGeometry(...size), material.clone())
  mesh.position.copy(xyz(center))
  mesh.name = name
  group.add(mesh)
  return mesh
}

function pad(group: T.Group, p: P, name: string, s: number) {
  // Small rubber isolator and backing foot sit against the hidden inner face.
  const foot = box(group, [p[0], p[1], p[2] - 3 * s], [13, 8, 3.5], `${name}-backing`, sleeveMat)
  foot.rotation.y = s * 0.08
  const grommet = new T.Mesh(new T.CylinderGeometry(3.8, 4.2, 2.4, 12), black.clone())
  grommet.position.copy(xyz([p[0], p[1], p[2] - 0.5 * s]))
  grommet.rotation.x = Math.PI / 2
  grommet.name = `${name}-rubber-grommet`
  group.add(grommet)
}

/** Under-fairing harness on one side: s=+1 right, s=-1 left. */
export function harness(s: number): T.Group {
  if (s !== 1 && s !== -1) throw new RangeError('harness side must be +1 (right) or -1 (left)')
  const group = new T.Group()
  group.name = s > 0 ? 'right-fairing-harness' : 'left-fairing-harness'

  // Indicator lead follows the back of the upper panel from the stalk root to
  // its plug. The final connector mate sits slightly inward (+Y after import).
  const indicatorRoot: P = [1016, 336, 142 * s]
  const indicatorEnd: P = [990, 353, 109 * s]
  pad(group, [1011, 338, 140 * s], 'indicator-lead-retainer', s)
  tube(group, [indicatorRoot, [1015, 337, 134 * s], [1001, 345, 124 * s], [995, 350, 115 * s], indicatorEnd], 1.55, 'indicator-wire-bundle')
  group.userData.fixedSockets = [{ name: 'indicator', position: xyz(indicatorEnd).toArray() }]

  if (s < 0) {
    // Two sleeved leads emerge together at the end of the casting on the
    // photographed donor. The installed orientation and free loops are
    // inferred. Keep the bend outside the casting and the cooling fins.
    const branches: [string, P[]][] = [
      ['regulator-harness-a', [
        [924,390.6,-96],[923,397,-96],[918,402,-90],[911,400,-79],
        [908,391,-73],[910,379,-73],[910,372,-73],
      ]],
      ['regulator-harness-b', [
        [932,390.6,-96],[933,398,-96],[939,403,-90],[947,400,-79],
        [950,391,-73],[948,379,-73],[948,372,-73],
      ]],
    ]
    for (const [name,route] of branches) {
      const end=route[route.length-1]
      tube(group, route, 2.3, `${name}-bundle`)
      const sockets = group.userData.fixedSockets as { name: string; position: number[] }[]
      sockets.push({ name, position: xyz(end).toArray() })
    }
  }

  return group
}

/** Battery cable pair; routing beyond the visible terminal stubs is schematic. */
export function batteryHarness(): T.Group {
  const group = new T.Group()
  group.name = 'battery-harness'
  // Terminal positions match the guide's two battery anchors. The route runs
  // downward and rearward into the hidden chassis loom; its exact clips,
  // branches and colors are not established by the available views.
  tube(group, [
    [408, 243, 41], [413, 227, 49], [422, 217, 50], [431, 214, 45], [440, 215, 39],
  ], 2.1, 'battery-negative-lead', black)
  tube(group, [
    [408, 243, -41], [413, 227, -49], [422, 217, -50], [431, 214, -45], [440, 215, -39],
  ], 2.1, 'battery-positive-lead', black)
  return group
}


/**
 * Frame-side loom routes for the flexible indicator and regulator leads.
 * The paths follow visible frame-adjacent runs; exact retaining clips are not
 * established by the available views and are deliberately not modeled here.
 */
export function frameHarness(s:number){
 const g=new T.Group()
 // Keep the frame-side indicator lead close to the visible inner frame from
 // the tank-side run to the socket. Its moving endpoint name is consumed by
 // motion.ts; do not rename it.
 tube(g,[[878,257,76*s],[899,270,79*s],[921,286,84*s],[946,302,92*s],[970,317,101*s],[990,331,109*s]],2.1,'main-indicator')
 if(s<0){
  // One shared trunk, then two short branches. Starting both complete paths
  // at the same origin made the first part of the loom occupy the same space.
  const split:P=[909,277,-70]
  tube(g,[[882,260,-72],[898,263,-75],split],2.45,'main-regulator-trunk')
  for(const [x,side] of [[910,-1],[948,1]]){
    const p:P=[x,350,-73]
    const lead=tube(g,[split,p],2.3,'main-'+x)
    lead.userData.branch=side
    setHarnessLeadEnd(g,lead.name,xyz(p))
  }
 }
 return g
}
