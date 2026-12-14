import * as T from 'three'
import {hoseRelease,setBrakeLink} from './front-hose'
import {setNoseLoom} from './nose-loom'
import {tieState} from './nose-retainer'
import {indicatorLead} from './indicator-lead'
import {trimPose} from './trim-motion'
import {setHarnessLeadEnd} from './harness'
import type {Step,Phase} from './types'
import {anchors,targets,studPosition,type Anchor} from './catalog/vehicle'
import {pos,delta,vec,upZ,type Model} from './model'
import {exteriorMotion,exteriorTransform} from './exterior'
import {alias} from './shots'
export {focus,whole,type Shot} from './shots'
import {setTailLoom} from './tail-loom'
import {poseSeatLock} from './seat-lock'

export const ease=(t:number,a=0,b=1)=>T.MathUtils.smoothstep(t,a,b)
export const duration=(s:Step,p:Phase)=>s.clip?s.clip.seconds:alias(s.motion)==='fend-front'?(p==='on'?26:20):s.motion==='nose'?(p==='on'?19:14):s.motion==='sensor'?14:s.motion==='loomr'||s.motion==='looml'&&p==='on'?16:s.motion==='looml'||s.motion==='rubber'?10:s.motion==='fend-hose'?11:alias(s.motion)==='fend-chain'?(p==='on'?21:17):s.motion==='chain-check'?7:s.motion==='indy'?10:s.motion==='mirror'?24:s.motion==='tail-08'?14:s.motion==='tail-07'&&p==='off'?13:s.motion==='rad'?8:Math.max(s.motion==='indicator'?8:6,3+2.25*targets(s,p).length)
// Most fixings are stationary during a step. Share their endpoint
// records, keeping fractional sibling motions on the regular path.
type BoltPose=Readonly<{active:boolean,u:number,n:number,hand:boolean,turn?:number,cover?:number}>
const seated=Object.freeze({active:false,u:0,n:0,hand:false})
const removed=Object.freeze({active:false,u:0,n:1,hand:false})
type AnchorFrame={axis:T.Vector3,orientation:T.Quaternion}
const anchorFrames=new WeakMap<Anchor,AnchorFrame>()
function anchorFrame(a:Anchor):AnchorFrame{
 let frame=anchorFrames.get(a)
 if(frame)return frame
 const axis=vec(a.axis)
 frame={axis,orientation:new T.Quaternion().setFromUnitVectors(upZ,axis)}
 anchorFrames.set(a,frame)
 return frame
}
// Per-frame state() is called from the animation loop. Keep step-derived
// lookups with the stable guide rows instead of rebuilding/scanning them on
// every frame.
type StepLookups={moves:Set<string>,index:Map<string,number>}
const stepLookups=new WeakMap<Step[],StepLookups>()
const targetLookups=new WeakMap<Step,{off:Anchor[],on:Anchor[]}>()
function lookups(steps:Step[]):StepLookups{
 let cached=stepLookups.get(steps)
 if(cached)return cached
 const moves=new Set<string>(),index=new Map<string,number>()
 for(let i=0;i<steps.length;i++){
  const step=steps[i],m=alias(step.motion)
  moves.add(m)
  if(step.side==='C'||step.side==='B'){
   for(const side of ['C','R','L']){const key=m+'|'+side;if(!index.has(key))index.set(key,i)}
  }else {const key=m+'|'+step.side;if(!index.has(key))index.set(key,i)}
 }
 cached={moves,index};stepLookups.set(steps,cached);return cached
}
// Mirror service is staged per side. Timing and travel are illustrative.
const mirrorStart=(side:string)=>side==='L'?.52:.02
function mirrorSlot(on:boolean,index:number,cap:boolean){
 const from=mirrorStart(index<2?'R':'L')+(cap?(on?.302:.045):(on?.115:.195))
 const duration=cap?.075:.093
 const start=from+index%2*duration
 return {from:start,to:start+duration}
}
export function state(steps:Step[],phase:Phase,i:number,t:number){
 const step=steps[i], k=alias(step.motion),on=phase==='on'
 const clip=step.clip,progress=t
 if(clip)t=clip.from+(clip.to-clip.from)*progress
 let targetPair=targetLookups.get(step)
 if(!targetPair){targetPair={off:targets(step,'off'),on:targets(step,'on')};targetLookups.set(step,targetPair)}
 const list=targetPair[phase]
 const {moves,index}=lookups(steps)
 const staged=['seat','guard','high','low','mirror','glass','fend-chain','fend-rear','fend-front','fend-front-hole','tail-03','tail-04','tail-09']
 // Hold the shell still during the camera handoff from the upper slots
 // to the lower grommet. Motion is sampled identically by Blender and WebGL.
 const q=on&&k==='stud'
  ?.46*ease(t,.09,.405)+.06*ease(t,.42,.65)+.48*ease(t,.68,.95)
  :ease(t,.14,.93)
 const frontHand=on&&k==='fend-front'&&(clip?.to??t)<=.59
 const hanger=on&&k==='tail-03'
 const join=on&&k==='both'
 const stages=new Map<string,number>()
 // Stable IDs also support a separately bundled vehicle catalog.
 const serials=new Map(list.map((a,j)=>[a.key,j]))
 const serial=(a:Anchor)=>serials.get(a.key)??-1
 const start=on&&staged.includes(k)?.36:on&&k==='indicator'?.23:.16
 const stop=!on&&(staged.includes(k)||k==='indicator')?.68:.91
 const segment=(index:number)=>{
  if(index<0||index>=list.length||k==='rad')return
  // A single ordered timeline controls point selection, the direction
  // arrows, the camera and the narrated action. Times are chapter fractions.
  if(k==='tail-06')return index?{from:.52,to:.96}:{from:.08,to:.52}
  if(k==='tail-07'){
   if(on)return {from:.08,to:.92}
   return [{from:.04,to:.27},{from:.43,to:.60},{from:.60,to:.76},{from:.76,to:.94}][index]
  }
  if(k==='tail-08')return on?
   [{from:.025,to:.17},{from:.17,to:.295},{from:.295,to:.43},{from:.54,to:.745},{from:.745,to:.91}][index]:
   [{from:.13,to:.35},{from:.35,to:.74}][index]
  if(list[index].kind==='point')return
  if(k==='mirror')return mirrorSlot(on,index,false)
  if(k==='nose'){
   // Cross the bike while the camera is wide. After both threads catch,
   // start the torque pass from the side we are already looking at.
   const from=on?(t<.50?.06+.25*index:.52+.25*(1-index)):.105+.463*index
   return {from,to:from+(on?.164:.318)}
  }
  if(hanger){
   if(list[index].kind==='coupler')return {from:.82,to:.99}
   const width=(.71-start)/(list.length-1)
   return {from:start+index*width,to:start+(index+1)*width}
  }
  if(k==='fend-chain'){
   const from=on?((clip?.to??t)<=.62?.32:.65)+index*.165:.077+index*.31
   return {from,to:from+(on?.132:.256)}
  }
  if(k==='fend-rear'&&on){
   const from=(t<.65?.36:.67)+.092*index
   return {from,to:from+.092}
  }
  if(!on&&k==='fend-front'){
   const from=.078+.13*index+(index>=2?.057:0)
   return {from,to:from+.118}
  }
  if(on&&k==='fend-front'){
   // Start all four by hand, then make a separate pass with the tool.
   // Between the second and third head the camera can cross the fork.
   const from=(frontHand?.277:.601)+(frontHand?.066:.082)*index+(index>=2?.035:0)
   return {from,to:from+(frontHand?.066:.082)}
  }
  if(join){
   const from=t<.5?.08:.55
   return {from:from+.19*index,to:from+.19*(index+1)}
  }
  const width=(stop-start)/list.length
  return {from:start+index*width,to:start+(index+1)*width}
 }
 const sequence=(a:Anchor)=>{
  if(hanger){
   const slot=segment(serial(a))
   if(slot)return T.MathUtils.clamp((t-slot.from)/(slot.to-slot.from),0,1)
  }
  if(a.kind==='point'){
   const range=segment(serial(a))
   if(range)return T.MathUtils.clamp((t-range.from)/(range.to-range.from),0,1)
  }
  const u=(t-start)/(stop-start)*list.length-serial(a)
  return T.MathUtils.clamp(u,0,1)
 }
 function amount(m:string,side='C'){
  const id=m+side
  if(stages.has(id))return stages.get(id)!
  const j=index.get((on&&m==='tail-02'?'tail-03':m)+'|'+side)??-1
  let n=j<0?0:j<i?1:j>i?0:q
  if(j===i||(clip&&m===k)){
   // Show the two cockpit panels separately so each locating tongue can
   // be followed. The order on screen is illustrative.
   if(m==='lift'){
    const anchor=list.find(a=>a.side===side)
    if(anchor)n=ease(sequence(anchor),.09,.91)
   }
   if(staged.includes(m))n=on?ease(t,.15,.35):ease(t,.68,.96)
   if(on&&m==='tail-02')n=ease(t,.825,.941)
   // The lug transform already smooths each stroke separately. Do not ease
   // the composite path again or the camera will miss the middle lug.
   const stroke=(start:number,end:number)=>T.MathUtils.clamp((t-start)/(end-start),0,1)
   if(m==='tail-06')n=stroke(.08,.96)
   if(m==='tail-07')n=on?stroke(.08,.92):side==='L'?stroke(.43,.94):stroke(.04,.27)
   if(m==='tail-08')n=on?stroke(.025,.43):ease(t,.82,.98)
   if(m==='fend-chain')n=on?ease(t,.035,.294):ease(t,.665,.96)
   if(m==='fend-front'&&on)n=ease(t,.05,.257)
   // Pause clear of the seats. Check the leads before carrying away and
   // allow time to line up the four locators on the way back in.
   if(m==='rubber')n=on?.83*ease(t,.08,.46)+.17*ease(t,.65,.90)
                      :.17*ease(t,.16,.39)+.83*ease(t,.55,.91)
   if(m==='mirror'){
    const local=t-mirrorStart(side)
    n=on?ease(local,.012,.085):ease(local,.406,.469)
   }
   if(m==='indicator')n=on?ease(t,.05,.2):ease(t,.68,.96)
  }
  const val=j>=0&&on?1-n:n
  stages.set(id,val);return val
 }
 function shift(s:string){
  const sign=s==='L'?-1:1, hook=amount('hook',s),stud=amount('stud',s),free=amount('indicator',s)
  // Slide the upper locating lugs forward before seating the pin (16.29).
  // The two reaches are illustrative. Never drag the pin diagonally through the lip.
  // Bring the tips to the slot mouths while still supporting the panel.
  // Keep the last forward stroke separate from seating the lower stud.
  const rearward=on?.235*(1-ease(1-stud,0,.46))+.765*ease(hook,0,.38):hook
  const gap=on?1-ease(1-stud,.52,1):stud
  // Keep the upper tongue in the slot until the rearward stroke has
  // cleared it. Only then move the supported cowl out for the wiring.
  return delta(-40*rearward-25*free,-13*free,sign*(19*gap+34*ease(hook,.55,1)+318*free))
 }
 function panelPose(s:string){
  const sign=s==='L'?-1:1
  const anchor=pos(...studPosition(sign))
  const stud=amount('stud',s)
  const clearance=on?1-ease(1-stud,.52,1):stud
  // Use the same rigid-body transform for the two shells, loom and tabs.
  // Keep the top near its seats as the lower stud comes out. The small
  // inferred tilt is relaxed after both tabs have cleared the bridges.
  const angle=-sign*Math.asin(19/213)*clearance*(1-ease(amount('hook',s),.36,.82))
  const rotation=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),angle)
  const offset=shift(s).add(anchor).sub(anchor.clone().applyQuaternion(rotation))
  return {rotation,offset}
 }
 function bolt(a:Anchor):BoltPose{
  if(clip?.parked!==undefined&&a.motion===k)return clip.parked?removed:seated
  const active=serial(a)>=0&&k!=='rad'
  // The lower joint must already be aligned before either screw is
  // torqued. Keep a small standoff visible during the hand-start pass.
  if(active&&a.kind==='nut'){
   const local=(cap:boolean)=>{
    const {from,to}=mirrorSlot(on,serial(a),cap)
    return T.MathUtils.clamp((t-from)/(to-from),0,1)
   }
   const cap=local(true),nut=local(false)
   const hand=cap>0&&cap<1
   const cover=on?1-ease(cap,.13,.82):ease(cap,.14,.83)
   // Start by hand. Engage the socket only once the nut is on the stud.
   const turn=on?1-ease(nut,.55,.85):ease(nut,.16,.48)
   const n=turn*.18+.82*(on?1-ease(nut,.07,.38):ease(nut,.54,.88))
   return {active,u:hand?cap:nut,n,hand,turn,cover}
  }
  if(active&&k==='nose'){
   const {from,to}=segment(serial(a))!
   const u=T.MathUtils.clamp((t-from)/(to-from),0,1)
   const hand=on&&t<.5
   const n=on?hand?1-.88*ease(u,.07,.9):.12*(1-ease(u,.19,.79)):
    .31*ease(u,.18,.65)+.69*ease(u,.65,.91)
   return {active,u,n,hand}
  }
  if(active&&k==='fend-chain'){
   const {from,to}=segment(serial(a))!
   const u=T.MathUtils.clamp((t-from)/(to-from),0,1)
   const hand=on&&(clip?.to??t)<=.62
   const n=!on?ease(u,.214,.812):hand?1-.68*ease(u,.19,.814):.32*(1-ease(u,.218,.785))
   return {active,u,n,hand}
  }
  if(active&&(join||on&&(k==='fend-rear'||k==='fend-front'))){
   const {from,to}=segment(serial(a))!
   const u=T.MathUtils.clamp((t-from)/(to-from),0,1)
   const hand=k==='fend-front'?frontHand:t<(join?.5:.65)
   const gap=k==='fend-front'?.23:.08
   const n=hand?1-(1-gap)*ease(u,.08,.95):gap*(1-ease(u,.24,.82))
   return {active,u,n,hand}
  }
  const slot=active&&k==='fend-front'?segment(serial(a)):null
  const u=slot?T.MathUtils.clamp((t-slot.from)/(slot.to-slot.from),0,1):active?sequence(a):0
  if(active&&k==='fend-rear'&&!on){
   // Show the shaft emerging before moving the screw clear of the part.
   const threaded=16/47
   return {active,u,n:threaded*ease(u,.19,.67)+(1-threaded)*ease(u,.685,.95),hand:false}
  }
  const n=active?(on?1-ease(u,.03,.71):ease(u,.15,.84)):amount(a.motion,a.side)
  if(!active){
   if(n===0)return seated
   if(n===1)return removed
  }
  return {active,u,n,hand:false}
 }
 // The pointer and scrub bar use chapter time. Camera, screws and panel
 // share the continuous motion clock even when a chapter is opened directly.
 const chapterSegment=clip?(i:number)=>{
  const part=segment(i)
  if(!part)return
  const span=clip.to-clip.from
  return {from:(part.from-clip.from)/span,to:(part.to-clip.from)/span}
 }:segment
 return {k,step,list,on,amount,shift,panelPose,bolt,segment,chapterSegment,t,progress,moves}
}
export type State=ReturnType<typeof state>

