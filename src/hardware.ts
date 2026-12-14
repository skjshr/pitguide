import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// Shared finish set keeps the small hardware readable without overpowering the
// painted parts. Dimensions are approximate visual references, not fastener CAD.
const dark = new T.MeshStandardMaterial({ color: 0x20262d, metalness: 0.12, roughness: 0.68 })
const nylon = new T.MeshStandardMaterial({ color: 0x252a2f, metalness: 0.02, roughness: 0.82 })
const steel = new T.MeshStandardMaterial({ color: 0x9ca7b1, metalness: 0.78, roughness: 0.3 })
const brightSteel = new T.MeshStandardMaterial({ color: 0xc4cbd1, metalness: 0.82, roughness: 0.24 })
const amber = new T.MeshStandardMaterial({ color: 0xe99a27, metalness: 0.12, roughness: 0.46 })

// Section profiles in model mm. The slotted bore and two lips follow the
// loose-part reference. Axis, support and stud profile remain illustrative.
export function fairingMount(sign:number) {
  const socket=new T.Group(), pin=new T.Group()
  function section(profile:number[][], flat:number, material:T.Material) {
    const points=profile.map(([r,z])=>new T.Vector2(r,z))
    const geometry=new T.LatheGeometry(points,64)
    const p=geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const x=p.getX(i)
      p.setX(i, x+flat*Math.tanh(x*1.8))
    }
    geometry.computeVertexNormals()
    const body=new T.Mesh(geometry,material)
    body.rotation.x=Math.PI/2
    return body
  }
  const gasket=section([
    [5.6,0],[5.6,-4.6],[5.8,-5.5],[6.5,-6],[10.7,-6],[11.7,-5.7],[12,-5],
    [12,-2.6],[11.7,-2],[11.2,-1.8],[9.1,-1.8],[9,-1.5],[9,1.5],[9.1,1.8],
    [12.3,1.8],[12.9,2.1],[13,2.8],[13,5.4],[12.7,6],[12,6.3],[7,6.3],
    [6.1,6],[5.65,5.35],[5.6,4],[5.6,0]
  ],3.8,new T.MeshStandardMaterial({color:0x191a1c,roughness:.61}))
  gasket.name='slotted-grommet'
  socket.add(gasket)
  // Short frame-side support face behind the rubber. The open centre
  // leaves the lead-in visible when viewed from the other side.
  const support=new T.Shape()
  support.moveTo(-21,0)
  support.bezierCurveTo(-21,-24,21,-24,21,0)
  support.lineTo(15,32);support.lineTo(-15,32);support.closePath()
  const opening=new T.Path()
  opening.absarc(3.8,0,9.5,-Math.PI/2,Math.PI/2,false)
  opening.absarc(-3.8,0,9.5,Math.PI/2,Math.PI*1.5,false)
  opening.closePath()
  support.holes.push(opening)
  const bracket=new T.Mesh(new T.ExtrudeGeometry(support,{depth:2.6,bevelThickness:.32,bevelSize:.32,bevelSegments:3,curveSegments:20}),dark.clone())
  bracket.position.z=-1.3
  bracket.name='illustrative-support'
  socket.add(bracket)
  // The return is a section of the support only. Its far end and the attachment
  // hardware are deliberately left out of the locating-pin illustration.
  const fold=new T.Shape()
  fold.moveTo(32,1.3)
  fold.bezierCurveTo(37,1.3,41,-1.6,42,-7)
  fold.lineTo(60,-100);fold.lineTo(57.4,-100);fold.lineTo(39.4,-7.5)
  fold.bezierCurveTo(38.7,-3.8,36,-1.3,32,-1.3)
  fold.closePath()
  const arm=new T.Mesh(new T.ExtrudeGeometry(fold,{depth:29,bevelThickness:.28,bevelSize:.28,bevelSegments:3}),dark.clone())
  arm.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(0,1,0),new T.Vector3(0,0,1),new T.Vector3(1,0,0)))
  arm.position.x=-14.5
  arm.name='illustrative-return'
  socket.add(arm)
  const boss=section([
    [0,-18],[2.7,-17.8],[4.6,-16.4],[5.35,-14.4],[5.35,-12.5],[4.8,-10.8],
    [4.8,-4],[5,-2.9],[6.7,-2.2],[7.1,-1],[7.4,19],[8,21],[10,22.5],
    [10.6,23.5],[10.6,27.4],[0,27.4]
  ],0,nylon.clone())
  boss.name='panel-locator'
  pin.add(boss)
  if(sign<0){pin.rotation.y=Math.PI;socket.rotation.y=Math.PI}
  return {pin,socket}
}

