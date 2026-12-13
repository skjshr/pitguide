import * as T from 'three'

type Project = (x: number, h: number, d: number) => T.Vector3
type Route = { mesh: T.Mesh; points: [number, number, number][]; end: number[]; kind: 'sensor-fixed' | 'sensor-plug' | 'detach' }
type LoomData = {
  routes: Route[]
  retainers: { object: T.Object3D; base: [number, number, number] }[]
  plugs: { object: T.Object3D; base: [number, number, number] }[]
  project: Project
}

const clamp = (n: number) => T.MathUtils.clamp(Number.isFinite(n) ? n : 0, 0, 1)
const black = () => new T.MeshStandardMaterial({ color: 0x17191c, roughness: 0.82, metalness: 0.02 })

function tube(group: T.Group, project: Project, points: [number, number, number][], radius: number, name: string, kind: Route['kind']) {
  const material = black()
  const curve = new T.CatmullRomCurve3(points.map(p => project(...p)))
  const mesh = new T.Mesh(new T.TubeGeometry(curve, 28, radius, 7, false), material)
  mesh.name = name
  group.add(mesh)
  const route: Route = { mesh, points, end: [...points[points.length - 1]], kind }
  return route
}

function rebuild(route: Route, project: Project, sign: number, amount: number) {
  const pts = route.points.map(p => [...p] as [number, number, number])
  if (route.kind === 'sensor-plug') {
    // The wire begins at the moving plug's back face; the rest bends as slack.
    pts[0] = [route.points[0][0] + 20 * amount, route.points[0][1], route.points[0][2]]
  } else if (route.kind === 'detach' && route.mesh.name === 'nose-loom-trunk') {
    // Keep both ends fixed. Flex the span after the stationary clip, then
    // return to the unchanged connector branch point at index 5.
    for (const [i, inward] of [[1, 20], [2, 12], [3, 8], [4, 4]] as const) {
      pts[i][2] = route.points[i][2] - sign * inward * amount
    }
  } else if (route.kind === 'detach' && route.mesh.name === 'horn-lead-schematic') {
    // Its origin follows the same moved trunk point; the free end stays put.
    const inward = [12, 8, 4, 0]
    pts.forEach((p, i) => { p[2] = route.points[i][2] - sign * inward[i] * amount })
  }
  const curve = new T.CatmullRomCurve3(pts.map(p => project(...p)))
  const old = route.mesh.geometry
  route.mesh.geometry = new T.TubeGeometry(curve, 28, route.kind.startsWith('sensor') ? 1.5 : 2, 7, false)
  old.dispose()
}

/**
 * Schematic wiring behind one side of the nose. Service Manual 16.30–31
 * supports the presence of one cable tie per side and one MAP plus one
 * headlamp connection total. Exact connector shapes, lock directions,
 * routes, and coordinates are not established by the available references.
 * `position` converts the project's (x,h,d) projection coordinates to Three.
 */
