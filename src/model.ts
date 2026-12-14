import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { staticScene } from './static-scene'
import { crease } from './crease'
import {chassisSections,prepareChassis} from './chassis'
import {loadCad} from './load-cad'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { harness, batteryHarness, frameHarness } from './harness'
import {brakeLink,hoseGuides} from './front-hose'
import {frontGuard} from './mudguard'
import {fenderEar,lowerForkMount,guardBolt} from './front-mount'
import { indicator } from './indicator'
import { regulator } from './regulator'
import { regulatorBracket } from './regulator-bracket'
import { mask } from './mask'
import {headlampBack} from './headlamp-back'
import {noseRearMount} from './nose-rear-mount'
import { noseLoom } from './nose-loom'
import { infill,upperInfills } from './infill'
import {tail,tailTop,tailBase,tailTongue,tailSocket} from './tail'
import {hangerCentre,hangerPlate} from './hanger-plate'
import { tailLoom } from './tail-loom'
import {seatLock,seatLockMount} from './seat-lock'
import { mirror, shield, returnPanel } from './canopy'
import {chainArm,chainGuard,leftHanger} from './chain-guard'
import {rearHugger,huggerFinish,huggerSeats,fitCastingRail} from './hugger'
import { screw,chainScrew,chainBit,huggerScrew,huggerDriver,frontGuardDriver,driver,connector,fairingMount,mirrorNut,mirrorSocket,mirrorCap } from './hardware'
import { anchors,vehicle,studPosition } from './catalog/vehicle'
import type {Point} from './types'

declare const STATIC_GLB:boolean
const { rear:[rearX,rearH], front:[frontX] }=vehicle.registration
export const mm=vehicle.wheelbase/(frontX-rearX)
export const delta=(x:number,h:number,d:number)=>new T.Vector3(x,-h,d).multiplyScalar(mm)
export const pos=(x:number,h:number,d:number)=>delta(x-rearX,h-rearH,d)
export const vec=(p:Point)=>new T.Vector3(...p).normalize()
export const upZ=new T.Vector3(0,0,1)
export type Piece={id:string,group:string,mesh:T.Object3D,home:T.Vector3}
export type Model=Awaited<ReturnType<typeof assemble>>
const paint=(color:number,roughness=.43,metalness=.24)=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})

// Cache immutable fastener/tool trees. Clones retain shared mesh geometry and
// materials, while each instance keeps independent transforms and userData.
const hardwareTemplates=new Map<string,T.Object3D>()
function hardwareInstance<T extends T.Object3D>(key:string,create:()=>T):T{
 let template=hardwareTemplates.get(key)
 if(!template){template=create();hardwareTemplates.set(key,template)}
 return template.clone(true) as T
}

// Yield a paint opportunity in the foreground, and avoid stalling assembly if
// the page is backgrounded where requestAnimationFrame may be suspended.
function yieldToBrowser():Promise<void>{
 return new Promise(resolve=>{
  if(typeof document!=='undefined'&&document.visibilityState==='visible'&&typeof requestAnimationFrame==='function')requestAnimationFrame(()=>resolve())
  else setTimeout(resolve,0)
 })
}