function cylinderZ(radiusTop: number, radiusBottom: number, length: number, material: T.Material, radialSegments = 16) {
  const mesh = new T.Mesh(new T.CylinderGeometry(radiusTop, radiusBottom, length, radialSegments), material.clone())
  mesh.rotation.x = Math.PI / 2
  return mesh
}

function addCylinder(group: T.Group, radius: number, length: number, z: number, material: T.Material, radialSegments = 16) {
  const mesh = cylinderZ(radius, radius, length, material, radialSegments)
  mesh.position.z = z
  group.add(mesh)
  return mesh
}

function addBox(group: T.Group, size: [number, number, number], position: [number, number, number], material: T.Material, name?: string) {
  const mesh = new T.Mesh(new T.BoxGeometry(...size), material.clone())
  mesh.position.set(...position)
  if (name) mesh.name = name
  group.add(mesh)
  return mesh
}

function addWire(group: T.Group, points: [number, number, number][], material: T.Material, name: string, radius = 0.8) {
  const curve = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)))
  const mesh = new T.Mesh(new T.TubeGeometry(curve, 20, radius, 7, false), material.clone())
  mesh.name = name
  group.add(mesh)
  return mesh
}

function addHelicalThread(group: T.Group, rootRadius: number, crestRadius: number, zStart: number, zEnd: number, pitch: number, material: T.Material, name: string) {
  const turns = Math.abs(zEnd - zStart) / pitch
  const steps = Math.max(24, Math.ceil(turns * 18))
  const points: T.Vector3[] = []
  for (let i = 0; i <= steps; i++) {
    const u = i / steps
    const angle = u * turns * Math.PI * 2
    const fade = Math.min(1, u * 8, (1 - u) * 8)
    const radius = rootRadius + (crestRadius - rootRadius) * Math.max(0, fade)
    points.push(new T.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, zStart + (zEnd - zStart) * u))
  }
  const curve = new T.CatmullRomCurve3(points, false, 'centripetal')
  const thread = new T.Mesh(new T.TubeGeometry(curve, steps * 2, 0.27, 5, false), material.clone())
  thread.name = name
  group.add(thread)
  return thread
}

