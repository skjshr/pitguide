import * as T from 'three'

type Project = (x: number, h: number, d: number) => T.Vector3
type TailLoomData = {
  project: Project
  frameLead: T.Mesh
  panelLead: T.Mesh
  frameHalf: T.Group
  panelHalf: T.Group
  base: T.Vector3
  axis: T.Vector3
  frameRoot: T.Vector3
  panelLamp: T.Vector3
  lastOffset?: T.Vector3
  lastDisconnected?: number
}

const clamp = (value: number) => T.MathUtils.clamp(Number.isFinite(value) ? value : 0, 0, 1)
const axisZ = new T.Vector3(0, 0, 1)

function material(color: number, roughness = 0.76, metalness = 0.03) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}

function box(parent: T.Object3D, size: [number, number, number], at: [number, number, number], name: string, mat: T.Material) {
  const mesh = new T.Mesh(new T.BoxGeometry(...size), mat.clone())
  mesh.position.set(...at)
  mesh.name = name
  parent.add(mesh)
  return mesh
}

function connectorHalf(name: string, panelSide: boolean): T.Group {
  const group = new T.Group()
  group.name = name
  const shell = material(0x272b30)
  const seam = material(0x41464c, 0.67, 0.05)
  const latch = material(0x353a40, 0.72, 0.03)
  const zSign = panelSide ? 1 : -1

  box(group, [14, 10, 8], [0, 0, zSign * 4.25], `${name}-housing-estimate`, shell)
  box(group, [15, 10.8, 1.4], [0, 0, zSign * 0.8], `${name}-mating-rim-estimate`, seam)
  // A shallow key/latch cue distinguishes the halves. Its location and
  // release direction are deliberately not represented as a known design.
  box(group, [5.2, 1.4, 2.4], [0, panelSide ? 5.7 : -5.7, zSign * 2.5], `${name}-key-cue-estimate`, latch)
  const boot = new T.Mesh(new T.CylinderGeometry(3.2, 2.6, 7, 12), shell.clone())
  boot.rotation.x = Math.PI / 2
  boot.position.z = zSign * 11.5
  boot.name = `${name}-strain-relief-estimate`
  group.add(boot)
  const collar = new T.Mesh(new T.CylinderGeometry(3.35, 3.2, 1.1, 12), seam.clone())
  collar.rotation.x = Math.PI / 2
  collar.position.z = zSign * 8.4
  collar.name = `${name}-boot-collar-estimate`
  group.add(collar)
  return group
}

function cable(parent: T.Object3D, name: string): T.Mesh {
  const mesh = new T.Mesh(new T.BufferGeometry(), material(0x171a1e, 0.84, 0.01))
  mesh.name = name
  parent.add(mesh)
  return mesh
}

function replaceCurve(mesh: T.Mesh, points: T.Vector3[], radius: number) {
  const curve = new T.CatmullRomCurve3(points, false, 'centripetal')
  const old = mesh.geometry
  mesh.geometry = new T.TubeGeometry(curve, 36, radius, 8, false)
  old.dispose()
}

function bowed(start: T.Vector3, end: T.Vector3, bow: number, side: number): T.Vector3[] {
  const down = new T.Vector3(0, -1, 0)
  const depth = new T.Vector3(0, 0, side)
  return [
    start.clone(),
    start.clone().lerp(end, 0.24).addScaledVector(down, bow * 0.45).addScaledVector(depth, bow * 0.2),
    start.clone().lerp(end, 0.52).addScaledVector(down, bow).addScaledVector(depth, bow * 0.32),
    start.clone().lerp(end, 0.82).addScaledVector(down, bow * 0.42).addScaledVector(depth, bow * 0.12),
    end.clone(),
  ]
}

/**
 * Build a schematic tail-lamp loom and its two mating connector halves.
 * The route, connector envelope, key, colours and dimensions are illustrative;
 * the available guide/reference material does not establish those details.
 * Coordinates use the existing (forward, height, rider-right) projection.
 */
export function tailLoom(project: Project): T.Group {
  const group = new T.Group()
  group.name = 'tail-lamp-loom-schematic-estimate'

  // Shared center reference with the tail-10 coupler anchor in exterior.ts.
  const base = project(248, 121, 0)
  const axis = new T.Vector3(0, 1, 0)
  const orientation = new T.Quaternion().setFromUnitVectors(axisZ, axis)
  const frameHalf = connectorHalf('tail-lamp-frame-side-half-estimate', false)
  const panelHalf = connectorHalf('tail-lamp-panel-side-half-estimate', true)
  frameHalf.quaternion.copy(orientation)
  panelHalf.quaternion.copy(orientation)
  group.add(frameHalf, panelHalf)

  const frameLead = cable(group, 'tail-lamp-frame-loom-estimate')
  const panelLead = cable(group, 'tail-lamp-panel-lead-estimate')
  const data: TailLoomData = {
    project, frameLead, panelLead, frameHalf, panelHalf, base, axis,
    frameRoot: project(348, 149, 0),
    panelLamp: project(117, 155, 0),
  }
  group.userData.tailLoom = data satisfies TailLoomData
  group.userData.evidence = 'Tail harness route, connector half assignment, key, lock direction, wire colour and dimensions are unverified schematic estimates.'
  setTailLoom(group, new T.Vector3(), 0)
  return group
}

/**
 * Update while the lower tail panel is supported and the lamp coupler moves.
 * `panelOffset` is the actual lower-panel translation from its seated pose in
 * model world units; `disconnected` runs 0 (mated) to 1 (separated). The frame
 * connector pair follows the supported cover and remains mated. During
 * disconnection both halves stay at that supported position while the panel
 * half separates. Release axis/travel are visual cues, not confirmed geometry.
 */
export function setTailLoom(group: T.Object3D, panelOffset: T.Vector3, disconnected: number): void {
  const data = group.userData.tailLoom as TailLoomData | undefined
  if (!data || !panelOffset?.isVector3) return

  const d = clamp(disconnected)
  const offset = panelOffset.clone()
  if (data.lastOffset && data.lastOffset.distanceToSquared(offset) < 1e-8
      && Math.abs((data.lastDisconnected ?? -1) - d) < 1e-5) return

  // The pair follows the held cover without opening. On unplug, preserve the
  // current supported position; only the panel half moves along the schematic
  // connector axis. This avoids an invented snap-back or diagonal pull.
  data.frameHalf.position.copy(data.base).add(offset)
  data.panelHalf.position.copy(data.base).add(offset).addScaledVector(data.axis, 22 * d)

  const socketBack = data.frameHalf.position.clone().addScaledVector(data.axis, -16)
  const panelBack = data.panelHalf.position.clone().addScaledVector(data.axis, 16)
  const support = T.MathUtils.clamp(offset.length() / 60, 0, 1)
  const slack = 7 + support * 17 + d * 7
  replaceCurve(data.frameLead, bowed(data.frameRoot, socketBack, slack, 1), 1.35)
  replaceCurve(data.panelLead, bowed(panelBack, data.panelLamp.clone().add(offset), 4 + support * 4, -1), 1.35)

  data.frameHalf.userData.disconnected = d > 0.98
  data.panelHalf.userData.disconnected = d > 0.02
  group.userData.panelOffset = offset
  group.userData.disconnected = d
  data.lastOffset = offset
  data.lastDisconnected = d
}