// Roll the working edge of the pad inward, leaving the seat base and bolt
// in place. The foam deformation is illustrative, not a specified bend angle.
function riderPad(geo:T.BufferGeometry,mat:T.Material){
 const base=geo.attributes.position
 const edges=[1,-1].map(sign=>{
  const bent=base.clone()
  for(let i=0;i<base.count;i++){
   const x=base.getX(i)/mm+rearX, z=base.getZ(i)*sign/mm
   const y=base.getY(i)/mm-(rearH-222)
   const w=1-T.MathUtils.smoothstep(Math.abs(x-420),22,86)
   const angle=w*T.MathUtils.smoothstep(z,8,69)*1.49
   if(angle>0){
    const dz=z-19, c=Math.cos(angle), s=Math.sin(angle)
    bent.setY(i,(rearH-222+y*c+dz*s)*mm)
    bent.setZ(i,sign*(19+dz*c-y*s)*mm)
   }
  }
  bent.name=sign>0?'pad-right':'pad-left'
  return bent
 })
 geo.morphAttributes.position=edges
 geo.morphAttributes.normal=edges.map(edge=>{
  const lifted=new T.BufferGeometry().setAttribute('position',edge)
  return crease(lifted,.75).attributes.normal
 })
 const cushion=new T.Mesh(geo,mat)
 for(const a of anchors.filter(a=>a.motion==='seat')){
  const sign=a.side==='R'?1:-1
  const tab=new T.Shape()
  tab.moveTo(-21,-58);tab.lineTo(21,-58);tab.lineTo(17,1)
  tab.bezierCurveTo(17,24,-17,24,-17,1);tab.closePath()
  const hole=new T.Path();hole.absarc(0,0,5,0,Math.PI*2,false)
  tab.holes.push(hole)
  const lug=new T.Mesh(new T.ExtrudeGeometry(tab,{depth:4,bevelSize:.6,bevelThickness:.6,bevelSegments:3,curveSegments:20}),paint(0x1d2125,.54,.12))
  lug.rotation.x=sign*Math.PI/2
  lug.position.copy(pos(...a.position))
  lug.position.y-=sign===1?1:5
  lug.name='seat-fixing-tab-'+a.side
  cushion.add(lug)
 }
 return cushion
}
function decal(logo:string,front:boolean){
 const canvas=document.createElement('canvas')
 canvas.width=2048;canvas.height=1024
 const c=canvas.getContext('2d')!
 c.scale(2,2)
 c.fillStyle='#f6f7f8';c.fillRect(0,0,1024,512)
 c.save()
 if(!front){c.translate(1024,0);c.scale(-1,1)}
 c.translate(logo==='DAYTONA'?510:512,logo==='DAYTONA'?226:202)

 c.rotate(logo==='DAYTONA'?(front?.19:-.19):.17)
 c.textAlign='center';c.fillStyle='#19151a'
 if(logo==='DAYTONA'){
  // Angular extended hand-drawn alphabet. The left fairing mirrors the
  // baseline angle, while text still reads left to right on both sides.
  c.transform(1,0,-.29,1,0,0)
  c.strokeStyle='#1f151a';c.lineWidth=6.8;c.lineJoin='round';c.lineCap='square'
  const letters=[
    'M0 0V-18H25L31 -14V-4L26 0Z',
    'M0 0V-14L4 -18H29V0 M1 -7H29',
    'M0 -18L14 -9L29 -18 M14 -9V0',
    'M0 -18H30 M15 -18V0',
    'M0 -18H30V0H0Z',
    'M0 0V-18L30 0V-18',
    'M0 0V-14L4 -18H29V0 M1 -7H29']
  c.save();c.translate(-133,0)
  for(const path of letters){c.stroke(new Path2D(path));c.translate(39,0)}
  c.restore()
  c.scale(1.54,.74)
  c.font='italic bold 28px Arial';c.fillStyle='#9f1524';c.fillText('675',51,29)
  c.fillStyle='#20181c';c.fillText('R',80,29)
 }else{
  c.scale(1.55,.75);c.font='italic 900 47px Arial';c.fillText(logo,0,0,172)
  c.beginPath();c.moveTo(-80,0);c.quadraticCurveTo(13,-14,70,-2)
  c.lineWidth=3;c.strokeStyle='#19151a';c.stroke()
 }
 c.restore()
 const tex=new T.CanvasTexture(canvas)
 tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8
 return tex
}
function project(geo:T.BufferGeometry,logo:string,scale:number){
 const p=geo.attributes.position
 const uv=new Float32Array(p.count*2)
 for(let i=0;i<p.count;i++){
  const x=p.getX(i)*scale/mm+260,h=533-p.getY(i)*scale/mm
  uv[2*i]=.5+(x-(logo==='DAYTONA'?943:751))/440
  uv[2*i+1]=.56-(h-(logo==='DAYTONA'?372:157))/220
 }
 geo.setAttribute('uv',new T.BufferAttribute(uv,2))
}
export function carbon(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=64
 const c=canvas.getContext('2d')!
 for(let i=0;i<8;i++)for(let j=0;j<8;j++){
  const hor=(i+j)%4<2
  const g=c.createLinearGradient(i*8,j*8,i*8+(hor?0:8),j*8+(hor?8:0))
  // Keep the weave visible close up, but lower its contrast before mipmapping
  // so distant panels do not shimmer into a checker pattern.
  g.addColorStop(0,'#292b31');g.addColorStop(.55,hor?'#363940':'#30333a');g.addColorStop(1,'#26282e')
  c.fillStyle=g;c.fillRect(i*8,j*8,8,8)
 }
 const t=new T.CanvasTexture(canvas);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.rotation=.65
 t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.anisotropy=8
 return t
}
export async function assemble(scene:T.Scene,includeDetail=true,signal?:AbortSignal,input=loadCad(signal,includeDetail)){
 const {whenVisible,shell,chassis,panels:skin,detail:extra}=input
 let deadline=0
 const pause=async()=>{
  await yieldToBrowser()
  await whenVisible?.()
  if(signal?.aborted)throw new DOMException('Assembly cancelled','AbortError')
  deadline=performance.now()+10
 }
 async function glb(data:Promise<ArrayBuffer>){
  const bytes=await data
  await whenVisible?.()
  return typeof STATIC_GLB!=='undefined'&&STATIC_GLB?staticScene(bytes):new GLTFLoader().parseAsync(bytes,'')
 }
 const panelModel=glb(skin),detailModel=extra?glb(extra):null
 const frameModel=chassis.then(async ([frame,ranges])=>{
  await whenVisible?.()
  const colour=new T.Color()
  const srgb=Float32Array.from({length:256},(_,i)=>colour.setRGB(i/255,0,0,T.SRGBColorSpace).r)
  const input={frame,rows:ranges.sections.base,rearX,rearH,mm,srgb}
  return await prepareChassis(input,signal)??chassisSections(input)
 })
 void frameModel.catch(()=>{})
 void panelModel.catch(()=>{})
 void detailModel?.catch(()=>{})
 const [body,parts]=await shell
 const pieces:Piece[]=[],tools=new Map<string,T.Object3D>()
 const wellGeometry=new T.TorusGeometry(5.7,1.25,8,24),wellMaterial=paint(0x595e65)
 function add(id:string,group:string,mesh:T.Object3D,home=new T.Vector3()){
  mesh.position.copy(home);mesh.userData.pid=id;mesh.userData.group=group
  mesh.traverse(o=>{o.userData.pid=id;o.userData.group=group})
  scene.add(mesh);pieces.push({id,group,mesh,home});return mesh
 }
 const carbonMap=carbon()
 let upper:ReturnType<typeof upperInfills>|undefined
 let offset=0
 for(let partIndex=0;partIndex<parts.length;partIndex++){
  if(performance.now()>deadline)await pause()
  const o=parts[partIndex]
  const p=new Int16Array(body,offset,o.n*3)
  const f=new Uint16Array(body,offset+o.n*6,o.t*3)
  offset+=(o.n+o.t)*6
  // Replaced legacy geometry is not part of the compact transfer.
  // Procedural parts below still need their catalog identity and side.
  if(o.id==='chain'){
   add(o.id+o.side,o.g,chainGuard(pos))
   continue
  }
  if(o.id==='rear'){
   add(o.id+o.side,o.g,new T.Mesh(rearHugger(pos),huggerFinish()))
   add('huggerSeats','frame',huggerSeats(pos)).userData.slot='swingarm'
   continue
  }
  if(o.id==='front'){
   const material=paint(0xe5e4e6,.29,.12)
   material.map=carbonMap
   const guard=new T.Mesh(frontGuard(pos),material)
   guard.add(hoseGuides(pos))
   add(o.id+o.side,o.g,guard)
   add('frontBrakeLink','frame',brakeLink(pos)).userData.slot='frontSuspension'
   continue
  }
  if(o.id==='frontEar'){
   const sign=o.side==='R'?1:-1
   const carbon=paint(0xdedee1,.27,.1)
   carbon.map=carbonMap
   add(o.id+o.side,o.g,fenderEar(pos,sign,carbon))
   add('frontGuardMount'+o.side,'frame',lowerForkMount(pos,sign)).userData.slot='frontSuspension'
   continue
  }
  if(o.id==='radUpper'){
   upper??=upperInfills(pos)
   add(o.id+o.side,o.g,o.side==='L'?upper.L:upper.R)
   continue
  }
  if(o.id==='radLower'){
   add(o.id+o.side,o.g,infill(o.id,o.side,pos))
   continue
  }
  if(o.id==='reg'){
   add(o.id+o.side,o.g,regulator(pos))
   if(o.side==='L')add('regulatorBracketL',o.g,regulatorBracket(pos))
   continue
  }
  if(o.id==='tailTop'||o.id==='tailBase'||o.id==='tailTongue'){
   add(o.id+o.side,o.g,o.id==='tailTop'?tailTop():o.id==='tailBase'?tailBase():tailTongue(o.side==='R'?1:-1))
   continue
  }
  if(!vehicle.legacyShellMeshes.includes(o.id))continue
  const positions=new Float32Array(f.length*3)
  for(let i=0;i<f.length;i++){
   const j=f[i]
   let x=p[j*3]/20,h=p[j*3+1]/20

   pos(x,h,p[j*3+2]/20).toArray(positions,i*3)
   if(i&&i%24000===0&&performance.now()>deadline)await pause()
  }
  const geo=crease(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(positions,3)),.74)
  const white=['noseWing','arch','tail','tailTop'].includes(o.id)
  const mat=white?paint(0xf5f6f7,.26,.18):paint(0x292c33,.38,.34)
  if(['screen','lens'].includes(o.id)){
   mat.transparent=true;mat.depthWrite=false;mat.opacity=o.id==='screen'?.32:.24;mat.color.setHex(0x9eb8c8);mat.roughness=.1
  }
  if(o.id==='trim'){
   const uv=new Float32Array(positions.length/3*2)
   for(let k=0;k<positions.length;k+=3){uv[k/3*2]=positions[k]/34;uv[k/3*2+1]=(positions[k+1]+positions[k+2]*.53)/34}
   geo.setAttribute('uv',new T.BufferAttribute(uv,2));mat.map=carbonMap;mat.color.setHex(0xb5b7bc);mat.roughness=.52;mat.metalness=.08
  }
  const obj=new T.Mesh(geo,mat)
  if(o.id==='tailTongue')geo.translate(0,0,(o.side==='R'?-1:1)*23)
  add(o.id+o.side,o.g,obj)
 }
 // Prepare independent surfaces while the chassis and panel files stream.
 // Attach them in the same order as the catalog once the frame is ready.
 const maskPatterns=new Map<string,T.BufferGeometry>()
 const screen=shield()
 const sides=[]
 for(const s of [1,-1]){
  if(performance.now()>deadline)await pause()
  const side=s===1?'R':'L'
  const rear=tail(s),mirrorUnit=mirror(s)
  if(performance.now()>deadline)await pause()
  const arch=returnPanel(s),wing=mask(s,maskPatterns)
  if(performance.now()>deadline)await pause()
  sides.push({s,side,rear,mirrorUnit,arch,wing,loom:frameHarness(s),wire:noseLoom(s,pos),lead:harness(s)})
 }
 const sections=await frameModel
 const rearLight=new T.Group()
 await pause()
 for(const {id,positions,rgb,normals} of sections){
  if(id==='swingarm'){
   add(id,'frame',chainArm(pos))
   add('leftHanger','frame',leftHanger(pos))
   continue
  }
  if(performance.now()>deadline)await pause()
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(positions,3))
  geo.setAttribute('normal',new T.BufferAttribute(normals,3))
  geo.setAttribute('color',new T.BufferAttribute(rgb,3))
  const rubber=/seat|passenger|Wheel/.test(id)
  const mat=paint(0xffffff,rubber?.67:id==='tank'?.26:.38,rubber?.09:id==='tank'?.12:.43)
  mat.vertexColors=true
  if(id==='tailLens'||id==='tailHousing'){
   // The diffuser and black housing travel together with the lower panel.
   const surface=new T.Mesh(geo,mat)
   surface.name=id
   if(id==='tailLens'){mat.roughness=.18;mat.metalness=.08}
   else {mat.roughness=.53;mat.metalness=.05}
   rearLight.add(surface)
   if(id==='tailLens'){
    for(const s of [-1,1])tailSocket(rearLight,s)
    add('tailLens','frame',rearLight)
   }
   continue
  }
  if(id==='tank'){
   project(geo,'TRIUMPH',1)
   const uv=geo.attributes.uv
   // A triangle must have a single reading direction. Interpolating through
   // mirrored UVs across the centreline prints the lettering on the filler.
   for(let i=0;i<uv.count;i+=3){
    const z=(positions[i*3+2]+positions[i*3+5]+positions[i*3+8])/(3*mm)
    for(let j=i;j<i+3;j++){
     if(z<0)uv.setX(j,1-uv.getX(j))
     uv.setY(j,Math.abs(z)<28?0:.60+(positions[j*3+1]/mm-385)/198)
    }
   }
   mat.map=decal('TRIUMPH',true)
  }
  if(id==='tailLamp'){
   const fixings=anchors.filter(b=>b.motion==='tail-03')
   const holder=hangerPlate(fixings,mm,paint(0x37383c,.47,.19))
   holder.position.copy(pos(...hangerCentre(fixings[0].position[1],mm)))
   const assembly=new T.Group()
   assembly.add(new T.Mesh(geo,mat),holder)
   add(id,'frame',assembly)
   continue
  }
  if(id==='ramAir'||id==='headlight')continue
  add(id,id==='seat'||id==='passenger'?'tail':'frame',id==='seat'?riderPad(geo,mat):new T.Mesh(geo,mat))
 }
 const rearLamp=headlampBack(pos)
 add('lampBack','nose',rearLamp.housing)
 add('lampPins','nose',rearLamp.posts)
 add('noseStay','frame',rearLamp.frame)
 add('lampSeats','frame',rearLamp.seats)
 add('mirrorPads','frame',rearLamp.rubbers)
 add('screenC','screen',screen)
 for(const {s,side,rear,mirrorUnit,arch,wing,loom,wire,lead} of sides){
  add('tail'+side,'tail',rear)
  add('mirror'+side,'screen',mirrorUnit)
  add('arch'+side,'nose',arch)
  add('noseWing'+side,'nose',wing)
  const rearMount=noseRearMount(pos,s,wing)
  add('noseEar'+side,'nose',rearMount.fairing)
  add('noseReceiver'+side,'frame',rearMount.frame)
  add('loom'+side,'frame',loom)
  add('noseWire'+side,'frame',wire).visible=false
  add('harness'+side,'side',lead)
  if(performance.now()>deadline)await pause()
  const panels=await panelModel
  await whenVisible?.()
  for(const m of panels.scene.children){
   if(m.name.startsWith('belly')&&m.name!=='belly'+side)continue
   const geo=(m as T.Mesh).geometry.clone()
   const mat=m.name==='upper'?paint(0xffffff,.23,.16):
     m.name==='slotBridge'?paint(0x5c6971,.34,.32):m.name==='hooks'?paint(0x3f4042,.42,.13):paint(m.name==='lower'?0x201e22:0x161417,.48,.12)
   if(m.name==='upper'){
    project(geo,'DAYTONA',1000)
    const uv=geo.attributes.uv
    for(let i=0;i<uv.count;i++)if(geo.attributes.normal.getZ(i)<.4)uv.setY(i,0)
    mat.map=decal('DAYTONA',s===1)
   }
   const shell=new T.Mesh(geo,mat);shell.scale.set(1000,1000,s*1000)
   add(m.name.startsWith('belly')?m.name:m.name+side,m.name==='slotBridge'?'nose':'side',shell)
  }
  const box=(x:number,h:number,d:number,c:number,r=3)=>new T.Mesh(new RoundedBoxGeometry(x,h,d,3,r),paint(c))
  const front=indicator(s)
  add('blinker'+side,'indicator',front,pos(1013,336,s*149))
  // T2701036 front right / rear left, T2701037 front left / rear right.
  // Share the lens, reflector and stem geometry. Do not duplicate the
  // front fairing clamp, fastener, local lead or sheared mounting pad.
  const opposite=side==='R'?'L':'R'
  const rearHead=new T.Group(),rearStem=new T.Group()
  for(const node of front.children){
   if(node.name==='indicator-stem'||node.name==='indicator-rib')rearStem.add(node.clone())
   if(/^indicator-(lens|reflector|body|bezel|amber)$/.test(node.name))rearHead.add(node.clone())
  }
  // Rear seating and the holder's width are visual estimates.
  const pad=box(26,21,12,0x1c1b1d,4)
  pad.position.set(5,0,-8*s)
  rearStem.add(pad)
  for(const [name,part] of [['rearSignal',rearHead],['rearSignalStem',rearStem]] as const){
   const group=new T.Group()
   part.rotation.y=Math.PI
   group.add(part)
   add(name+opposite,'frame',group,pos(103,228,-44*s))
  }
  if(performance.now()>deadline)await pause()
  const [x,h,d]=studPosition(s)
  const {pin,socket}=fairingMount(s)
  add('stud'+side,'side',pin,pos(x,h,d))
  add('receiver'+side,'frame',socket,pos(x,h,d-7*s))
  add('guard'+side,'guard',box(200,32,37,0x24252c,10),pos(840,310,152*s))
 }
 add('tailLoomC','tail-loom',tailLoom(pos))
 add('seatLockDetail','lock',seatLock(),pos(...seatLockMount))
 add('batteryHarness','frame',batteryHarness())
 add('battery','frame',new T.Mesh(new RoundedBoxGeometry(143,91,160,3,6),paint(0x252730)),pos(466,247,0))
 for(let anchorIndex=0;anchorIndex<anchors.length;anchorIndex++){
  if(anchorIndex%8===0&&performance.now()>deadline)await pause()
  const a=anchors[anchorIndex]
  if(a.kind==='point')continue
  const home=pos(...a.position)
  const q=new T.Quaternion().setFromUnitVectors(upZ,vec(a.axis))
  if(a.kind==='coupler'){
   // The tail lamp connector and its loom are represented by tailLoomC.
   if(a.motion==='tail-10')continue
   const c=add(a.key,'connector',connector(),home);c.quaternion.copy(q)
   c.userData.side=a.side
   if(a.side==='R'||a.motion==='reg'||a.motion==='tail-02')c.rotateZ(Math.PI)
   if(a.motion==='tail-02'){
    // Short stubs show where the housing ends. Neither colour nor the
    // path behind the seat is an identification reference.
    for(const [parent,sign] of [['plug',1],['socket',-1]] as const){
     const path=new T.CatmullRomCurve3([[0,0,19],[0,0,26],[4,0,36],[16,-2,48],[36,-3,57],[62,-3,60]]
      .map(([x,y,z])=>new T.Vector3(sign*x,y,sign*z)))
     const wire=new T.Mesh(new T.TubeGeometry(path,22,1.7,10,false),paint(0x1d2025))
     wire.name='rear-indicator-short-lead'
     c.getObjectByName(parent)!.add(wire)
    }
   }
   continue
  }
  if(a.kind==='terminal'){
   const pad=new T.Mesh(new RoundedBoxGeometry(31,11,29,2,2),paint(a.position[2]<0?0xc82925:0x13151b))
   add('pad'+a.key,'frame',pad,home.clone().add(new T.Vector3(0,-5,0)))
  }
  const bolt=add(a.key,'fastener',a.motion==='fend-chain'?hardwareInstance('chain-screw',chainScrew):a.motion==='fend-rear'?hardwareInstance('hugger-screw',huggerScrew):a.motion==='fend-front'?hardwareInstance('guard-bolt',guardBolt):a.kind==='nut'?hardwareInstance('mirror-nut',mirrorNut):hardwareInstance('screw-'+a.kind,()=>screw(a.kind as 'screw'|'rivet'|'terminal')),home);bolt.quaternion.copy(q)
  if(a.kind==='nut')bolt.add(hardwareInstance('mirror-cap',mirrorCap))
  const tool=a.motion==='fend-front'?hardwareInstance('front-guard-driver',frontGuardDriver):a.motion==='fend-chain'?hardwareInstance('chain-axis',chainBit):a.motion==='fend-rear'?hardwareInstance('hugger-driver',huggerDriver):a.kind==='nut'?hardwareInstance('mirror-socket',mirrorSocket):hardwareInstance('driver-'+a.kind,()=>driver(a.kind as 'screw'|'rivet'|'terminal'));tool.quaternion.copy(q);scene.add(tool);tools.set(a.key,tool)
  // A physical bore on the moving hanger replaces the static locator ring.
  if(a.motion==='tail-03'||a.motion==='nose')continue
  const well=new T.Mesh(wellGeometry,wellMaterial)
  well.userData.side=bolt.userData.side=a.side
  well.quaternion.copy(q);add('well-'+a.key,'hole',well,home)
 }
 const detail=await detailModel
 if(detail){
  await whenVisible?.()
  detail.scene.scale.setScalar(1000)
  detail.scene.updateMatrixWorld(true)
  // attach() removes the child from its old parent. Iterate a stable snapshot.
  const attachments=[...detail.scene.children]
  for(let detailIndex=0;detailIndex<attachments.length;detailIndex++){
   if(detailIndex%12===0&&performance.now()>deadline)await pause()
   const child=attachments[detailIndex]
   const label=String(child.userData.name||child.name)
   // Rebuilt against the left subframe and the open chain run.
   if(label==='drivetrain.chain_guide'||(label.startsWith('swingarm.pillion_')&&label.endsWith('_L')))continue
   if(label==='swingarm.cast_shell'&&child instanceof T.Mesh)fitCastingRail(child.geometry)
   const parent=pieces.find(p=>label.startsWith(p.id+'.')||label.startsWith(p.id+'frameFixing'))
   if(parent){
    child.traverse(o=>{o.userData.pid=parent.id;o.userData.group=parent.group})
    parent.mesh.attach(child)
   }else{
    const group=new T.Group()
    group.attach(child)
    const slot=/fork|Front twin|front tire|Wheel hubs/i.test(label)?'frontSuspension':
      /exhaust/i.test(label)?'exhaust':/swingarm/i.test(label)?'swingarm':/rearSuspension/i.test(label)?'rearSuspension':/drivetrain/i.test(label)?'drivetrain':'rearWheel'
    add('detail-'+label,'frame',group)
    group.userData.slot=slot
   }
  }
 }
 return {pieces,tools}
}