/** M6-class fasteners, plastic body rivets, and a battery cable eyelet. */
// T3330941. The nominal diameter and length are catalogued. The button
// profile, socket and thread crest are visual estimates, not tool sizing.
// M6 x 20 as listed for the swingarm. Socket shape, head contour and
// thread pitch are illustrative. There is no verified bit size.
export function chainScrew(){
 const group=new T.Group()
 group.name='chain-guard-M6x20'
 addCylinder(group,2.42,20,-10,steel,24).name='chain-core'
 addHelicalThread(group,2.42,2.72,-19.8,-.55,1,brightSteel,'thread-estimate')
 const section=[[0,0],[5.13,0],[5.41,.18],[5.41,.75],[4.96,1.6],[4.14,2.42],[3.43,2.94],[2.33,3.22],[1.8,3.22],[1.8,1.89],[0,1.89]]
 const head=new T.Mesh(new T.LatheGeometry(section.map(([r,z])=>new T.Vector2(r,z)),40),brightSteel)
 head.rotation.x=Math.PI/2
 group.add(head)
 addCylinder(group,1.92,.18,2.13,dark,6).name='socket-estimate'
 return group
}
export function chainBit(){
 // Short axis cue only. Do not depict a full tool passing through the tyre.
 const group=new T.Group()
 addCylinder(group,1.74,5.4,4.90,steel,6).name='bit-tip'
 addCylinder(group,2.86,4.6,9.95,brightSteel,16)
 addCylinder(group,2.93,.95,11.48,dark,32)
 // Inset amber index on the tip, inside the existing diameter envelope.
 const mark=new T.MeshStandardMaterial({color:0xffb125,emissive:0x662600})
 addBox(group,[2.52,1.12,.18],[1.24,0,12.30],mark,'rotation-index')
 const band=new T.Mesh(new T.CylinderGeometry(2.94,2.94,3.5,10,1,true,1.31,.52),mark)
 band.rotation.x=Math.PI/2;band.position.z=10.24
 group.add(band)
 return group
}
// The longitudinal index and split end cap make axial rotation visible
// on a phone. This is an illustrative driver, not a specified bit size.
export function indexedDriver(tipDepth:number){
  const tool=driver('screw')
  tool.getObjectByName('hex-bit')!.position.z=1.6+tipDepth
  if(tipDepth>3)tool.getObjectByName('shaft')!.position.z=11.7+tipDepth
  const paint=new T.MeshStandardMaterial({color:0xffb321,roughness:.56,emissive:0x662000})
  addBox(tool,[.86,2.8,22.6],[5.13,0,33.4],paint,'turn-index')
  addBox(tool,[5.6,2.8,.42],[2.6,0,44.88],paint,'cap-index')
  addCylinder(tool,1.06,.55,45.1,brightSteel,16).name='cap-pivot'
  return tool
}

export const huggerDriver=()=>indexedDriver(2.79)
export const frontGuardDriver=()=>indexedDriver(3.34)

export function huggerScrew(){
  const group=new T.Group()
  group.name='rear-hugger-M5x16'
  addCylinder(group,1.99,16,-8,steel,24).name='shank-core'
  addHelicalThread(group,1.99,2.26,-15.75,-.5,.8,brightSteel,'approximate-thread')
  const arc=[[0,0],[4.42,0],[4.58,.2],[4.58,.54],[4.41,.94],[4.13,1.36],[3.69,1.81],[3.06,2.27],[2.34,2.62],[1.55,2.76],[0,2.76]]
  const head=new T.Mesh(new T.LatheGeometry(arc.map(([x,y])=>new T.Vector2(x,y)),40),brightSteel)
  head.rotation.x=Math.PI/2
  head.name='button-head'
  group.add(head)
  addCylinder(group,1.53,.07,2.77,dark,6).name='drive-recess-estimate'
  return group
}

