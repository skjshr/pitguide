import * as T from 'three'
import {connector} from './hardware'
import {noseRetainer} from './nose-retainer'
import {updateTube} from './harness'

type Project = (x: number, h: number, d: number) => T.Vector3
type Route = { mesh: T.Mesh; points: [number, number, number][]; radius:number; last?: number; kind: 'sensor-fixed' | 'sensor-plug' | 'detach' }
type LoomData = {
  routes: Route[]
  plugs: { plug:T.Object3D; lock:T.Object3D; rest:number }[]
  project: Project
  tie:ReturnType<typeof noseRetainer>
}

const clamp = (n: number) => T.MathUtils.clamp(Number.isFinite(n) ? n : 0, 0, 1)
const black = () => new T.MeshStandardMaterial({ color: 0x17191c, roughness: 0.82, metalness: 0.02 })

function tube(group: T.Group, project: Project, points: [number, number, number][], radius: number, name: string, kind: Route['kind']) {
  const material = black()
  const curve = new T.CatmullRomCurve3(points.map(p => project(...p)))
  const mesh = new T.Mesh(new T.TubeGeometry(curve, 28, radius, 7, false), material)
  mesh.name = name
  group.add(mesh)
  const route: Route = { mesh, points, radius, kind }
  return route
}

function rebuild(route: Route, project: Project, sign: number, amount: number) {
  if(route.last===amount)return
  route.last=amount
  const pts = route.points.map(p => [...p] as [number, number, number])
  if (route.kind === 'sensor-plug') {
    // The wire begins at the moving plug's back face; the rest bends as slack.
    pts[0] = [route.points[0][0] + 13 * amount, route.points[0][1], route.points[0][2]]
  } else if (route.kind === 'detach' && route.mesh.name === 'nose-loom-trunk') {
    // Keep the guide fixed. Move the retained span clear of the guide, then
    // return to the unchanged connector branch point at index 5.
    for (const [i, inward] of [[1, 20], [2, 12], [3, 8], [4, 4]] as const) {
      pts[i][2] = route.points[i][2] - sign * inward * amount
    }
  } else if (route.kind === 'detach' && route.mesh.name === 'horn-lead-schematic') {
    // Its origin follows the same moved trunk point; the free end stays put.
    const inward = [12, 8, 4, 0]
    pts.forEach((p, i) => { p[2] = route.points[i][2] - sign * inward[i] * amount })
  }
  const path = pts.map(p => project(...p))
  if(route.kind==='sensor-plug'){
    // The far end stays on the lamp housing. Bow the loose lead away
    // from its neighbour, keeping its illustrated length through a seek.
    const a=path[0], b=path[path.length-1]
    const bend=new T.Vector3(0,route.mesh.name.startsWith('map-')?-1:1,0)
    const curveAt=(depth:number)=>new T.CatmullRomCurve3([
      a, a.clone().add(new T.Vector3(5,0,0)),
      a.clone().lerp(b,.52).addScaledVector(bend,depth),b,
    ])
    const target=project(...route.points[0]).distanceTo(b)+3
    let lo=0,hi=target
    for(let i=0;i<12;i++){
      const mid=(lo+hi)/2
      if(curveAt(mid).getLengths(28)[28]<target)lo=mid
      else hi=mid
    }
    updateTube(route.mesh,curveAt((lo+hi)/2),route.radius,28)
  }else updateTube(route.mesh,new T.CatmullRomCurve3(path),route.radius,28)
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
  const plugs: LoomData['plugs'] = []


  // One schematic bundle and one retaining point per side follow the manual's
  // left/right tie counts. These routes and clip locations are not measured.
  const trunk: [number, number, number][] = s > 0
    ? [[987, 263, 103], [1001, 258, 91], [1015, 251, 78], [1043, 247, 64], [1068, 242, 47], [1087, 238, 31]]
    : [[987, 263, -103], [1001, 258, -91], [1015, 251, -78], [1043, 247, -64], [1068, 242, -47], [1087, 238, -31]]
  routes.push(tube(group, position, trunk, 2.2, 'nose-loom-trunk', 'detach'))
  // Continue the harness outside the close-up. The harness ends and
  // mounting details beyond the illustrated bend are not shown.
  routes.push(tube(group,position,[trunk[0],[970,272,114*s],[940,299,121*s],[896,344,110*s]],
    2.2,'loom-continuation','sensor-fixed'))

  // The manual describes one MAP sensor plug and one headlamp plug total.
  // Keep them in one assembly (right-side illustration) instead of mirroring
  // duplicate connector pairs onto both sides.
  if (s > 0) {
    for (const [name,x,h,d,color] of [
      ['map-sensor',1098,236,45,0x26acbc],
      ['headlamp',1114,230,17,0xf9aa30],
    ] as const) {
      // The same illustrative sealed plug as the indicator. Keep opaque
      // faces: neither the connector family nor the pin count is confirmed.
      const joint=connector()
      joint.name=name+'-pair-estimate'
      joint.rotation.y=Math.PI/2
      joint.position.copy(position(x,h,d))
      const plug=joint.getObjectByName('plug')!,lock=joint.getObjectByName('lock')!
      for(const part of ['socket-shell','socket-rim','lock']){
        const item=joint.getObjectByName(part) as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>
        item.material.color.setHex(color)
      }
      group.add(joint)
      plugs.push({plug,lock,rest:lock.position.y})
      const socketBack:[number,number,number]=[x-18/unit,h,d]
      const plugBack:[number,number,number]=[x+18/unit,h,d]
      if (name === 'map-sensor') {
        // Fixed receiver loom ends at the socket's back face. A separate lead
        // starts at the removable plug's back face, so no tube crosses either body.
        routes.push(tube(group, position,
          [[1087, 238, 31], [1081, 237, 40], socketBack], 1.45, 'map-socket-lead-schematic', 'sensor-fixed'))
        routes.push(tube(group, position,
          [plugBack, [1145, 239, 65]], 1.45, 'map-plug-lead-schematic', 'sensor-plug'))
      } else {
        routes.push(tube(group, position,
          [[1087, 238, 31], [1095, 236, 25], [1098, 233, 19], socketBack], 1.65, 'lamp-socket-lead-schematic', 'sensor-fixed'))
        routes.push(tube(group, position,
          [plugBack, [1157, 240, 9]], 1.65, 'lamp-plug-lead-schematic', 'sensor-plug'))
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
  const tie=noseRetainer(position(...clipAt),position(...trunk[2]).sub(position(...trunk[0])),sign)
  group.add(tie.root)

  group.userData.noseLoom = { routes, plugs, project: position, tie } satisfies LoomData
  group.userData.evidence = 'Service Manual 16.30-31 supports one tie per side and one MAP plus one headlamp connection total; shapes/routes/positions are schematic estimates.'
  return group
}

// Map sensor first, then headlamp. Order, spacing, colors and latch travel
// illustrate two distinct tasks; check the physical locks before touching.
export function nosePairStroke(on:boolean,t:number,index:number) {
  const u=clamp((t-(index===0?.075:.535))/.39)
  const ease=(a:number,b:number)=>T.MathUtils.smoothstep(u,a,b)
  if(on)return {gap:1-ease(.11,.79),press:ease(.46,.7)*(1-ease(.74,.84)),u}
  return {gap:ease(.26,.83),press:ease(.07,.24)*(1-ease(.66,.9)),u}
}

export function setNoseLoom(group:T.Object3D,sign:number,sensor:number,detached:number,action?:{on:boolean;t:number},opened=detached):void {
  const data = group.userData.noseLoom as LoomData | undefined
  if(!data || (sign!==1&&sign!==-1))return
  data.tie.pose(clamp(opened))
  const unit=data.project(1,0,0).distanceTo(data.project(0,0,0))
  for (const route of data.routes) {
    const moving=route.kind==='sensor-plug'
    const branch=route.mesh.name.startsWith('map-')?0:1
    const gap=action?nosePairStroke(action.on,action.t,branch).gap:clamp(sensor)
    rebuild(route,data.project,sign,route.kind==='detach'?clamp(detached):moving?gap:0)
  }
  data.plugs.forEach(({plug,lock,rest},i)=>{
    const {gap,press}=action?nosePairStroke(action.on,action.t,i):{gap:clamp(sensor),press:0}
    lock.position.y=rest-2.1*press
    plug.position.z=13*unit*gap
    plug.userData.disconnected=gap>.5
  })
}