export function noseLoom(sign: number, position: Project): T.Group {
  if (sign !== 1 && sign !== -1) throw new RangeError('nose loom sign must be +1 (right) or -1 (left)')
  // The diagram grid is in reference pixels. All mesh dimensions use mm.
  const unit=position(1,0,0).distanceTo(position(0,0,0))
  const s = sign
  const group = new T.Group()
  group.name = s > 0 ? 'nose-loom-right-estimate' : 'nose-loom-left-estimate'
  const routes: Route[] = []
  const retainers: LoomData['retainers'] = []
  const plugs: LoomData['plugs'] = []

  const box = (size: [number, number, number], at: [number, number, number], color = 0x25292d) => {
    const mesh = new T.Mesh(new T.BoxGeometry(...size), new T.MeshStandardMaterial({ color, roughness: 0.66, metalness: 0.06 }))
    mesh.position.copy(position(...at))
    group.add(mesh)
    return mesh
  }

  // One schematic bundle and one retaining point per side follow the manual's
  // left/right tie counts. These routes and clip locations are not measured.
  const trunk: [number, number, number][] = s > 0
    ? [[987, 263, 103], [1001, 258, 91], [1015, 251, 78], [1043, 247, 64], [1068, 242, 47], [1087, 238, 31]]
    : [[987, 263, -103], [1001, 258, -91], [1015, 251, -78], [1043, 247, -64], [1068, 242, -47], [1087, 238, -31]]
  routes.push(tube(group, position, trunk, 2.2, 'nose-loom-trunk', 'detach'))

  // The manual describes one MAP sensor plug and one headlamp plug total.
  // Keep them in one assembly (right-side illustration) instead of mirroring
  // duplicate connector pairs onto both sides.
  if (s > 0) {
    for (const [name, at, receiverAt, color] of [
      ['map-sensor', [1102, 236, 45], [1092, 236, 45], 0x337a87],
      ['headlamp', [1118, 230, 17], [1108, 230, 17], 0xb17a2e],
    ] as [string, [number, number, number], [number, number, number], number][]) {
      // Colored receiver/plug blocks show which half stays with the loom.
      // Contact layout and latch type remain schematic, not a parts claim.
      const receiver = box([12*unit, 9, 10], receiverAt, color)
      receiver.name = `${name}-fixed-receiver-estimate`
      const face = box([1, 4, 5], [receiverAt[0] + 6, receiverAt[1], receiverAt[2]], color === 0x337a87 ? 0x49b5c4 : 0xf0b34c)
      face.name = `${name}-receiver-face-estimate`
      const plug = new T.Group()
      plug.position.copy(position(...at))
      plug.name = `${name}-connector-schematic`
      group.add(plug)
      const body = new T.Mesh(new T.BoxGeometry(8*unit, 7, 8), new T.MeshStandardMaterial({ color: 0x292e32, roughness: 0.66, metalness: 0.06 }))
      plug.add(body)
      const keyColor = color === 0x337a87 ? 0x49b5c4 : 0xf0b34c
      const key = new T.Mesh(new T.BoxGeometry(2, 1, 4), new T.MeshStandardMaterial({ color: keyColor, roughness: 0.58, metalness: 0.08 }))
      key.position.set(0, 3.4, 0)
      key.name = `${name}-plug-key-estimate`
      plug.add(key)
      plugs.push({ object: plug, base: at })

      const socketBack = [receiverAt[0] - 5.8, receiverAt[1], receiverAt[2]] as [number, number, number]
      const plugBack = [at[0] + 3.8, at[1], at[2]] as [number, number, number]
      if (name === 'map-sensor') {
        // Fixed receiver loom ends at the socket's back face. A separate lead
        // starts at the removable plug's back face, so no tube crosses either body.
        routes.push(tube(group, position,
          [[1087, 238, 31], [1084, 237, 36], socketBack], 1.45, 'map-socket-lead-schematic', 'sensor-fixed'))
        routes.push(tube(group, position,
          [plugBack, [1132, 246, 58], [1145, 239, 65]], 1.45, 'map-plug-lead-schematic', 'sensor-plug'))
      } else {
        routes.push(tube(group, position,
          [[1087, 238, 31], [1095, 236, 25], [1098, 233, 19], socketBack], 1.65, 'lamp-socket-lead-schematic', 'sensor-fixed'))
        routes.push(tube(group, position,
          [plugBack, [1149, 234, 13], [1157, 240, 9]], 1.65, 'lamp-plug-lead-schematic', 'sensor-plug'))
      }
    }
  } else {
    // Horn lead is noted by Service Manual 16.31; the exact connector is not
    // established here, so this remains a plain wire route without a plug.
    routes.push(tube(group, position,
      [[1015, 251, -78], [1031, 248, -65], [1050, 244, -50], [1065, 240, -40]],
      1.7, 'horn-lead-schematic', 'detach'))
  }

  const clipAt: [number, number, number] = [1001, 258, 91 * s]
  const clip = box([10, 9, 7], clipAt, 0x30353a)
  clip.name = 'nose-loom-estimated-retainer'
  retainers.push({ object: clip, base: clipAt })

  group.userData.noseLoom = { routes, retainers, plugs, project: position } satisfies LoomData
  group.userData.evidence = 'Service Manual 16.30-31 supports one tie per side and one MAP plus one headlamp connection total; shapes/routes/positions are schematic estimates.'
  return group
}

/** Apply the sensor disconnect and side-retainer release stages independently. */
export function setNoseLoom(group: T.Object3D, sign: number, sensor: number, detached: number): void {
  const data = group.userData.noseLoom as LoomData | undefined
  if (!data || (sign !== 1 && sign !== -1)) return
  const sense = clamp(sensor)
  const release = clamp(detached)
  data.routes.forEach(route => rebuild(route, data.project, sign, route.kind.startsWith('sensor') ? sense : release))
  // Retainers stay fixed to the cowl; only the harness beyond them flexes.
  data.retainers.forEach(({ object }) => { object.rotation.set(0, 0, 0) })
  data.plugs.forEach(({ object, base }) => {
    const moved = data.project(base[0] + 20 * sense, base[1], base[2])
    object.position.copy(moved)
    object.userData.disconnected = sense > 0.5
  })
}