export function screw(kind: 'screw' | 'rivet' | 'terminal'): T.Group {
  const group = new T.Group()
  group.name = `${kind}-hardware`

  if (kind === 'screw') {
    // Catalog M6 x 12 envelope; exact head drive and thread pitch are not
    // asserted here. The crest is a visual thread cue, not manufacturing CAD.
    addCylinder(group, 2.42, 11.4, -6.3, steel, 16).name = 'shank-core'
    addHelicalThread(group, 2.42, 2.9, -11.6, -0.7, 1, brightSteel, 'approximate-thread')
    const washer = cylinderZ(4.95, 4.65, 0.8, brightSteel, 24)
    washer.position.z = 0.35
    washer.name = 'washer'
    group.add(washer)
    addCylinder(group, 4.75, 2.8, 2.1, steel, 24).name = 'head'
    const rim = cylinderZ(4.7, 4.42, 0.35, brightSteel, 24)
    rim.position.z = 3.48
    rim.name = 'head-rim'
    group.add(rim)
    const socket = cylinderZ(1.35, 1.35, 0.16, dark, 6)
    socket.position.z = 3.7
    socket.name = 'drive-recess-estimate'
    group.add(socket)
    return group
  }

  if (kind === 'rivet') {
    // T3701170 screw-type plastic rivet: flanged sleeve with a central
    // threaded screw. Exact slot width, pitch and barb proportions are visual
    // estimates; this is not a dimensional part specification.
    const body = cylinderZ(2.35, 2.05, 8, nylon, 16)
    body.position.z = -4
    body.name = 'sleeve-body'
    group.add(body)
    const nose = cylinderZ(1.75, 2.15, 1.4, nylon, 16)
    nose.position.z = -8.35
    nose.name = 'tapered-entry'
    group.add(nose)
    const flange = cylinderZ(4.35, 4.05, 1.25, nylon, 24)
    flange.position.z = 0.72
    flange.name = 'flange'
    group.add(flange)
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2
      const barb = addBox(group, [1.0, 1.1, 4.2], [Math.cos(angle) * 2.2, Math.sin(angle) * 2.2, -4.7], nylon, `retaining-leg-${i + 1}`)
      barb.rotation.z = angle
    }
    const pin = new T.Group()
    pin.name = 'pin'
    pin.position.z = 2.6
    addCylinder(pin, 1.35, 5.8, -5.1, dark, 12).name = 'center-screw-core'
    addHelicalThread(pin, 1.32, 1.65, -7.75, -2.5, 0.9, nylon, 'center-screw-thread-estimate')
    const head = cylinderZ(1.95, 1.75, 0.95, dark, 16)
    head.position.z = 0.1
    head.name = 'center-screw-head'
    pin.add(head)
    const slot = addBox(pin, [2.5, 0.48, 0.24], [0, 0, 0.65], nylon, 'slotted-drive')
    slot.rotation.z = 0.06
    group.add(pin)
    return group
  }

  // Flattened ring terminal seated at z=0; the cable exits toward -Z.
  addCylinder(group, 2.4, 4, -2.3, nylon, 16).name = 'insulation'
  addCylinder(group, 3.8, 0.9, -0.15, brightSteel, 20).name = 'lug-base'
  const eye = new T.Mesh(new T.TorusGeometry(3.3, 0.8, 8, 24), brightSteel)
  eye.position.set(0, 0, 0.38)
  eye.name = 'ring-lug'
  group.add(eye)
  const sleeve = addCylinder(group, 2.8, 2.2, -4.9, amber, 16)
  sleeve.name = 'cable-sleeve'
  addWire(group, [[0, 0, -5.8], [0.5, -0.3, -8], [0.8, -0.6, -11], [0.2, -0.8, -14]], dark, 'lead', 1.15)
  return group
}

/** Driver or trim tool, with its working tip at z=3 and the shaft toward +Z. */
export function driver(kind: 'screw' | 'rivet' | 'terminal'): T.Group {
  const group = new T.Group()
  group.name = `${kind}-driver`

  if (kind === 'rivet') {
    // Small straight-blade driver for the estimated center screw slot; no
    // fork/push-pin tool is implied for the cataloged screw-type retainer.
    addBox(group, [2.25, 0.42, 1.7], [0, 0, 3.85], steel, 'slotted-bit')
    addCylinder(group, 1.25, 18, 13.4, steel, 12).name = 'shaft'
  } else {
    const bit = kind === 'screw' ? cylinderZ(1.2, 1.2, 3.2, steel, 6) : addBox(group, [0.7, 3.5, 2.5], [0, 0, 4.25], steel, 'flat-blade')
    if (kind === 'screw') {
      bit.position.z = 4.6
      bit.name = 'hex-bit'
      group.add(bit)
    }
    addCylinder(group, 1.1, 17, 14.7, steel, 10).name = 'shaft'
  }

  addCylinder(group, 5.1, 19, 31.6, dark, 16).name = 'grip-core'
  const gripBand = addCylinder(group, 5.35, 5, 30.6, amber, 16)
  gripBand.name = 'grip-band'
  addCylinder(group, 5.1, 4, 42.8, nylon, 16).name = 'grip-cap'
  return group
}

