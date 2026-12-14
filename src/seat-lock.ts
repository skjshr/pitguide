import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {setHarnessLeadEnd} from './harness'

// Service manual 16.22–23 specifies the sequence, not the clock angle,
// bracket cross section or the travel. Only shown during this detail shot.
export const seatLockMount=[254,169,-60] as const
const V=T.Vector3
const easing=(v:number,a:number,b:number)=>T.MathUtils.smoothstep(v,a,b)

export function lockTiming(t:number,on:boolean){
 const turn=on?1-easing(t,.66,.74):easing(t,.36,.55)
 const lift=on?1-easing(t,.76,.884):easing(t,.13,.33)
 const tip=on?1-easing(t,.55,.66):easing(t,.57,.73)
 const focus=on?easing(t,.414,.54)*(1-easing(t,.91,.998)):easing(t,.015,.13)*(1-easing(t,.74,.83))
 return {turn,lift,tip,focus,inner:on?t<.745:t>.35}
}

export function seatLock(){
 const root=new T.Group()
 root.name='seat-lock-example'
 const material=(color:number,metalness=.55)=>new T.MeshStandardMaterial({color,metalness,roughness:.37})
 const metal=material(0xb5c4ca),rubber=material(0x222831,.03),lever=material(0x397591)
 const cable=material(0xe0aa49),tip=material(0xe25730)
 function box(x:number,y:number,z:number,w:number,h:number,d:number,m:T.Material){
  const mesh=new T.Mesh(new RoundedBoxGeometry(w,h,d,3,.68),m)
  mesh.position.set(x,y,z)
  root.add(mesh)
 }
 function pin(parent:T.Group,z:number,r:number,len:number,m:T.Material){
  const mesh=new T.Mesh(new T.CylinderGeometry(r,r,len,28),m)
  mesh.rotation.x=Math.PI/2
  mesh.position.z=z
  parent.add(mesh)
 }
 // Both pieces are attached to the panel backing. Leave the open top of
 // the ferrule holder and the lever slot readable from the inside.
 box(0,-3,-7,54,20,2.5,rubber)
 box(14,-4,-2,6,2,10,metal)
 box(14,0,-4.5,6,8,2.5,metal)
 box(14,0,4.5,6,8,2.5,metal)
 box(-11,-5,-5,22,11,1.6,lever)
 box(-18,0,0,3.5,13,7,lever)
 box(-11,-5,0,12,3.5,7,lever)
 box(-7.2,-1.9,0,3.6,1.55,7,lever)
 box(-7.2,1.9,-2.5,3.6,1.55,1.6,lever)
 box(-7.2,1.9,2.5,3.6,1.55,1.6,lever)
 const barrel=new T.Group()
 barrel.name='seat-lock-tip'
 pin(barrel,0,3.1,8,tip)
 pin(barrel,4.1,2.4,.5,metal)
 root.add(barrel)
 const ferrule=new T.Group()
 ferrule.name='seat-lock-sleeve'
 ferrule.rotation.y=Math.PI/2
 pin(ferrule,0,3,11,metal)
 pin(ferrule,-5.4,3.55,1,cable)
 pin(ferrule,6,3.3,4,rubber)
 root.add(ferrule)
 const wire=new T.Mesh(new T.CylinderGeometry(.78,.78,1,12),cable)
 wire.name='seat-lock-wire'
 root.add(wire)
 const sheath=new T.Mesh(new T.BufferGeometry(),rubber)
 sheath.name='seat-lock-route'
 sheath.userData.routePoints=[[165,-28,62],[95,-9,38],[70,-4,21],[51,10,16],[35,3,0],[20,0,0]]
 sheath.userData.routeRadius=2.45
 root.add(sheath)
 root.visible=false
 return root
}

export function poseSeatLock(root:T.Group,t:number,on:boolean){
 const {turn,lift,tip}=lockTiming(t,on)
 const barrel=root.getObjectByName('seat-lock-tip')!
 const sleeve=root.getObjectByName('seat-lock-sleeve')!
 const wire=root.getObjectByName('seat-lock-wire')!
 const angle=.32*lift+.54*turn
 const axis=new V(Math.cos(angle),Math.sin(angle),0)
 barrel.position.set(-12.4,9*tip,8*tip)
 barrel.rotation.z=angle
 sleeve.position.copy(barrel.position).addScaledVector(axis,26.4)
 sleeve.quaternion.setFromUnitVectors(new V(0,0,1),axis)
 wire.position.copy(barrel.position).lerp(sleeve.position,.5)
 wire.scale.y=26.4
 wire.quaternion.setFromUnitVectors(new V(0,1,0),axis)
 setHarnessLeadEnd(root,'seat-lock-route',sleeve.position.clone().addScaledVector(axis,7))
}