// The arrow describes axial shell travel only. Lock actuation is separate.
export const couplerGap=(on:boolean,u:number,n:number)=>on?n:ease(u,.32,.86)
export function couplerMoving(r:State,a:Anchor){
 if(a.kind!=='coupler')return false
 const {active,u,n}=r.bolt(a)
 const gap=couplerGap(r.on,u,n)
 return active&&gap>0&&gap<1
}
const hardware=new Map(anchors.map(a=>[a.key,a]))
function exteriorPose(id:string,r:State){
 const last=exteriorMotion(id)
 if(!last)return null
 const side=id.endsWith('L')?'L':id.endsWith('R')?'R':'C'
 const offset=new T.Vector3(),rotation=new T.Quaternion()
 const panel=/^tail(Tongue)?[RL]$/.test(id)
 let pivot:T.Vector3|undefined
 const phases=panel?(side==='L'?['tail-07','tail-08']:['tail-06','tail-07']):[last]
 for(const phase of phases){
  const key=panel&&r.on&&side==='L'?'tail-08':phase
  const amount=r.amount(key,side)
  const value=exteriorTransform(id,phase,side,phase==='tail-08'&&r.on?ease(amount,.65,1):amount)
  if(!value)continue
  const [x,y,z]=value.offset
  offset.add(delta(x,-y,z))
  if(value.pivot){
   // Both stages share the installed front pivot. Compose pitch before
   // swing and translate the whole assembly in frame space only once.
   rotation.premultiply(new T.Quaternion().setFromEuler(new T.Euler(0,value.yaw??0,value.pitch??0,'YXZ')))
   pivot=pos(...value.pivot)

  }
 }
 if(pivot)offset.add(pivot.clone().sub(pivot.applyQuaternion(rotation)))
 return {offset,rotation,last,active:panel&&r.k==='tail-07'?side===(r.on||r.t<.35?'R':'L'):phases.includes(r.k)}
}
// Clearance illustration only. Keep the upper panel inside the fairing
// until clear of the lip. Test both tracks against the assembled shells.
// Estimated path. Clear the rolled front edge on the inboard side
// before moving forwards. Travel is shared by the arrows and the mesh.
export function infillTravel(motion:string,t:number,sign:number){
 if(motion!=='high')return delta(55*t,91*t,0)
 const forward=t*T.MathUtils.smoothstep(t,0,.22)
 return delta(100*forward,45*forward,-sign*34*(1-(1-t)**9))
}
// A clearance example. Seat the part over all three mounts before
// engaging any screw. The manual supplies no extraction vector.
export function huggerTravel(n:number,on:boolean){
 const slide=ease(n,on?.39:.33,1)
 return delta(-28*slide,-56*ease(n,0,on?.38:.32),-225*slide)
}
// Estimated path through the arch with independent refit alignment.
export function chainTravel(n:number,on:boolean){
 const slide=ease(n,0,on?.46:.41)
 const clear=ease(n,on?.36:.34,on?.84:.78)
 const out=ease(n,on?.78:.72,1)
 return delta(-187*slide-26*clear,-111*clear,-72*out)
}
export function cockpitTravel(n:number){
 // The short axial stroke seats the lamp. Carry height is illustrative.
 return delta(210*n,-15*ease(n,.32,.96),0)
}
export function frontTravel(n:number){
 // Model-space clearance illustration with wheel already out. Travel is
 // not a measured extraction vector. The movement eases off the mounts
 // before dropping into the free space below the nose.
 return delta(218*n,96*ease(n,.58,1),0)
}
export function pose(model:Model,r:State|null,mode:string,part:string){
 const {pieces,tools}=model
 for(const tool of tools.values())tool.visible=false
 const active=new Set<string>()
 const offset=new T.Vector3()
 const am=(m:string,s='C')=>r?.amount(m,s)??0
 for(const {id,group,mesh,home} of pieces){
  const side=id.endsWith('L')?'L':'R',s=side==='L'?-1:1
  mesh.position.copy(home)
  mesh.visible=true
  if(!r&&['nose','lampBack','noseStay'].includes(part)&&(mode==='solo'||mode==='explode')){
   const exploded=mode==='explode'
   const stay=['noseStay','lampSeats','mirrorPads'].includes(id)
   const lamp=id==='lampBack'||id==='lampPins'
   const fastener=id.startsWith('ex-nose-')&&group==='fastener'
   if(part==='nose'){
    mesh.visible=group==='nose'||id==='frontMask'||exploded&&(stay||fastener)
    if(exploded&&fastener)mesh.position.z+=s*58
    if(exploded&&stay)mesh.position.add(delta(-89,12,0))
   }else{
    mesh.visible=part==='lampBack'?lamp||exploded&&stay:stay||exploded&&lamp
    if(exploded&&lamp)mesh.position.add(delta(58,0,0))
   }
   continue
  }
  if(!r&&part==='front'&&(mode==='solo'||mode==='explode')){
   const link=hardware.get(id)
   const bolt=link?.motion==='fend-front'&&group==='fastener'
   mesh.visible=group==='front'||mode==='explode'&&bolt
   for(const child of mesh.children)if(child.name==='guard-witness')child.visible=false
   if(bolt)mesh.position.z+=s*61
   continue
  }
  if(id==='seatLockDetail'){
   mesh.visible=r?.k==='tail-08'
   if(mesh.visible&&r){
    const track=exteriorPose('tailL',r)!
    mesh.quaternion.copy(track.rotation)
    mesh.position.applyQuaternion(track.rotation).add(track.offset)
    poseSeatLock(mesh as T.Group,r.t,r.on)
   }
   continue
  }
  // On the bench the cowl is already off the bike. Use the same panel
  // geometry at its local origin and keep the frame loom on the vehicle.
  if(id.startsWith('noseWire')){
   mesh.visible=!!r&&(r.k==='sensor'?s>0:r.k==='loomr'||r.k==='looml'&&(r.on||s<0))
   if(mesh.visible&&r){
    const tie=tieState(r.k,r.on,r.t,s)
    setNoseLoom(mesh,s,am('sensor'),tie.release,r.k==='sensor'?r:undefined,tie.open)
    active.add(id)
   }
   continue
  }
  const frontService=r?.k==='fend-front-view'||r?.k==='fend-front'||r?.k==='fend-hose'
  if(id==='frontBrakeLink'){
   mesh.visible=!!frontService
   if(frontService&&r)setBrakeLink(mesh,pos,r.k==='fend-hose'?hoseRelease(r.t,r.on):am('fend-hose'))
   continue
  }
  if(id.startsWith('frontEar'))for(const child of mesh.children)if(child.name==='guard-witness')child.visible=!frontService
  if(frontService&&(id==='frontWheel'||/^detail-(Front twin|Wheel hubs|front tire)/i.test(id)||['side','rad','indicator','connector'].includes(group))){
   mesh.visible=false;continue
  }
  const lamp=id.startsWith('blinker')
  if(r?.k==='indy'){
   const regulatorSupport=id==='regL'||id==='regulatorBracketL'
   mesh.visible=side===r.step.side&&(lamp||(group==='side'&&!id.startsWith('harness')))
    ||r.step.side==='L'&&regulatorSupport
   if(!mesh.visible)continue
   // The lamp fastener shares the left regulator bracket's mounting point.
   // Keep both support parts fixed at their assembled model transforms.
   if(regulatorSupport){active.add(id);continue}
   const rest=mesh.userData.panelRest??=mesh.quaternion.clone()
   mesh.quaternion.copy(rest)
   if(lamp){
    // In the 10 s lamp-only guide, withdraw the screw in 0.4–3.2 s,
    // pull the lamp and lead in 3.3–8.8 s; install reverses that order:
    // seat the lamp by 6.9 s, then tighten from 7.0–9.6 s.
    const travel=r.on?1-ease(r.t,.12,.69):ease(r.t,.33,.88)
    const pull=delta(0,0,s*72*travel)
    mesh.position.add(pull)
    indicatorLead(mesh,s,Math.abs(pull.z),r.on?1-ease(r.t,.7,.96):ease(r.t,.04,.32))
    active.add(id)
   }
   continue
  }
  if(lamp)indicatorLead(mesh,s,null)
  const isPanel=group==='side'||group==='indicator'
  const a=hardware.get(id.replace(/^well-/,''))
  if(!r&&(part==='rear'||part==='chain')&&(mode==='solo'||mode==='explode')){
   mesh.visible=group===part||mode==='explode'&&group==='fastener'&&a?.motion==='fend-'+part
   if(mesh.visible&&a){
    const axis=vec(a.axis)
    mesh.position.addScaledVector(axis,64)
    mesh.quaternion.setFromUnitVectors(upZ,axis)
   }
   continue
  }
  if(a&&r?.moves.has('fend-chain')&&a.motion!=='fend-chain'){mesh.visible=false;continue}
  if(a?.motion==='fend-chain'&&!r?.moves.has(a.motion)){
   mesh.visible=group==='fastener'&&(!mode||mode==='highlight')&&!r
   mesh.userData.chainVisibility=1
   mesh.quaternion.copy(anchorFrame(a).orientation)
   continue
  }
  if(frontService&&a&&!a.motion.startsWith('fend-front')){mesh.visible=false;continue}
  // With the tail faded, seat and battery fasteners can otherwise appear
  // to be additional screws on the hugger.
  if(a&&r?.moves.has('fend-rear')&&(r.k==='fend-rear'||r.k==='fend-identify')&&a.motion!=='fend-rear'){
   mesh.visible=false;continue
  }
  if(a?.kind==='coupler'){
   const rest=mesh.userData.socketRest??=mesh.quaternion.clone()
   mesh.quaternion.copy(rest)
  }
  if(a?.key.startsWith('ex-')&&!r?.moves.has(a.motion)){mesh.visible=false;continue}
  if(a&&r){
   const {active:current,u,n,hand}=r.bolt(a)
   if(a.motion==='guard'&&r.k!=='guard'){mesh.visible=false;continue}
   if(a.motion==='guard'&&current)mesh.visible=true
   if(group==='hole'){
    mesh.visible=n>.02&&current&&a.motion!=='fend-rear'&&a.motion!=='fend-chain'
    continue
   }
   if(current)active.add(id)
   const {axis,orientation}=anchorFrame(a)
   if(a.kind==='nut'){
    const track=r.bolt(a)
    const cap=mesh.getObjectByName('mirror-nut-cap-estimate')!
    const travel=track.cover??n
    cap.visible=travel<1
    cap.position.z=travel*37
    mesh.visible=n<1
    mesh.quaternion.copy(orientation)
    mesh.rotateZ((track.turn??n)*Math.PI*5)
    mesh.position.addScaledVector(axis,37*n)
    const tool=tools.get(id)!
    if(current&&!hand){
     const approach=r.on?.36:0,leave=r.on?.86:.48
     const away=1-ease(u,approach,approach+.135)+ease(u,leave,leave+.122)
     tool.visible=away<.999
     tool.position.copy(mesh.position).addScaledVector(axis,away*62)
     tool.quaternion.copy(mesh.quaternion)
    }
   }else if(a.kind==='coupler'){
    const plug=mesh.getObjectByName('plug')!,lock=mesh.getObjectByName('lock')!
    if(lock.userData.rest===undefined)lock.userData.rest=lock.position.y
    lock.position.y=lock.userData.rest-2.1*(r.on?Math.sin(Math.PI*n):ease(u,.02,.19)*(1-ease(u,.66,.86)))
    plug.position.set(0,0,29*(current?couplerGap(r.on,u,n):n))
    if(!a.key.startsWith('ex-')){
     const {rotation,offset}=r.panelPose(a.side)
     mesh.position.applyQuaternion(rotation).add(offset)
     mesh.quaternion.premultiply(rotation)
    }
    // Keep the harness half on the chassis when the freed panel is carried away.
    const free=a.key.startsWith('ex-')?0:am('indicator',a.side)
    plug.position.sub(delta(-25*free,-13*free,(a.side==='L'?-1:1)*318*free).applyQuaternion(mesh.quaternion.clone().invert()))
    mesh.visible=free<.99||current
   }else{
    const chain=a.motion==='fend-chain'
    const rear=a.motion==='fend-rear'
    const guard=a.motion==='fend-front'
    const progress=a.motion==='nose'?Math.min(1,n/.31):guard?n:chain?Math.min(1,n*22/20):rear?(n<=.08?4.5*n:.36+.64*ease(n,.08,16/47)):r.on&&current&&r.k==='both'?n:r.on?1-.86*ease(u,.06,.67)-.14*ease(u,.75,.94):ease(u,.1,.75)
    mesh.quaternion.copy(orientation)
    if(a.kind==='rivet'||a.kind==='terminal'){
     const pin=mesh.getObjectByName('pin')
     const released=ease(n,0,.37)
     if(pin){pin.position.z=2.6+3*released;pin.rotation.z=released*Math.PI*3}
     mesh.position.addScaledVector(axis,36*(a.kind==='rivet'?ease(n,.36,1):n))
    }else{
     mesh.rotateZ(guard?Math.min(1,progress*47/21)*Math.PI*9:chain?progress*6*Math.PI:(current?progress:n)*Math.PI*5)
     mesh.position.addScaledVector(axis,(chain?22:47)*n)
     if(rear)mesh.position.add(delta(0,-95*ease(n,.63,1),(a.side==='L'?-85:85)*ease(n,.56,1)))
    }
    const tool=tools.get(id)!
    if(current&&!hand&&u>0&&u<1&&(a.kind==='screw'||a.kind==='rivet')){
     tool.visible=true
     const rivet=a.kind==='rivet'
     const approach=r.k==='both'||r.k==='nose'||rear||chain||guard?0:rivet&&r.on?.42:r.on?.48:0
     const leave=r.k==='nose'&&!r.on?.65:guard&&!r.on?.65:chain&&!r.on?.795:rear&&!r.on?.67:rivet&&!r.on?.36:.87
     const away=1-ease(u,approach,approach+.115)+ease(u,leave,leave+.12)
     tool.visible=away<.999
     tool.position.copy(mesh.position).addScaledVector(axis,(chain?3:55)*away+(rivet?3*ease(n,0,.37):0))
     tool.quaternion.copy(mesh.quaternion)
     if(rivet)tool.rotateZ(ease(n,0,.37)*Math.PI*3)
    }
    mesh.visible=n<.999||current&&!guard&&!rear&&!chain
    if(a.motion==='nose'){
     const visibility=!current?1:!r.on?1-ease(u,.91,.998):hand?ease(u,0,.07):1
     mesh.visible=mesh.visible&&visibility>0
     mesh.userData.chainVisibility=visibility
     if(!mesh.visible)tool.visible=false
    }
    if(chain){
     // The short axial gap beside the tyre rules out a long outward
     // slide. Fade only after the tip has fully cleared the mounting ear.
     const visibility=!current?1:!r.on?1-ease(u,.842,.972):hand?ease(u,.045,.172):1
     if(current)mesh.visible=visibility>0
     mesh.userData.chainVisibility=visibility
     if(!mesh.visible)tool.visible=false
     if(!tool.visible){
      tool.position.copy(mesh.position)
      tool.quaternion.copy(mesh.quaternion)
     }
    }
   }
  }else if(a){
   mesh.visible=group!=='hole'&&a.motion!=='guard'
   if(a.kind==='coupler'){
    const lock=mesh.getObjectByName('lock')!
    mesh.getObjectByName('plug')!.position.set(0,0,0)
    if(lock.userData.rest!==undefined)lock.position.y=lock.userData.rest
   }else{
    mesh.quaternion.copy(anchorFrame(a).orientation)
    const pin=mesh.getObjectByName('pin')
    if(pin){pin.position.z=2.6;pin.rotation.z=0}
   }
  }else if(isPanel){
   const rest=mesh.userData.panelRest??=mesh.quaternion.clone()
   mesh.quaternion.copy(rest)
   if(r){
    const {rotation,offset}=r.panelPose(side)
    mesh.position.applyQuaternion(rotation).add(offset)
    mesh.quaternion.premultiply(rotation)
   }
   if(am('indicator',side)>=1&&!(r?.k==='indicator'&&r.step.side===side))mesh.visible=false
   if(r&&['hook','stud'].includes(r.k)&&r.step.side===side&&(r.k==='hook'?id.startsWith('hooks'):id.startsWith('stud')))active.add(id)

  }else{
   let m='',d=offset.set(0,0,0)
   if(id==='seat'){
    m='seat';const n=am(m);d=delta(-122*n,-122*ease(n,.34,1),0)
    const edges=(mesh as T.Mesh).morphTargetInfluences
    if(edges)for(const [j,side] of ['R','L'].entries()){
     const fixing=r?.k==='seat'&&r.list.find(a=>a.side===side)
     const u=fixing?r.bolt(fixing).u:0
     edges[j]=ease(u,0,.14)*(1-ease(u,.86,1))
    }
   }
   if(id.startsWith('trim')){
    m='lift'
    const {rotation,offset}=trimPose(side,am(m,side),r?.on??false)
    mesh.quaternion.copy(rotation)
    mesh.position.applyQuaternion(rotation)
    d=offset
   }
   if(id.startsWith('radUpper')){m='high';d=infillTravel(m,am(m),s)}
   if(id.startsWith('radLower')){m='low';d=infillTravel(m,am(m),s)}
   if(id.startsWith('guard')){m='guard';mesh.visible=r?.k==='guard';d=delta(0,0,100*s).multiplyScalar(am(m))}
   if(exteriorMotion(id)){
    mesh.quaternion.identity()
    const track=r&&exteriorPose(id,r)
    if(track){
     m=track.last;d.copy(track.offset);mesh.quaternion.copy(track.rotation)
     if(track.active)active.add(id)
    }
   }
   if(group==='nose'||['headlight','ramAir','frontMask'].includes(id)){m='rubber';d=cockpitTravel(am(m))}
   if(id==='tailLamp'||id.startsWith('rearSignal')){m='tail-03';d=delta(-78,52,0).multiplyScalar(am(m))}
   if(['front','rear','chain'].includes(group)){
    m='fend-'+group
    const n=am(m,group==='chain'?'L':'C')
    // Start the front illustration with the wheel and calipers already off.
    // These short clearance poses do not prescribe a measured removal path.
    d=group==='rear'?huggerTravel(n,!!r?.on):group==='front'?frontTravel(n):chainTravel(n,!!r?.on)
    if(group==='chain'&&r?.k==='chain-check'||group==='rear'&&r?.k==='fend-identify'&&r.moves.has('fend-rear')||group==='front'&&r?.k==='fend-front-view')active.add(id)
   }
   if(m){
    mesh.position.add(d)
    if(m===r?.k)active.add(id)
    else if(am(m,group==='chain'?'L':'C')===1)mesh.visible=false
   }
  }
  if(!r&&mode==='solo')mesh.visible=((group==='side'||group==='indicator')&&side===part)||(group==='connector'&&a?.side===part)
  if(!r&&mode==='explode'&&isPanel)mesh.position.z+=s*350
  if(!r&&part===group&&mode==='highlight')active.add(id)
 }
 // Keep the schematic lamp loom synchronized with the lower panel transform.
 // This is shared by the dedicated tail guide and the combined all guide.
 const lower=pieces.find(p=>p.id==='tailBaseC')
 const loom=pieces.find(p=>p.id==='tailLoomC')
 if(lower&&loom){
  let separated=r?.amount('tail-10')??0
  if(r?.k==='tail-10'&&!r.on){
   const plug=anchors.find(a=>a.motion==='tail-10'&&a.kind==='coupler')
   if(plug){const track=r.bolt(plug);separated=couplerGap(false,track.u,track.n)}
  }else if(r?.k==='tail-09'&&r.on){
   // Reconnect before the held cover begins returning to the frame.
   separated=1-ease(r.t,.02,.15)
  }
  loom.mesh.visible=!!r&&r.k.startsWith('tail-')
  if(loom.mesh.visible)setTailLoom(loom.mesh,lower.mesh.position.clone().sub(lower.home),separated)
 }
 if(r?.k==='indy')return active
 // Hold the socket with the fairing, and flex the opposite end towards
 // the moving plug. Rest endpoints are recalculated after a backwards seek.
 const find=(id:string)=>pieces.find(p=>p.id===id)?.mesh
 for(const a of anchors){
  if(a.key.startsWith('ex-')||!['terminal','coupler'].includes(a.kind))continue
  const node=find(a.key)
  if(!node)continue
  if(a.kind==='terminal'){
   const leads=find('batteryHarness')
   if(leads)setHarnessLeadEnd(leads as T.Group,a.position[2]>0?'battery-negative-lead':'battery-positive-lead',
      node.position.clone().add(new T.Vector3(-3,0,0)))
   continue
  }
  const loom=find('loom'+a.side),held=find('harness'+a.side)
  if(!loom||!held)continue
  const isIndicator=a.motion==='indicator',first=a.key.endsWith('-0')
  const mate=node.getObjectByName('plug')!
  const p=mate.position.clone().add(new T.Vector3(0,0,18)).applyQuaternion(node.quaternion).add(node.position)
  const socket=new T.Vector3(0,0,-18).applyQuaternion(node.quaternion).add(node.position).sub(held.position).applyQuaternion(held.quaternion.clone().invert())
  setHarnessLeadEnd(loom as T.Group,isIndicator?'main-indicator':first?'main-910':'main-948',p)
  setHarnessLeadEnd(held as T.Group,isIndicator?'indicator-wire-bundle':first?'regulator-harness-a-bundle':'regulator-harness-b-bundle',socket)
 }
 return active
}
export function marker(a:Anchor,r:State,model:Model){
 const obj=model.pieces.find(p=>p.id===a.key)
 const p=pos(...a.position)
 if(a.kind==='point'){
  if(a.motion==='tail-08'){
   const lock=model.pieces.find(item=>item.id==='seatLockDetail')?.mesh
   lock?.getObjectByName(a.key.endsWith('-0')?'seat-lock-sleeve':'seat-lock-tip')?.getWorldPosition(p)
  }else if(a.motion==='lift'){
   const {rotation,offset}=trimPose(a.side,r.amount('lift',a.side),r.on)
   p.applyQuaternion(rotation).add(offset)
  }
  else if(a.key.startsWith('ex-')){
   const track=exteriorPose(a.motion==='tail-01'?'passenger':'tail'+a.side,r)
   if(track)p.applyQuaternion(track.rotation).add(track.offset)
  }else {
   const {rotation,offset}=r.panelPose(a.side)
   p.applyQuaternion(rotation).add(offset)
  }
 }else if(a.kind==='coupler'&&a.motion==='tail-10'){
  // The special loom replaces the generic ex-tail-10 connector mesh.
  const loom=model.pieces.find(item=>item.id==='tailLoomC')?.mesh
  const plug=loom?.getObjectByName('tail-lamp-panel-side-half-estimate')
  if(plug)plug.getWorldPosition(p)
 }else if(obj){
  p.copy(obj.mesh.position)
  if(a.kind==='nut'&&r.bolt(a).hand)p.addScaledVector(vec(a.axis),obj.mesh.getObjectByName('mirror-nut-cap-estimate')!.position.z)
  if(a.kind==='coupler')p.add(obj.mesh.getObjectByName('plug')!.position.clone().applyQuaternion(obj.mesh.quaternion))
 }
 return p
}