/** Schematic. The connector family, pinout and wire colours are unverified. */
export function connector(): T.Group {
  const group = new T.Group()
  group.name = 'electrical-connector'
  const socket = new T.Group(), plug = new T.Group()
  socket.name = 'socket'
  plug.name = 'plug'
  group.add(socket, plug)

  function mould(parent: T.Object3D, name: string, size: [number,number,number],
    at: [number,number,number], radius: number, material = nylon) {
    const body = new T.Mesh(new RoundedBoxGeometry(...size, 2, radius), material.clone())
    body.name = name
    body.position.set(...at)
    parent.add(body)
    return body
  }
  // The two mating planes meet at z = 0. Keep the faces opaque until a
  // loose connector reference identifies the actual terminal arrangement.
  mould(socket, 'socket-shell', [13,10,7.4], [0,0,-3.9], 1.02, dark)
  mould(socket, 'socket-rim', [13.5,10.35,1.36], [0,0,-.88], .35)
  mould(socket, 'socket-face', [10.6,7.6,.6], [0,0,-.3], .24, dark)
  mould(plug, 'plug-shell', [12,7.8,7.2], [0,-.7,3.9], .79, dark)
  mould(plug, 'plug-face', [10.6,7.2,.75], [0,-.55,.375], .24)
  for (const side of [-1,1]) {
    mould(plug, 'guard', [1.56,2,5.7], [side*4.68,3.66,3.92], .42)
    mould(socket, 'guide', [1.1,1.4,5.3], [side*6.24,-.7,-3.96], .36)
  }
  // Full press leaves 0.23 mm clearance above the y = 3.2 casing.
  mould(plug, 'lock-guide', [3.9,3.65,1.32], [0,4,6.6], .32)
  const lock = mould(plug, 'lock', [4.5,1.26,5.6], [0,6.16,3.35], .29, amber)
  for (const z of [-1.6,0,1.6]) {
    mould(lock, 'grip', [3.82,.46,.55], [0,.68,z], .18, amber)
  }

  // Round the end around the z=±18 harness anchors. An oblique cable
  // must overlap the boot across its whole end ring while the panel moves.
  const profile = [[0,7.1],[3.38,7.1],[3.6,7.62],[3.6,8.2],[3.1,8.6]]
  for (let i=0;i<4;i++) {
    const z=9+i*1.58, r=3.08-i*.18
    profile.push([r,z],[r+.34,z+.28],[r+.34,z+.85],[r-.13,z+1.16])
  }
  profile.push([2.45,16.2],[2.43,18],[2.31,18.75],[1.97,19.43],[1.43,19.97],[.75,20.31],[0,20.43])
  const boot = new T.LatheGeometry(profile.map(([r,z]) => new T.Vector2(r,z)),24)
  for (const half of [socket,plug]) {
    const relief = new T.Mesh(boot, nylon.clone())
    relief.rotation.x = half === socket ? -Math.PI/2 : Math.PI/2
    relief.name = half.name+'-boot'
    half.add(relief)
  }
  return group
}

/**
 * Schematic hollow mirror fastener for the underside of the mirror foot.
 * Manual 3856909 p.16.30 specifies two securing nuts per mirror; the VIN EPC
 * lists M6 nuts. Exact nut option, dimensions, washer stack and finish are not
 * established, so the hex size, bore, seat ring and metal appearance are cues.
 * The bearing plane is z=0; the nut projects toward +Z for underside access.
 */
export function mirrorNut(): T.Group {
  const group = new T.Group()
  group.name = 'mirror-nut-estimate'

  const seat = mirrorRing(6.25, 3.05, 0.7, brightSteel, 32, 0, 'seat-ring-estimate', false)
  seat.position.z = -0.7
  group.add(seat)

  const nut = mirrorRing(5.8, 2.85, 5.4, steel, 6, 0, 'hollow-hex-nut')
  // Extrude bevel extends 0.12 mm beyond both end faces; offset it so its
  // lower bearing face meets the flat seat at z=0 without interpenetration.
  nut.position.z = 0.12
  nut.name = 'hollow-hex-nut-estimate'
  group.add(nut)
  return group
}

