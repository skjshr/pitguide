import * as T from 'three'
import type {State} from './motion'
import type {Shot} from './shots'

// Stay on each side through both screws. Cross in front of the guard
// only during the gap between passes. All shot coordinates are in the
// registered wheelbase grid, not surveyed access directions.
export function frontShot(r:State):Shot{
 const ease=T.MathUtils.smoothstep
 const t=r.t
 if(r.k==='fend-front-view'){
  const a=ease(t,.1,.9)
  return {center:[805+250*a,386+32*a,0],dir:[.42+.16*a,.21,1],span:1330-921*a}
 }
 if(r.k==='fend-hose'){
  const close=ease(t,.08,.29)*(1-ease(t,.74,.98))
  return {center:[989-9*close,391-9*close,0],dir:[-.83,1.04,.96-.24*ease(t,.28,.72)],span:267-88*close}
 }
 const n=r.amount('fend-front')
 const firstPass=r.on&&(r.step.clip?.to??t)<=.59
 const cross=r.on?(firstPass?ease(t,.393,.459):ease(t,.747,.816)):ease(t,.313,.409)
 const opening=r.on?firstPass?ease(t,.203,.282):ease(t,.59,.642):ease(t,.007,.09)
 const closing=r.on?(firstPass?ease(t,.551,.59):ease(t,.939,1)):ease(t,.625,.721)
 const sweep=opening*(1-closing)
 const side=Math.cos(cross*Math.PI)
 const angle=sweep*(.95*side-.28)+.28+.65*n
 const base=new T.Vector3(1092+101*n,418+44*n,0)
 const near=new T.Vector3(1104,447,57*side)
 const dir=new T.Vector3(Math.cos(angle),.18+.14*(1-sweep),Math.sin(angle))
 const wide=372+228*n
 const centre=base.lerp(near,sweep)
 let span=T.MathUtils.lerp(wide,(firstPass?211:184)+Math.sin(cross*Math.PI)*93,sweep)
 // Aim from the trailing side so the driver travels into free screen
 // space. Follow the shoulder instead of orbiting between intersections.
 for(const fixing of r.list){
  const {u,n:withdrawn,hand}=r.bolt(fixing)
  if(u<=0||u>=1)continue
  const blend=ease(u,0,.24)*(1-ease(u,.78,1))
  const [x,h,z]=fixing.position
  const sign=fixing.side==='L'?-1:1
  const lead=(hand?4:14)+withdrawn*24
  centre.lerp(new T.Vector3(x,h,z+sign*lead),blend)
  dir.lerp(new T.Vector3(-.62,.14,sign),blend)
  span=T.MathUtils.lerp(span,hand?104:86,blend)
 }
 return {center:centre.toArray(),dir:dir.toArray(),span}
}
