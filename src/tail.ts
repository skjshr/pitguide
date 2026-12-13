import * as T from 'three'

// Registered side-profile landmarks (front X, up H) for the 2014 Daytona 675 R.
// The source image provides silhouette only; section depth and hidden returns
// are visual estimates, not factory dimensions.
const scale = 1375 / 845
const at = (x: number, h: number, z: number) =>
  new T.Vector3(x - 260, 533 - h, z).multiplyScalar(scale)

type Station = { x: number; top: number; lower: number; halfWidth: number }
const stations: Station[] = [
  { x: 139, top: 112, lower: 119, halfWidth: 28 },
  { x: 165, top: 118, lower: 137, halfWidth: 51 },
  { x: 190, top: 124, lower: 152, halfWidth: 71 },
  { x: 226, top: 133, lower: 177, halfWidth: 80 },
  { x: 264, top: 141, lower: 196, halfWidth: 84 },
  { x: 302, top: 153, lower: 216, halfWidth: 88 },
  { x: 340, top: 172, lower: 237, halfWidth: 94 },
  { x: 378, top: 201, lower: 245, halfWidth: 97 },
  { x: 408, top: 226, lower: 247, halfWidth: 96 },
  { x: 431, top: 243, lower: 246, halfWidth: 92 },
]

function color(hex: number, roughness: number, metalness = 0.08) {
  return new T.MeshStandardMaterial({
    color: hex, roughness, metalness, side: T.DoubleSide,
  })
}

function patch(
  group: T.Group,
  name: string,
  material: T.Material,
  rows: number,
  columns: number,
  point: (u: number, v: number) => T.Vector3,
) {
  const vertices: number[] = []
  const indices: number[] = []
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= columns; j++) {
      vertices.push(...point(i / rows, j / columns).toArray())
      if (i && j) {
        const k = i * (columns + 1) + j
        indices.push(k - columns - 2, k - 1, k, k - columns - 2, k, k - columns - 1)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const mesh = new T.Mesh(geometry, material)
  mesh.name = name
  group.add(mesh)
  return mesh
}

function interpolate(x: number, key: 'top' | 'lower' | 'halfWidth') {
  const i = Math.max(0, stations.findIndex(s => s.x >= x) - 1)
  const a = stations[i]
  const b = stations[Math.min(i + 1, stations.length - 1)]
  const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x)
  return a[key] + (b[key] - a[key]) * t
}

/** Build one side of the tail side cover. side=1 is rider-right, -1 rider-left. */
export function tail(side: number) {
  const sign = side < 0 ? -1 : 1
  const group = new T.Group()
  group.name = `Daytona 675 R tail side ${sign > 0 ? 'R' : 'L'}`

  const pearl = color(0xf2f3f2, 0.25, 0.12)
  pearl.name = 'tail pearl white painted outer shell'
  const inner = color(0x222329, 0.54, 0.08)
  inner.name = 'tail panel dark inner return'
  const red = color(0xc91522, 0.31, 0.08)
  red.name = 'tail red lower graphic'
  const graphite = color(0x17191d, 0.35, 0.14)
  graphite.name = 'tail black graphic and vent'
  const grey = color(0x41444a, 0.4, 0.12)
  grey.name = 'tail vent inner shade'

  // Outer painted skin and inset inner face form a thin closed fairing shell.
  const offset = (v: number) => 3.2 * Math.sin(Math.PI * v) - 6 * v ** 4
  patch(group, 'tail painted outer surface', pearl, 60, 16, (u, v) => {
    const x = stations[0].x + u * (stations[stations.length - 1].x - stations[0].x)
    const h = interpolate(x, 'top') + (interpolate(x, 'lower') - interpolate(x, 'top')) * v
    const z = sign * (interpolate(x, 'halfWidth') + offset(v))
    return at(x, h, z)
  })
  patch(group, 'tail inner return', inner, 60, 12, (u, v) => {
    const x = stations[0].x + u * (stations[stations.length - 1].x - stations[0].x)
    const h = interpolate(x, 'top') + 2 + (interpolate(x, 'lower') - interpolate(x, 'top') - 4) * v
    const z = sign * Math.max(4, interpolate(x, 'halfWidth') + offset(v) - 3)
    return at(x, h, z)
  })

  // Roll the shell back towards the base under each cushion.
  for (const edge of [0,1]) {
    patch(group,'tail rolled edge',pearl,60,6,(u,v)=>{
      const x=139+292*u
      const h=interpolate(x,edge?'lower':'top')
      return at(x,h+(edge?-1:1)*v*v*6,sign*(interpolate(x,'halfWidth')+offset(edge)-v*18))
    })
  }
  for(const [i,material] of [graphite,red].entries()){
    patch(group,'upper tail stripe',material,36,2,(u,v)=>{
      const x=174+124*u
      const h=interpolate(x,'top')+2+(i+v)*(1+u*4)
      return at(x,h,sign*(interpolate(x,'halfWidth')+3.9))
    })
  }
  // Shallow dark vent inset on the rearward upper flank, visible in the
  // registered profile. Its depth and exact perimeter are inferred.
  patch(group, 'tail flank vent bezel', graphite, 28, 5, (u, v) => {
    const x = 246 + 72 * u
    const h = 162 + 33 * u + (v - .5) * (4+9*u)
    return at(x, h, sign * (interpolate(x, 'halfWidth') + 3.2))
  })
  patch(group, 'tail flank vent shadow', grey, 28, 5, (u, v) => {
    const x = 250 + 65 * u
    const h = 164 + 30 * u + (v - .5) * (2+7*u)
    return at(x, h, sign * (interpolate(x, 'halfWidth') + 3.8))
  })

  return group
}