/**
 * Generic underside socket tool. Its mouth is at z=0 and the shaft extends
 * along +Z, matching the nut-bearing-plane origin. Socket/wrench dimensions
 * are illustrative only; the manual does not specify a tool size.
 */
export function mirrorSocket(): T.Group {
  const group = new T.Group()
  group.name = 'mirror-socket-tool-estimate'

  const socket = mirrorRing(7.1, 6.1, 8.2, steel, 40, 6, 'socket-shell-hollow', false)
  group.add(socket)
  const floor = mirrorPrism(6.1, 0.55, steel, 6, 'socket-blind-end')
  floor.position.z = 7.65
  group.add(floor)
  const lip = mirrorRing(7.22, 6.1, 0.55, brightSteel, 40, 6, 'socket-mouth-rim', false)
  group.add(lip)

  const shaft = addCylinder(group, 3.0, 15.5, 15.95, steel, 16)
  shaft.name = 'socket-shaft'
  const grip = addCylinder(group, 4.8, 16, 31.7, dark, 20)
  grip.name = 'socket-grip-estimate'
  addCylinder(group, 5.0, 2.6, 25.4, brightSteel, 20).name = 'grip-collar-estimate'
  addCylinder(group, 4.9, 3.4, 41.4, nylon, 20).name = 'grip-end-estimate'
  return group
}

/**
 * Hollow cover shown over the securing nut. Manual 3856909 p.16.30 calls for
 * removing and refitting nut covers; the EPC lists four caps. Material, exact
 * contour, retention and dimensions are unverified, so this is a rounded fit
 * cue only. The open skirt starts at the same z=0 bearing-plane origin.
 */
export function mirrorCap(): T.Group {
  const group = new T.Group()
  group.name = 'mirror-nut-cap-estimate'
  const profile = [
    [6.6, 0], [7.0, 0.4], [7.0, 5.8], [6.55, 6.45], [0, 6.45],
    [0, 5.75], [6.15, 5.75], [6.15, 0.65], [6.3, 0.25], [6.6, 0],
  ]
  const geometry = new T.LatheGeometry(profile.map(([r, z]) => new T.Vector2(r, z)), 32)
  const cover = new T.Mesh(geometry, nylon.clone())
  cover.rotation.x = Math.PI / 2
  cover.name = 'hollow-rounded-cap-estimate'
  cover.castShadow = true
  cover.receiveShadow = true
  group.add(cover)
  return group
}

/** Build a hollow circular/regular-polygon section extruded along local +Z. */
function mirrorRing(
  outerRadius: number,
  innerRadius: number,
  depth: number,
  material: T.Material,
  outerSides: number,
  innerSides: number,
  name: string,
  bevel = true,
): T.Mesh {
  const shape = new T.Shape()
  mirrorTrace(shape, outerRadius, outerSides, false)
  const hole = new T.Path()
  mirrorTrace(hole, innerRadius, innerSides, true)
  shape.holes.push(hole)
  const mesh = new T.Mesh(new T.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel,
    bevelThickness: 0.12,
    bevelSize: 0.12,
    bevelSegments: 2,
    curveSegments: 32,
  }), material.clone())
  mesh.name = name
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

/** Build a solid regular-polygon section extruded along local +Z. */
function mirrorPrism(radius: number, depth: number, material: T.Material, sides: number, name: string): T.Mesh {
  const shape = new T.Shape()
  mirrorTrace(shape, radius, sides, false)
  const mesh = new T.Mesh(new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 }), material.clone())
  mesh.name = name
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

/** sides=0 draws a circular path; otherwise draws a regular polygon. */
function mirrorTrace(path: T.Path, radius: number, sides: number, reverse: boolean): void {
  const count = sides || 40
  const direction = reverse ? -1 : 1
  for (let i = 0; i < count; i++) {
    const angle = Math.PI / 6 + direction * i * Math.PI * 2 / count
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (i === 0) path.moveTo(x, y)
    else path.lineTo(x, y)
  }
  path.closePath()
}
