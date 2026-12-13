import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { crease } from './crease'
import { restoreCad } from './cad-stream'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { harness, batteryHarness, frameHarness } from './harness'
import { frontGuard, guardEar, guardCaps } from './mudguard'
import { indicator } from './indicator'
import { regulator } from './regulator'
import { regulatorBracket } from './regulator-bracket'
import { mask } from './mask'
import { noseLoom } from './nose-loom'
import { infill } from './infill'
import {tail} from './tail'
import { tailLoom } from './tail-loom'
import {seatLock,seatLockMount} from './seat-lock'
import { mirror, shield, returnPanel } from './canopy'
import { screw,driver,connector,fairingMount,mirrorNut,mirrorSocket,mirrorCap } from './hardware'
import { anchors,vehicle,studPosition } from './catalog/vehicle'
import type {Point} from './types'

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
function carbon(){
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
async function read(path:string,signal?:AbortSignal){
 const r=await fetch(path,{signal})
 if(!r.ok)throw new Error(path+' '+r.status)
 return r
}
type Section={id:string,start:number,end:number}
type Body={id:string,side:string,g:string,n:number,t:number}
async function binary(path:string,signal?:AbortSignal,gzip=path.endsWith('.gz')){
 const response=await read(path,signal)
 if(!gzip)return response.arrayBuffer()
 const bytes=await new Response(response.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
 return path.endsWith('.gz')?restoreCad(bytes):bytes
}
async function glb(path:string,signal?:AbortSignal){
 return new GLTFLoader().parseAsync(await binary(path,signal),'')
}
export async function assemble(scene:T.Scene,includeDetail=true,signal?:AbortSignal){
 let deadline=0
 const pause=async()=>{
  await yieldToBrowser()
  if(signal?.aborted)throw new DOMException('Assembly cancelled','AbortError')
  deadline=performance.now()+10
 }
 const a=vehicle.assets
 // Start with the small shell pattern and its catalog. The infills can be
 // built while the browser is still downloading the frame and both GLBs.
 const shellData=Promise.all([
  binary(a.shell,signal),read(a.index,signal).then(r=>r.json() as Promise<Body[]>)])
 const chassis=Promise.all([
  binary(a.frame,signal,true),
  read(a.ranges,signal).then(r=>r.json() as Promise<{sections:Record<string,Section[]>}>)])
 const skins=Promise.all([glb(a.panels,signal),includeDetail?glb(a.detail,signal):null])
 // Observe early failures immediately, then propagate them at the joins.
 void chassis.catch(()=>{})
 void skins.catch(()=>{})
 const [body,parts]=await shellData
 const pieces:Piece[]=[],tools=new Map<string,T.Object3D>()
 const wellGeometry=new T.TorusGeometry(5.7,1.25,8,24),wellMaterial=paint(0x595e65)
 function add(id:string,group:string,mesh:T.Object3D,home=new T.Vector3()){
  mesh.position.copy(home);mesh.userData.pid=id;mesh.userData.group=group
  mesh.traverse(o=>{o.userData.pid=id;o.userData.group=group})
  scene.add(mesh);pieces.push({id,group,mesh,home});return mesh
 }
 const carbonMap=carbon()
 let offset=0
 for(let partIndex=0;partIndex<parts.length;partIndex++){
  if(performance.now()>deadline)await pause()
  const o=parts[partIndex]
  const p=new Int16Array(body,offset,o.n*3)
  const f=new Uint16Array(body,offset+o.n*6,o.t*3)
  offset+=(o.n+o.t)*6
  // Replaced legacy geometry is not part of the compact transfer.
  // Procedural parts below still need their catalog identity and side.
  if(o.id==='front'){
   const material=paint(0xe5e4e6,.29,.12)
   material.map=carbonMap
   add(o.id+o.side,o.g,new T.Mesh(frontGuard(pos),material))
   continue
  }
  if(o.id==='radUpper'||o.id==='radLower'){
   add(o.id+o.side,o.g,infill(o.id,o.side,pos))
   continue
  }
  if(o.id==='reg'){
   add(o.id+o.side,o.g,regulator(pos))
   if(o.side==='L')add('regulatorBracketL',o.g,regulatorBracket(pos))
   continue
  }
  if(!vehicle.legacyShellMeshes.includes(o.id))continue
  const positions=new Float32Array(f.length*3)
  for(let i=0;i<f.length;i++){
   const j=f[i]
   let x=p[j*3]/20,h=p[j*3+1]/20
   if(o.id==='frontEar')[x,h]=guardEar(x,h)
   pos(x,h,p[j*3+2]/20).toArray(positions,i*3)
   if(i&&i%24000===0&&performance.now()>deadline)await pause()
  }
  const geo=crease(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(positions,3)),.74)
  const white=['noseWing','arch','tail','tailTop'].includes(o.id)
  const mat=white?paint(0xf5f6f7,.26,.18):paint(0x292c33,.38,.34)
  if(['screen','lens'].includes(o.id)){
   mat.transparent=true;mat.depthWrite=false;mat.opacity=o.id==='screen'?.32:.24;mat.color.setHex(0x9eb8c8);mat.roughness=.1
  }
  if(['rear','frontEar','trim'].includes(o.id)){
   const uv=new Float32Array(positions.length/3*2)
   for(let k=0;k<positions.length;k+=3){uv[k/3*2]=positions[k]/34;uv[k/3*2+1]=(positions[k+1]+positions[k+2]*.53)/34}
   geo.setAttribute('uv',new T.BufferAttribute(uv,2));mat.map=carbonMap;mat.color.setHex(o.id==='frontEar'?0xe5e4e6:0xb5b7bc);mat.roughness=o.id==='frontEar'?.29:.52;mat.metalness=.08
  }
  const obj=new T.Mesh(geo,mat)
  if(o.id==='frontEar')guardCaps(obj,o.side==='R'?1:-1,pos)
  if(o.id==='tailTongue')geo.translate(0,0,(o.side==='R'?-1:1)*23)
  add(o.id+o.side,o.g,obj)
 }
 const [frame,ranges]=await chassis
 const view=new DataView(frame)
 let at=0
 for(const section of ['base']){
  const n=view.getUint32(at,true);at+=4
  const raw=new Int16Array(frame,at,n*9);at+=18*n
  const cols=new Uint8Array(frame,at,n*3);at+=3*n
  for(let sectionIndex=0;sectionIndex<ranges.sections[section].length;sectionIndex++){
   if(performance.now()>deadline)await pause()
   const {id,start,end}=ranges.sections[section][sectionIndex]
   const positions=new Float32Array((end-start)*9),rgb=new Float32Array(positions.length)
   const c=new T.Color()
   for(let i=start;i<end;i++){
    c.setRGB(cols[3*i]/255,cols[3*i+1]/255,cols[3*i+2]/255,T.SRGBColorSpace)
    for(let j=0;j<9;j+=3){
     const k=i*9+j
     pos(raw[k]/20,raw[k+1]/20,raw[k+2]/20).toArray(positions,k-start*9)
     c.toArray(rgb,k-start*9)
    }
    if(i>start&&(i-start)%12000===0&&performance.now()>deadline)await pause()
   }
   const geo=crease(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(positions,3)),.66)
   geo.setAttribute('color',new T.BufferAttribute(rgb,3))
   const rubber=/seat|passenger|Wheel/.test(id)
   const mat=paint(0xffffff,rubber?.67:id==='tank'?.26:.38,rubber?.09:id==='tank'?.12:.43)
   mat.vertexColors=true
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
   if(id==='ramAir'||id==='headlight')continue
   add(id,id==='seat'||id==='passenger'?'tail':'frame',id==='seat'?riderPad(geo,mat):new T.Mesh(geo,mat))
  }
 }
 add('screenC','screen',shield())
 const [panels,detail]=await skins
 for(const s of [1,-1]){
  await yieldToBrowser()
  const side=s===1?'R':'L'
  add('tail'+side,'tail',tail(s))
  add('mirror'+side,'screen',mirror(s))
  add('arch'+side,'nose',returnPanel(s))
  add('noseWing'+side,'nose',mask(s))
  add('loom'+side,'frame',frameHarness(s))
  add('noseWire'+side,'frame',noseLoom(s,pos)).visible=false
  add('harness'+side,'side',harness(s))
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
  add('blinker'+side,'indicator',indicator(s),pos(1013,336,s*149))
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
   if(a.side==='R'||a.motion==='reg')c.rotateZ(Math.PI)
   continue
  }
  if(a.kind==='terminal'){
   const pad=new T.Mesh(new RoundedBoxGeometry(31,11,29,2,2),paint(a.position[2]<0?0xc82925:0x13151b))
   add('pad'+a.key,'frame',pad,home.clone().add(new T.Vector3(0,-5,0)))
  }
  const bolt=add(a.key,'fastener',a.kind==='nut'?hardwareInstance('mirror-nut',mirrorNut):hardwareInstance('screw-'+a.kind,()=>screw(a.kind as 'screw'|'rivet'|'terminal')),home);bolt.quaternion.copy(q)
  if(a.kind==='nut')bolt.add(hardwareInstance('mirror-cap',mirrorCap))
  const tool=a.kind==='nut'?hardwareInstance('mirror-socket',mirrorSocket):hardwareInstance('driver-'+a.kind,()=>driver(a.kind as 'screw'|'rivet'|'terminal'));tool.quaternion.copy(q);scene.add(tool);tools.set(a.key,tool)
  const well=new T.Mesh(wellGeometry,wellMaterial)
  well.quaternion.copy(q);add('well-'+a.key,'hole',well,home)
 }
 if(detail){
  detail.scene.scale.setScalar(1000)
  detail.scene.updateMatrixWorld(true)
  // attach() removes the child from its old parent. Iterate a stable snapshot.
  const attachments=[...detail.scene.children]
  for(let detailIndex=0;detailIndex<attachments.length;detailIndex++){
   if(detailIndex%12===0&&performance.now()>deadline)await pause()
   const child=attachments[detailIndex]
   const label=String(child.userData.name||child.name)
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
