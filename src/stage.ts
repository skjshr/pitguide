import {rearCheck} from './rear-check'
import * as T from 'three'
import inspections from '../vehicles/daytona-675r-2014/inspection.json'
import {slotView,hookGuide,jointTags,underAngle} from './joint-view'
import {drawSupport} from './support'
import {studioLight,drawingScale,reflectionCards} from './rendering'
import {overviewBatches} from './overview'
import {workshopView} from './workshop-view'
import {hookBackdrop} from './hook-backdrop'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {assemble,pos,vec,mm} from './model'
import type {CadInput} from './load-cad'
import {anchors,upperInfillAxis,vehicle} from './catalog/vehicle'
import {mirrorMount} from './exterior'
import {lockTiming} from './seat-lock'
import {hoseCentre,hoseRelease} from './front-hose'
import {frontShot} from './front-shot'
import {pose,marker,cockpitTravel,frontTravel,ease,couplerMoving,whole,focus,infillTravel,chainTravel,huggerTravel,type Shot,type State} from './motion'
import type {Point} from './types'
import type {Part} from './catalog/parts'

interface Diagram {items:Part[],picked:Part,angle:string,mode:string,fraction:number,only:boolean,locate?:()=>void}
const directions:Record<string,Point>={'right-front':[1,.35,1],'left-front':[1,.35,-1],'right-rear':[-1,.35,1],'left-rear':[-1,.35,-1],diagonal:whole.dir,right:[0,0,1],left:[0,0,-1],front:[1,0,0],back:[-1,0,0],top:[0,1,.001],bottom:[0,-1,.001]}

// Use the outward normal of the selected component. A vehicle side view
// leaves the radiator panels almost edge-on when viewed in isolation.
function surfaceView(part:Part,reverse:boolean):Point{
 const sign=part.side==='L'?-1:1
 const normal:Point=part.id.startsWith('radUpper')?upperInfillAxis(sign):
  part.id==='radLowerC'?[1,-.38,0]:
  /^tail(?:Tongue)?[LR]$/.test(part.id)?[0,.09,sign]:
  part.id==='tailLens'||part.id.startsWith('rearSignal')?[-1,.05,0]:
  part.key==='trim'||part.key==='tail'||part.key==='front'||part.key==='rear'?[0,1,.001*sign]:
  part.side==='C'?[1,.1,0]:[0,0,sign]
 return reverse?[-normal[0],-normal[1],-normal[2]]:normal
}

export async function studio(canvas:HTMLCanvasElement,ink:HTMLCanvasElement,change:(index?:number)=>void,pick:(id:string,pid:string)=>void,interactive=false,loading?:{controller:AbortController,input:CadInput}){
 const controller=loading?.controller??new AbortController()
 try{
  return await createStudio(canvas,ink,change,pick,interactive,controller.signal,loading?.input)
 }catch(e){
  controller.abort()
  throw e
 }
}
async function createStudio(canvas:HTMLCanvasElement,ink:HTMLCanvasElement,change:(index?:number)=>void,pick:(id:string,pid:string)=>void,interactive:boolean,signal:AbortSignal,input?:CadInput){
 const scene=new T.Scene()
 // Overlap transfers and decoding with the first context and environment.
 const pending=assemble(scene,true,signal,input)
 // Start transfers before the cold context. If WebGL fails synchronously
 // a later fetch failure must not become an unhandled rejection.
 void pending.catch(()=>{})
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:false})
 renderer.localClippingEnabled=true
 const cam=new T.OrthographicCamera(-1,1,1,-1,1,12000)
 const renderWork=workshopView(scene,cam,interactive)
 const portrait=new T.PerspectiveCamera(30,1,10,12000)
 const upInView=new T.Vector3()
 let displayCamera:T.Camera=cam
 const control=new OrbitControls(cam,canvas)
 control.minZoom=.5;control.maxZoom=9;control.enableDamping=false;control.screenSpacePanning=true
 const generator=new T.PMREMGenerator(renderer)
 const room=new RoomEnvironment()
 reflectionCards(room)
 scene.environment=generator.fromScene(room,.014).texture
 scene.environmentIntensity=.74
 room.dispose();generator.dispose()
 const model=await pending
 const drawHook=hookBackdrop(model.pieces)
 await input?.whenVisible?.()
 const shadows=studioLight(renderer,scene,model)
 // In a loose-part inspection the normal may point straight at the floor.
 // Move a soft fill with the observer so the black moulding and its recesses
 // are legible from either side without tinting the selected material.
 const inspectionFill=new T.DirectionalLight(0xf2f6ff,3.4)
 inspectionFill.visible=false
 scene.add(inspectionFill)
 // A feathered light follows the selected fastener, including its axial
 // travel. Angle it across the work so lips and plugs keep a readable edge.
 const workLight=new T.SpotLight(0xfff8ee,1,0,.297,.88,0)
 workLight.visible=false
 scene.add(workLight,workLight.target)
 const gl=renderer.getContext(),samples=gl.getParameter(gl.SAMPLES) as number
 // Shadows live in the same coordinates as the tyre contact patches and
 // follow perspective changes, orbit, and zoom. No extra shadow-map pass.
 const ground=new T.Group()
 const soft=document.createElement('canvas')
 soft.width=soft.height=128
 const paint=soft.getContext('2d')!
 const falloff=paint.createRadialGradient(64,64,0,64,64,64)
 for(const [t,a] of [[0,1],[.24,.87],[.57,.38],[.83,.07],[1,0]]){
  falloff.addColorStop(t,'rgba(13,18,26,'+a+')')
 }
 paint.fillStyle=falloff;paint.fillRect(0,0,128,128)
 const shade=new T.CanvasTexture(soft)
 shade.colorSpace=T.SRGBColorSpace
 function patch(x:number,y:number,width:number,depth:number,opacity:number){
  const mat=new T.MeshBasicMaterial({map:shade,transparent:true,opacity,depthWrite:false})
  const mesh=new T.Mesh(new T.PlaneGeometry(width,depth),mat)
  mesh.rotation.x=-Math.PI/2;mesh.position.set(x,y,0)
  ground.add(mesh)
 }
 const rear=model.pieces.find(p=>p.id==='rearWheel')!.mesh
 const front=model.pieces.find(p=>p.id==='frontWheel')!.mesh
 const tyres=[rear,front].map(w=>new T.Box3().setFromObject(w))
 for(const tyre of tyres){
  const {x}=tyre.getCenter(new T.Vector3())
  patch(x,tyre.min.y-1,350,219,.77)
  patch(x,tyre.min.y-2,685,466,.32)
 }
 patch(tyres[1].getCenter(new T.Vector3()).x/2,tyres[0].min.y-3,2350,935,.32)
 scene.add(ground)
 const clip=new T.Plane(new T.Vector3(0,0,-1),0)
 // Only share a material within one independently highlighted piece.
 // Lamps, plugs, cable ends and retainers change colour by individual mesh.
 // Three sorts opaque faces by material id. Retain their previous traversal
 // order at overlapping seams even when two meshes use the same material.
 let order=0
 if(interactive)renderer.setOpaqueSort((a,b)=>a.groupOrder-b.groupOrder||a.renderOrder-b.renderOrder||
  (a.object.userData.drawOrder??a.material.id)-(b.object.userData.drawOrder??b.material.id)||a.z-b.z||a.id-b.id)
 for(const p of model.pieces){
  const shared=new Map<T.Material,T.Material>()
  p.mesh.traverse(o=>{
   if(!(o instanceof T.Mesh))return
   const source=o.material
   if(interactive&&order)o.userData.drawOrder=++order
   const unique=p.id==='tailLoomC'||o.name==='chain-arch'||o.name.startsWith('rubbing-')||/^(indicator-|lock$|main-9|regulator-harness-|nose-loom-)/.test(o.name)||o.name.endsWith('-shell')
   const cached=interactive&&!unique&&shared.get(source)
   if(cached){o.material=cached;return}
   let m=o.material=o.material.clone()
   // The clear covers used to require a second complete render of every
   // opaque object even when the windscreen was a few pixels in the corner.
   // Blend the existing tint and reflections on the real surfaces on the
   // workbench. Keep the original refractive materials for film/still export.
   if(interactive&&m instanceof T.MeshPhysicalMaterial&&m.transmission>0){
    const glass=new T.MeshStandardMaterial({
     name:m.name,color:m.color,metalness:m.metalness,roughness:m.roughness,side:m.side,
     transparent:true,depthWrite:false,opacity:m.opacity*(1-m.transmission*.85)
    })
    m=o.material=glass
   }
   // Lift reflections on dark adjacent surfaces without tinting the fasteners.
   if(/^(frame|engine|lower[RL]|belly[RL])$/.test(p.id)&&m.isMeshStandardMaterial){
    m.envMap=scene.environment
    m.envMapIntensity=1.75
   }
   m.userData={opacity:m.opacity,transparent:m.transparent,depthWrite:m.depthWrite,map:m.map}
   if(interactive&&!unique)shared.set(source,m)
   if(interactive&&!order)o.userData.drawOrder=order=m.id
  })
 }
 const c=ink.getContext('2d')!
 let w=0,h=0,frame:State|null=null,manual=false,selected=-1,flip=false,ghost=false,cut=false
 let mode='',part='',fixed:Shot|null=null
 let locator=false
 let inspection:Diagram|null=null
 const selectedCenter=new T.Vector3()
 const pointer=new T.Vector2(),ray=new T.Raycaster()
 const ctx=()=>({w,h,selected,flip,ghost,cut,mode,overview:fixed===whole})
 const hits:{x:number,y:number,index:number}[]=[]
 let playing=false,introShot=false,orbiting=false,orbitFrame=0,settle=0,dragging=false
 let resizeOnDraw=false,lampQueued=false
 let overviewDraw:ReturnType<typeof overviewBatches>|undefined,scheduled=false,fromWork=false
 // A wide manual view of the seat can reuse the assembled batches.
 // Its highlighted screws must not invalidate every other matching screw.
 const seatFixings=new Set(anchors.filter(a=>a.motion==='seat').map(a=>a.key))
 const assembled=()=>interactive&&!frame&&!inspection&&!mode&&!fixed&&!cut&&!ghost
 const pausedWideWork=()=>interactive&&!playing&&!flip&&!ghost&&!cut&&selected<0&&
  (frame?.k==='seat'&&!frame.on&&fixed===whole||frame?.k==='both'&&!fixed)
 let pixelRatio=0,lastBlink:string|null=null
 function resize(width=canvas.clientWidth,height=canvas.clientHeight,dpr=drawingScale(width,height,samples,playing||orbiting)){
  if(!width||!height||width===w&&height===h&&dpr===pixelRatio)return false
  lastBlink=null
  pixelRatio=dpr
  w=width;h=height
  renderer.setDrawingBufferSize(w,h,dpr)
  ink.width=Math.round(w*dpr);ink.height=Math.round(h*dpr);c.setTransform(dpr,0,0,dpr,0,0)
  return true
 }
 function playback(active:boolean,willDraw=false){
  if(playing===active)return
  playing=active
  lastBlink=null
  // Resizing clears WebGL. When a tick is about to draw, let it set the
  // new resolution before drawing the first or last pose.
  resizeOnDraw=active||willDraw
  if(!resizeOnDraw&&resize())draw(frame,introShot)
 }
 function project(p:T.Vector3){
  const v=p.clone().project(cam)
  return [(v.x+1)*w/2,(1-v.y)*h/2]
 }
 function look(shot:Shot,ratio=1){
  const current=pos(...shot.center)
  const center=pos(...whole.center).lerp(current,ratio)
  const v=vec(shot.dir)
  if(flip)v.z*=-1
  const dir=vec(whole.dir).lerp(v,ratio).normalize()
  cam.zoom=1
  control.target.copy(center)
  cam.position.copy(center).addScaledVector(dir,4800)
  cam.lookAt(center)
  const full=Math.max(whole.span,860*w/h)
  const span=T.MathUtils.lerp(full,Math.max(shot.span,shot.span*(shot.span>=1300?.58:.79)*w/h),ratio)*mm
  cam.left=-span/2;cam.right=span/2;cam.top=span*h/w/2;cam.bottom=-cam.top
  cam.updateProjectionMatrix();control.update()
 }
 function annotate(r:State){
  hits.length=0
  if(r.k==='fend-hose'){
   const n=hoseRelease(r.t,r.on),sz=T.MathUtils.clamp(w/55,10,30)
   for(const sign of [-1,1]){
    const [x,y]=project(hoseCentre(pos,sign,0)),[u,v]=project(hoseCentre(pos,sign,n))
    c.save()
    c.beginPath();c.arc(x,y,sz,0,2*Math.PI)
    c.lineWidth=sz*.41;c.strokeStyle='#fff';c.stroke()
    c.lineWidth=sz*.19;c.strokeStyle='#bf1527';c.stroke()
    if(Math.hypot(u-x,v-y)>sz*1.7){
     c.beginPath();c.setLineDash([5,5]);c.moveTo(x,y);c.lineTo(u,v)
     c.lineWidth=2;c.strokeStyle='#951729';c.stroke()
     c.setLineDash([])
     c.translate(r.on?x:u,r.on?y:v)
     c.rotate(Math.atan2(v-y,u-x)+(r.on?Math.PI:0))
     c.translate(r.on?-sz:0,0)
     c.beginPath();c.moveTo(0,0);c.lineTo(-sz*.75,-sz*.46);c.lineTo(-sz*.75,sz*.46);c.closePath()
     c.strokeStyle='#fff';c.stroke();c.fillStyle='#d11e36';c.fill()
    }
    c.restore()
   }
   return
  }
  if(r.k==='tail-09'&&selected<0&&(r.on?r.t<.27:r.t>.8))return
  if(r.k==='indy'&&!manual&&!fixed&&!flip&&!cut){
   const lamp=model.pieces.find(p=>p.id==='blinker'+r.step.side)?.mesh
   const head=lamp?.getObjectByName('indicator-fixing')
   if(!head||!lamp)return
   const sign=r.step.side==='L'?-1:1
   const screw=r.on?r.t>.66:r.t<.34
   const origin=pos(1013,336,149*sign)
   const [x,y]=project(screw?head.getWorldPosition(new T.Vector3()):lamp.position)
   const ring=Math.max(9,Math.min(w,h)*.044)
   const scale=Math.max(1,w/765)
   c.save()
   c.lineWidth=4*scale;c.strokeStyle='#fff'
   c.beginPath();c.arc(x,y,ring,0,Math.PI*2);c.stroke()
   c.lineWidth=2*scale;c.strokeStyle='#d3122c';c.stroke()
   const [ax,ay]=project(origin),[bx,by]=project(origin.clone().add(new T.Vector3(0,0,sign*36)))
   const angle=Math.atan2(by-ay,bx-ax)+(r.on?Math.PI:0)
   const parked=r.on?r.t<.69:r.t>.33
   if(parked){
    const [u,v]=project(head.getWorldPosition(new T.Vector3()))
    const size=Math.max(10,Math.min(28,w/32)),label=r.on?'固定具 1本':'外した 1本'
    c.font='bold '+size+'px "Noto Sans JP",sans-serif'
    const width=c.measureText(label).width+size
    const tx=T.MathUtils.clamp(u-width*.5,5,w-width-5),ty=Math.max(5,v-size*3.4)
    if(v>size*2.1&&(!interactive||tx>w*.36&&tx+width<w-93||ty>72)){
     c.beginPath();c.moveTo(tx+width/2,ty+size*1.6);c.lineTo(u,v-3)
     c.lineWidth=scale*1.6;c.strokeStyle='#262a30';c.stroke()
     c.fillStyle='#252932';c.beginPath();c.roundRect(tx,ty,width,size*1.6,3*scale);c.fill()
     c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';c.fillText(label,tx+width/2,ty+size*.82)
    }
   }
   const advancing=r.on?r.t<.66||r.t>.76:r.t<.24||r.t>.34&&r.t<.88
   if(r.t>.05&&r.t<.94&&advancing){
    c.translate(x,y);c.rotate(angle)
    const len=ring+Math.min(w*.104,48*scale)
    c.beginPath();c.moveTo(ring+2,0);c.lineTo(len,0);c.moveTo(len-7*scale,-5*scale);c.lineTo(len,0);c.lineTo(len-7*scale,5*scale)
    c.lineWidth=4.5*scale;c.strokeStyle='#fff';c.stroke()
    c.lineWidth=2.2*scale;c.strokeStyle='#d3122c';c.stroke()
   }
   c.restore()
   return
  }
  const radius=w<500?11:Math.min(24,Math.max(14,w/87))
  const front=r.k==='fend-front'
  const chain=r.k==='fend-chain'
  const hugger=r.k==='fend-rear'
  const movingPanel=front?(r.on?r.t<.263:r.t>.68):chain?(r.on?r.t<.3:r.t>.66):(r.k==='high'||r.k==='low'||hugger)&&(r.on?r.t<.36:r.t>.68)
  if(front&&movingPanel&&selected<0){
   const [x,y]=project(pos(1124,363,34).add(frontTravel(r.amount(r.k))))
   const size=T.MathUtils.clamp(w*.059,31,70)
   if(x>size&&x<w-size&&y>size*.7&&y<h-size)drawSupport(c,x,y,size,'R')
  }
  if(fixed&&fixed.span===1040&&['hook','indicator','stud','reg'].includes(r.k)){
   const side=r.step.side==='L'?'L':'R'
   const {offset,rotation}=r.panelPose(side)
   const [x,y]=project(pos(785,621,side==='L'?-44:44).applyQuaternion(rotation).add(offset))
   drawSupport(c,x,y,48,side)
  }
  if(locator){
   // Indicate a region on the fairing, since the loom path is estimated.
   const positions=r.list.map(a=>project(marker(a,r,model)))
   const x=positions.reduce((n,p)=>n+p[0],0)/positions.length
   const y=positions.reduce((n,p)=>n+p[1],0)/positions.length
   c.save();c.beginPath();c.roundRect(x-49,y-37,98,74,9)
   c.fillStyle='rgba(255,30,42,.12)';c.fill()
   c.strokeStyle='#fff';c.lineWidth=9;c.stroke()
   c.strokeStyle='#d41029';c.lineWidth=5;c.stroke();c.restore()
   return
  }
  // Label the supporting action, not an exact hand location. Keep the
  // underside visible and carry the indication with the supported shell.
  if(r.k==='indicator'&&selected<0&&!fixed){
   const side=r.step.side==='L'?'L':'R'
   const visible=r.on?1-ease(r.t,.135,.23):ease(r.t,.76,.86)
   if(visible>0){
    const {offset,rotation}=r.panelPose(side)
    const hand=pos(790,625,side==='L'?-44:44).applyQuaternion(rotation).add(offset)
    const [x,y]=project(hand)
    const size=T.MathUtils.clamp(w*.085,35,98)
    if(x>size/2&&x<w-size/2&&y>0&&y<h){
     c.save();c.globalAlpha=visible
     drawSupport(c,x,Math.min(y,h-size*.66-2),size,side)
     c.restore()
    }
   }
  }
  if(r.k==='both'&&selected<0&&!manual&&!flip&&!cut&&!ghost&&fixed!==whole)jointTags(c,project,r,w,h)
  if(r.k==='chain-check'&&r.t<.78&&!fixed&&!manual){
   const [x,y]=project(pos(341,439,-77))
   const width=T.MathUtils.clamp(w*.12,38,134)
   c.save()
   c.globalAlpha=1-ease(r.t,.46,.78)
   c.strokeStyle='#fff';c.lineWidth=5
   c.beginPath();c.ellipse(x,y,width,width*.34,0,0,2*Math.PI)
   c.stroke();c.strokeStyle='#b81826';c.lineWidth=2.6;c.stroke();c.restore()
  }
  if(r.k==='chain-check'&&!manual&&!fixed&&!flip&&!cut){
   // Lines end on two different mouldings. Keep the labels in the centre
   // band clear of the corner controls on short landscape displays.
   const size=T.MathUtils.clamp(Math.min(w*.035,h*.073),12,32)
   const tag=(p:T.Vector3,caption:string,color:string,x:number,y:number)=>{
    const [u,v]=project(p)
    if(u<0||u>w||v<0||v>h)return
    c.save()
    c.font='bold '+size+'px "Noto Sans JP",sans-serif'
    const box=c.measureText(caption).width+size*1.2
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v)
    c.strokeStyle='#fff';c.lineWidth=size*.28;c.stroke()
    c.strokeStyle=color;c.lineWidth=size*.14;c.stroke()
    c.fillStyle=color
    c.beginPath();c.arc(u,v,size*.24,0,Math.PI*2);c.fill()
    c.lineWidth=size*.095;c.strokeStyle='#fff';c.stroke()
    c.beginPath();c.roundRect(x-box/2,y-.84*size,box,1.68*size,size*.31);c.fill();c.stroke()
    c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle'
    c.fillText(caption,x,y+.04*size)
    c.restore()
   }
   tag(pos(279,442,-84),'外す','#ab1126',w*.59,h*.304)
   tag(pos(472,489,-85),'残す','#005e83',w*.416,h*.788)
  }
  if(chain&&movingPanel&&selected<0&&!fixed){
   const p=pos(255,443,-77).add(chainTravel(r.amount(r.k,'L'),r.on))
   const [x,y]=project(p),size=T.MathUtils.clamp(w*.076,32,78)
   if(x>size/2&&x<w-size/2&&y>0&&y<h-size*1.25)drawSupport(c,x,y+size*.37,size,'L')
  }
  if(hugger&&selected<0&&(!r.on||r.t<.65)){
   const p=pos(391,368,-19).add(huggerTravel(r.amount(r.k),r.on))
   const [x,y]=project(p),size=T.MathUtils.clamp(w*.082,34,82)
   // In an enlarged view, keep a support reminder in the corner instead
   // of suggesting an exact hand position at an inferred mounting hole.
   if((interactive&&w<=500||(cam.right-cam.left)/cam.zoom<300*mm)&&!fixed)drawSupport(c,w-size*.78,h-size*.96,size,'L')
   else if(x>size/2&&x<w-size/2&&y>0&&y<h-size*.68)drawSupport(c,x,y,size,'L')
  }
  // During the hand-off the live plug stays on the loom, projected onto
  // the fork from this angle. Keep its label in the close-up only.
  if(r.k==='indicator'&&selected<0&&!fixed&&(r.on?r.t<.17:r.t>.73))return
  const upperClose=!manual&&!flip&&!fixed&&(r.k==='hook'||r.k==='stud'&&r.on&&r.t<.43&&selected<0)
   &&(introShot||selected>=0)&&hookGuide(c,project,r,w,h,Math.max(0,selected),r.k==='hook'&&!ghost&&!cut)
  // On narrow screens the four infill arrows would cross the opposite
  // rivets. Leave all numbers visible, showing the active tool axis only.
  const travelArrow=(centre:T.Vector3,at:(t:number)=>T.Vector3)=>{
   const t=r.amount(r.k,chain?'L':'C')
   const d=at(t+.025).sub(at(t-.025))
   if((chain||hugger||front)&&(t===0||t===1||d.lengthSq()<1e-10))return
   const [x,y]=project(centre.add(at(t)))
   const [xx,yy]=project(centre.clone().addScaledVector(d,r.on?-1:1))
   const angle=Math.atan2(yy-y,xx-x)
   c.save();c.translate(x,y);c.rotate(angle)
   const len=Math.min(64,Math.max(32,radius*2.6))
   c.beginPath();c.moveTo(0,0);c.lineTo(len,0);c.moveTo(len-10,-9);c.lineTo(len,0);c.lineTo(len-10,9)
   c.lineCap='round';c.lineJoin='round';c.strokeStyle='#fff';c.lineWidth=7;c.stroke()
   c.strokeStyle='#bb132d';c.lineWidth=3.5;c.stroke();c.restore()
  }
  if(r.k==='rubber'){
   const n=r.amount('rubber')
   if(r.on&&r.t<.215&&!fixed){
    const size=T.MathUtils.clamp(w*.045,16,51)
    c.save()
    c.globalAlpha=1-ease(r.t,.13,.215)
    for(const sign of [-1,1]){
     const [mx,my]=project(pos(...mirrorMount(sign).center))
     c.beginPath();c.arc(mx,my,size,0,Math.PI*2)
     c.strokeStyle='#fff';c.lineWidth=size*.17;c.stroke()
     c.strokeStyle='#c72517';c.lineWidth=size*.08;c.stroke()
    }
    c.restore()
   }
   const [x,y]=project(pos(1062,304,0).add(cockpitTravel(n)))
   // One shared handling reminder follows the assembly, without marking
   // speculative contact points on the lens, shell or loom.
   const s=T.MathUtils.clamp(Math.min(w*.075,h*.13),22,68)
   if(x>0&&x<w&&y>-s&&y<h+s){
    c.save()
    c.translate(T.MathUtils.clamp(x,1.56*s,w-1.56*s),T.MathUtils.clamp(y+.71*s,s,h-.85*s))
    c.beginPath();c.roundRect(-1.45*s,-s*.48,2.9*s,.96*s,s*.21)
    c.fillStyle='rgba(20,24,29,.94)';c.fill()
    c.strokeStyle='#fff';c.lineWidth=Math.max(1,s*.035);c.stroke()
    drawSupport(c,-.99*s,-.33*s,s,'R')
    drawSupport(c,.99*s,-.33*s,s,'L')
    c.textAlign='center';c.textBaseline='middle';c.fillStyle='#fff'
    c.font='700 '+Math.round(.52*s)+'px system-ui,sans-serif'
    c.fillText('2人',0,0)
    c.restore()
   }
   const moving=r.on?(r.t>.08&&r.t<.46||r.t>.65&&r.t<.9):(r.t>.16&&r.t<.39||r.t>.55&&r.t<.91)
   if(moving)travelArrow(pos(1181,228,0),cockpitTravel)
   return
  }
  // The panel has its own chapter with no selectable screw targets.
  // Track its movement directly, clear of the supporting-hand reminder.
  if(front&&movingPanel){
   travelArrow(pos(1098,418,0),time=>frontTravel(T.MathUtils.clamp(time,0,1)))
   return
  }
  if(chain&&movingPanel){
   travelArrow(pos(309,440,-75),time=>chainTravel(time,r.on))
   return
  }
  if(hugger&&movingPanel){
   travelArrow(pos(425,373,14),time=>huggerTravel(time,r.on))
   return
  }
  const smallStay=interactive&&r.k==='tail-03'&&(w<=500||h<240)
  const compact=w<=500&&selected<0&&(r.k==='low'||r.k==='high')
  r.list.forEach((a,index)=>{
   if(smallStay&&selected>=0&&selected!==index)return
   if(r.k==='tail-03'&&r.on){
    const plug=selected>=0?r.list[selected].kind==='coupler':r.t>.765
    if((a.kind==='coupler')!==plug)return
   }
   if(r.k==='tail-06'||r.k==='tail-07'||r.k==='tail-08'){
    const current=r.list.findIndex((_,i)=>r.t<=r.segment(i)!.to)
    if(index!==(selected>=0?selected:current<0?r.list.length-1:current))return
    if(selected<0&&((r.k==='tail-07'&&!r.on&&r.t>.27&&r.t<.43)||
      (r.k==='tail-08'&&(r.on?r.t>.43&&r.t<.54||r.t>.91:r.t>.74))))return
   }
   if(movingPanel){
    if(r.k==='high'&&index%2||r.k==='low'&&index)return
    const sign=a.side==='L'?-1:1
    travelArrow(r.k==='low'?pos(910,610,0):pos(1010,360,sign*88),
     time=>infillTravel(r.k,T.MathUtils.clamp(time,0,1),sign))
    return
   }
   if(r.k==='nose'){
    if(selected>=0&&selected!==index)return
    if(selected<0&&Math.abs(cam.position.z-control.target.z)>1400&&
      (cam.position.z>control.target.z)!==(a.side==='R'))return
    if(!r.on&&r.bolt(a).n===1&&selected<0)return
   }
   if(chain){
    if(selected>=0&&index!==selected)return
    const track=r.bolt(a)
    if(!r.on&&track.n>=.999&&selected<0)return
    if(selected<0&&r.list.some(item=>item!==a&&r.bolt(item).u>0&&r.bolt(item).u<1))return
   }
   if(hugger){
    if(selected>=0&&selected!==index)return
    if(selected<0&&r.bolt(a).n>=1)return
    if(!fixed&&selected<0&&introShot&&r.list.some(o=>o!==a&&r.bolt(o).u>0&&r.bolt(o).u<1))return
   }
   const p=marker(a,r,model)
   const [x,y]=project(p)
   if(x<0||x>w||y<0||y>h)return
   if(front){
    if(selected>=0&&index!==selected)return
    if(!r.on&&r.bolt(a).n>=.999)return
    if(!fixed&&selected<0&&r.list.some(o=>o!==a&&r.bolt(o).u>0&&r.bolt(o).u<1))return
    const z=cam.position.z-control.target.z
    if(selected<0&&Math.abs(z)>1900&&(z>0)!==(a.side==='R'))return
   }
   if(r.k==='mirror'){
    const track=r.bolt(a)
    if(selected>=0&&index!==selected)return
    if(!fixed&&a.side!==(r.list[selected]?.side??(r.t<.5?'R':'L'))&&(selected>=0||mirrorZoom(r)>.65))return
    if(selected<0&&(track.n>=1||r.list.some(other=>other!==a&&r.bolt(other).u>0&&r.bolt(other).u<1)))return
   }
   if(r.k==='lift'&&!fixed&&introShot&&selected<0){
    const current=r.list.find(item=>r.bolt(item).u>0&&r.bolt(item).u<1)
    if(current&&current.key!==a.key)return
   }
   if(r.k==='both'&&selected<0&&(x<radius||x>w-radius)&&!r.bolt(a).u)return
   // Clear both halves and the locking tab. Short corner marks leave the
   // cable path visible above and below a zoomed-in connector.
   const connector=a.kind==='coupler'
   // In portrait the two badges share the narrow strip between the
   // instructions and the overview. Keep the centre free for the arrow.
   const smallPair=r.k==='reg'&&w<=500&&!fixed
   if(smallPair&&selected>=0&&selected!==index)return
   const rivet=selected===index&&a.kind==='rivet'
   const jointDetail=(chain||hugger||front)&&(selected===index||!fixed&&r.bolt(a).u>0&&r.bolt(a).u<1)
   const clear=jointDetail?Math.max(12,Math.min(h*.18,8*w*cam.zoom/(cam.right-cam.left))):r.k==='hook'&&introShot&&selected<0?radius*1.15:connector&&selected<0?
    Math.max(10,Math.min(h*.1,10*w*cam.zoom/(cam.right-cam.left))):
    selected===index?Math.max(rivet?20:16,Math.min(h*(connector?.23:.18),(connector?13:rivet?8:7)*w*cam.zoom/(cam.right-cam.left))):0
   const active=selected===index||(selected<0&&(r.k==='rad'?Math.floor(r.t*r.list.length)===index:r.bolt(a).u>0&&r.bolt(a).u<1))
   const dir=vec(a.axis).multiplyScalar(r.on?-1:1)
   const tab=a.motion==='tail-06'||a.motion==='tail-07'
   // Keep a witness on the original seat as the tool and fixing travel.
   if((a.kind==='screw'||a.kind==='rivet'||a.kind==='nut')&&r.bolt(a).n>.04&&r.k!=='rad'){
    const [ox,oy]=project(pos(...a.position))
    if(Math.hypot(ox-x,oy-y)>radius*1.65){
     c.save();c.beginPath();c.setLineDash([4,4]);c.moveTo(x,y);c.lineTo(ox,oy)
     c.lineWidth=2;c.strokeStyle='#9d2936';c.stroke();c.setLineDash([])
     c.beginPath();c.arc(ox,oy,radius*.53,0,2*Math.PI);c.lineWidth=4;c.strokeStyle='#fff';c.stroke()
     c.lineWidth=2;c.strokeStyle='#881722';c.stroke();c.restore()
    }
   }
   if(r.k==='lift'){
    // The red number stays on the front tongue. During the lift only,
    // draw the vertical motion at the rear edge that actually changes height.
    const u=r.bolt(a).u
    if(u<=.09||u>=.91)dir.set(0,0,0)
    else if(r.amount('lift',a.side)<(r.on?.45:.36)){
     const trim=model.pieces.find(o=>o.id==='trim'+a.side)?.mesh
     if(trim){
      const base=pos(848,233,127*(a.side==='R'?1:-1)).applyQuaternion(trim.quaternion).add(trim.position)
      const [rx,ry]=project(base)
      const [qx,qy]=project(base.clone().add(new T.Vector3(0,r.on?-78:78,0)))
      const angle=Math.atan2(qy-ry,qx-rx)
      c.save();c.translate(rx,ry);c.rotate(angle)
      const len=Math.max(34,Math.min(74,Math.hypot(qx-rx,qy-ry)))
      c.beginPath();c.moveTo(0,0);c.lineTo(len,0);c.lineTo(len-11,-8);c.moveTo(len,0);c.lineTo(len-11,8)
      c.lineCap='round';c.strokeStyle='#fff';c.lineWidth=7;c.stroke()
      c.strokeStyle='#b31322';c.lineWidth=3.5;c.stroke();c.restore()
     }
     dir.set(0,0,0)
     // When showing the rear lift, the tongue may reach the top edge.
     // Keep the rear arrow, but do not pin a cropped badge to that edge.
     if(Math.min(x,w-x,y,h-y)<radius*2.5)return
    }
   }
   let [ax,ay]=project(p.clone().addScaledVector(dir,70))
   const d=Math.hypot(ax-x,ay-y)
   if(d>4&&!jointDetail&&!upperClose&&(!compact&&!smallStay||active)&&a.motion!=='tail-08'&&r.k!=='rad'&&r.k!=='stud'&&a.kind!=='coupler'&&(a.kind!=='nut'||active&&r.bolt(a).hand)){
    const dx=(ax-x)/d,dy=(ay-y)/d,len=clear+radius*(tab||r.k==='hook'&&introShot?4.5:2.35)
    ax=x+dx*len;ay=y+dy*len
    c.beginPath();c.moveTo(x+clear*dx,y+clear*dy);c.lineTo(ax,ay);c.moveTo(ax-dx*8-dy*5,ay-dy*8+dx*5);c.lineTo(ax,ay);c.lineTo(ax-dx*8+dy*5,ay-dy*8-dx*5)
    c.strokeStyle='#fff';c.lineWidth=5;c.stroke();c.lineWidth=2.5;c.strokeStyle='#b31322';c.stroke()
   }
   const sign=a.side==='L'?-1:1
   let bx=x+sign*(radius*1.85+clear*.7),by=y-radius*1.8-clear*.7
   if(jointDetail){
    bx=x+sign*(clear+radius*2.3);by=y+radius*.86
    if(front){
     // Keep the number and its leader perpendicular to the driver, with
     // room below the view controls when the mobile canvas is short.
     bx=x+sign*radius*.7
     const gap=clear+radius*2.1
     by=y+(interactive&&w<1000&&y-gap<69?gap:-gap)
    }
   }
   if(tab){
    bx=x+sign*(radius*2.95+clear)
    by=y+(ay<y?1:-1)*(radius*2.35+clear*.5)
   }
   if(r.k==='both'&&selected<0&&w<=420){
    bx=x+(x<w/2?-1:1)*radius*2.35
    by=y
   }
   if(r.k==='hook'&&(introShot||upperClose)){
    bx=x-sign*radius*2.6
    by=y+radius*2.55
   }
   if(connector){
    bx=x+sign*(clear+radius*1.85)
    by=y-clear*.95
   }
   if(smallPair){
    const edge=index===0?-1:1
    const inset=radius+4
    bx=T.MathUtils.clamp(x+edge*(clear+radius*2),86+inset,w-56-inset)
    by=T.MathUtils.clamp(y+clear*.7,72+inset,h-inset)
   }
   if(compact){
    bx=x+(x<w/2?-1:1)*radius*2.9
    by=y+(y<h*.48?-1:1)*radius*1.55
    by=Math.max(67,by)
    if(by>h-62)bx=T.MathUtils.clamp(bx,104,w-66)
   }
   // Put the two rows of hanger numbers outside the driver paths. Leave
   // the map, subtitles and movie shortcut accessible on 320px phones.
   if(smallStay&&!connector&&selected>=0){
    bx=x+clear+radius*2.45
    by=y
   }
   if(smallStay&&!connector&&selected<0&&!manual&&!flip){
    bx=x<w/2?Math.max(114,x-4*radius):Math.min(w-78,x+4*radius)
    const top=Math.min(90,h-radius-50)
    by=a.side==='L'?Math.max(top,y):T.MathUtils.clamp(y,top+44,h-radius-4)
   }
   if(a.kind==='nut'&&!fixed&&(selected>=0||mirrorZoom(r)>.7)){
    // Leave the full socket travel and both nut centres clear of the label.
    bx=x-sign*radius*3.75
    by=y+(index%2?-1:1)*radius*2.7
    if(w<=500){
     bx=T.MathUtils.clamp(bx,110+radius,w-radius-6)
     by=Math.min(h-radius-5,Math.max(69+radius,by))
     if(Math.abs(x-bx)<radius*2.5)bx=Math.min(w-radius-6,x+radius*4.7)
    }
   }
   for(let j=0;j<10;j++){
    bx=T.MathUtils.clamp(bx,radius+3,w-radius-3);by=T.MathUtils.clamp(by,radius+3,h-radius-3)
    const hud=w<1000&&!location.search.includes('capture')&&((by<66&&(bx<110||bx>w-190))||(by>h-62&&(bx<100||compact&&bx>w-64)))
    if(!hud&&!hits.some(b=>Math.hypot(b.x-bx,b.y-by)<radius*2.25))break
    const ang=j*2.4
    // On a short screen the tool strip can force the number back over
    // the selected head. Keep the badge beyond the rim on every retry.
    const offset=clear+radius*(2.4+j*.43)
    bx=x+(clear?sign:1)*Math.cos(ang)*offset
    by=y+Math.sin(ang)*offset
   }
   hits.push({x:bx,y:by,index})
   const line=Math.max(1,Math.hypot(bx-x,by-y))
   if(connector&&active){
    if(couplerMoving(r,a)&&d>4){
     // Keep the movement cue beside the moving shell, off the release tab.
     const dx=(ax-x)/d,dy=(ay-y)/d
     const length=Math.max(18,Math.min(58,clear*1.6))
     const side=bx>x?-1:1
     const tangent=(dy<0?1:-1)*side*(clear+radius*.8)
     c.save();c.translate(x-dy*tangent,y+dx*tangent);c.rotate(Math.atan2(dy,dx))
     c.beginPath();c.moveTo(-length/2,0);c.lineTo(length/2,0)
     c.lineTo(length/2-7,-6);c.moveTo(length/2,0);c.lineTo(length/2-7,6)
     c.lineCap='round';c.strokeStyle='#fff';c.lineWidth=6;c.stroke()
     c.strokeStyle='#b31322';c.lineWidth=3;c.stroke();c.restore()
    }
   }
   c.beginPath();c.moveTo(connector?x+Math.sign(bx-x)*clear:x+clear*(bx-x)/line,connector?y+Math.sign(by-y)*clear:y+clear*(by-y)/line);c.lineTo(bx,by);c.strokeStyle='#ffffff';c.lineWidth=3;c.stroke()
   c.strokeStyle='#272b33';c.lineWidth=1.35;c.stroke()
   c.beginPath()
   if(connector){
    for(const sx of [-1,1])for(const sy of [-1,1]){
     const dx=sx*clear,dy=sy*clear
     c.moveTo(x+dx*.58,y+dy);c.lineTo(x+dx,y+dy);c.lineTo(x+dx,y+.58*dy)
    }
   }else if(!jointDetail)c.arc(x,y,clear||(active?9:6),0,Math.PI*2)
   c.strokeStyle='#fff';c.lineWidth=rivet?6:4;c.stroke();c.strokeStyle='#c61026';c.lineWidth=2;c.stroke()
   c.beginPath();c.arc(bx,by,radius,0,Math.PI*2);c.fillStyle=active?'#cf1027':'#171b20';c.fill()
   c.strokeStyle='#fff';c.lineWidth=1.5;c.stroke()
   c.textBaseline='middle';c.textAlign='center';c.fillStyle='#fff';c.font='bold '+(radius+1)+'px Arial';c.fillText(String(index+1),bx,by+1)
  })
 }
 function mirrorZoom(r:State){
  const local=r.t%0.5
  return r.on?ease(local,.105,.14)*(1-ease(local,.464,.50)):ease(local,.012,.072)*(1-ease(local,.396,.43))
 }
 // In mechanical steps colour and transparency depend only on selection,
 // root focus and view. Leave animated fades, plugs and lamps uncached.
 const steadySteps=new Set(['seat','trim','lift','battery','two','three','guard','low','high','rad','both','hook'])
 const painted=new Map<T.Object3D,boolean>()
 let styleKey=''
 function draw(r:State|null=frame,intro=false,labels=true){
  if(resizeOnDraw){resizeOnDraw=false;resize()}
  if(!w||!h)return
  introShot=intro
  frame=r
  if(orbitFrame){cancelAnimationFrame(orbitFrame);orbitFrame=0}
  // In the stationary final inspection only the two lamps change. Keep
  // updating the clock and scrubber, but submit a new vehicle frame only
  // for a light transition. Orbit, resize, pause and export still redraw.
  const light=r?.k==='final'&&Math.sin(r.t*12*Math.PI)>0?(r.t<.5?'blinkerR':'blinkerL'):''
  const blink=interactive&&playing&&labels&&r?.k==='final'&&!r.list.length&&
   !manual&&!fixed&&!flip&&!ghost&&!cut&&selected<0?light:null
  if(blink!==null&&blink===lastBlink)return
  lastBlink=blink
  const active=pose(model,r,mode,part)
  if(inspection){
   const v=inspection
   const assembly=v.mode==='solo'?inspections.find(entry=>entry.roots.includes(v.picked.id)):undefined
   for(const {id,mesh} of model.pieces){
    const part=v.items.find(p=>p.id===id)
    const hit=v.picked.id===id
    if(!part){if(v.mode!=='bike')mesh.visible=false;continue}
    // Keep the upper flange and moulded lugs on the loose side shell.
    // The stationary receiver, cables and removable screws stay on their
    // own part views. The inner return is modelled behind the painted skin.
    const attached=part.side===v.picked.side&&assembly?.include.includes(id)===true
    mesh.visible=v.mode!=='solo'||hit||attached
    if(hit&&v.mode!=='solo')active.add(id)
    if(v.mode!=='solo'&&(!v.only||part.key===v.picked.key&&part.side===v.picked.side)){
     const [x,y,z]=part.move
     mesh.position.addScaledVector(new T.Vector3(x,y,z),v.fraction*(part.fastener?1.34:1))
    }
    if(hit&&(!manual||v.locate)){
     const bounds=new T.Box3().setFromObject(mesh),size=bounds.getSize(new T.Vector3())
     const center=bounds.getCenter(selectedCenter)
     if(manual)continue
     const local=v.angle==='face'||v.angle==='reverse'
     const dir=local?surfaceView(part,v.angle==='reverse'):directions[v.angle]
     // Keep the two bores level when matching the upper panel to a loose-part photo.
     if(local&&id.startsWith('radUpper'))cam.up.set(-.569,.689,part.side==='R'?-.449:.449).normalize()
     else cam.up.set(0,1,0)
     fixed=v.mode==='solo'?{center:[center.x/mm+260,533-center.y/mm,center.z/mm],span:Math.max(v.locate&&part.fastener?8:40,size.length()/mm*(local?1.14:1.34)),dir}
      :{...whole,dir,span:1780}
    }
   }
  }
  // Hold a stable wide shot for the visible travel of the supported
  // panel. Return to the plug only after bringing the panel alongside.
  const detach=r?.k==='indicator'?(r.on?1-ease(r.t,.135,.245):ease(r.t,.655,.84)):0
  const a=r?.list[selected]
  const handoff=r?.k==='stud'&&r.on&&intro&&!manual&&(!fixed||!labels)&&!a
  const upperJoint=r?.k==='hook'||handoff&&r.t<.575
  const rearSocket=r?.list.find(pin=>pin.motion==='tail-02')
  const rearFocus=!fixed&&rearSocket&&r?(a?Number(a===rearSocket):r.on?ease(r.t,.71,.815):ease(r.t,0,.15)):0
  const lockFocus=r?.k==='tail-08'&&!fixed?(a?Number(a.motion==='tail-08'):lockTiming(r.t,r.on).focus):0
  const showLugs=r&&(r.k==='tail-06'||r.k==='tail-07'||r.k==='tail-08'&&r.on&&r.t<.54)
  const lugSide=showLugs?(a??r.list.find((_,i)=>r.t<=r.segment(i)!.to)??r.list[r.list.length-1])?.side:undefined
  const locatorFocus=r?.k==='rubber'&&!fixed&&!manual&&intro?
  r.on?ease(r.t,.29,.465)*(1-ease(r.t,.841,.971)):ease(r.t,.03,.19)*(1-ease(r.t,.5,.665)):0
 const lampFocus=!fixed&&r?(r.k==='tail-10'?1:r.k==='tail-09'?r.on?1-ease(r.t,.145,.27):ease(r.t,.8,1):0):0
  if(fixed)look(fixed)
  else if(!manual){
   let shot=r?focus(r.step):whole
   if(r?.k==='fend-identify'&&r.moves.has('fend-rear')&&intro){
    const u=ease(r.t,.08,.92)
    shot.center=[461-41*u,418-45*u,0]
    shot.span=1030-685*u
    shot.dir=[-.28+.70*u,.52+.48*u,-1+.57*u]
   }
   if(r?.k==='chain-check'&&!a){
    const t=ease(r.t,.05,.89)
    shot={center:[635-279*t,383+68*t,-73],dir:[-.23,.2-.094*t,-1],span:1370-1016*t}
   }
   if(r?.k==='fend-chain'&&!a){
    const n=r.amount(r.k,'L'),track=chainTravel(n,r.on)
    shot={center:[349+.84*track.x/mm,439-.83*track.y/mm,-75+.86*track.z/mm],dir:[-.33,.31+.25*n,-1],span:425+55*n}
    if(r.step.clip?.parked===false&&intro){
     const u=ease(r.progress,.04,.92)
     shot.center=[349-30*u,439+31*u,-75]
     shot.span=425+240*u
     shot.dir=[-.33+.22*u,.31-.21*u,-1]
    }
    for(const [i,item] of r.list.entries()){
     const u=r.bolt(item).u
     if(u<=0||u>=1)continue
     const close=ease(u,0,.21)*(1-ease(u,.81,1))
     const [x,h,z]=item.position
     const aim=new T.Vector3(...shot.center).lerp(new T.Vector3(x,h,z+item.axis[2]*(4+11*r.bolt(item).n)),close)
     const angle=close*(i?.43:2.09)
     shot={center:aim.toArray(),dir:[-.33-Math.sin(angle)*.36,.31-.20*close,-Math.cos(angle*1.14)],span:T.MathUtils.lerp(shot.span,58,close)}
    }
   }
   if(r?.k==='fend-rear'&&!a){
    const n=r.amount(r.k),track=huggerTravel(n,r.on)
    shot.center=[420+.5*track.x/mm,373-.6*track.y/mm,.6*track.z/mm]
    shot.span=345+139*n
    shot.dir=[.42,1,-.43+.20*n]
    if(r.step.clip?.parked===false&&intro){
     // Inspect the fitted edge in profile, without moving the wheel or
     // claiming a dimensional clearance from this estimated geometry.
     const u=ease(r.progress,.03,.84)
     shot.dir=[.42-.72*u,1-.79*u,-.43-.57*u]
     shot.center=[420-39*u,373+24*u,0]
     shot.span=345+118*u
    }
   }
   if(r&&!a&&(r.k==='fend-front'||r.k==='fend-hose'||r.k==='fend-front-view'))shot=frontShot(r)
   if(a&&r){
    const p=marker(a,r,model)
    const dir=vec(a.axis)
    if(r.k==='both')dir.copy(vec(underAngle))
    else if(r.k==='fend-chain')dir.set(-.51,.12,a.axis[2])
    else if(a.kind==='nut')dir.set(.79,-.62,a.side==='L'?.89:-.89)
    else if(a.motion==='tail-06'||a.motion==='tail-07')dir.set(-.65,.6,a.side==='L'?-1:1)
    else if(a.kind==='coupler')dir.copy(vec(shot.dir))
    else if(Math.abs(dir.y)>.9){dir.x=-.42;dir.z=a.side==='L'?-.46:.46}
    else if(a.kind==='point')dir.copy(vec(shot.dir))
    else {dir.x+=.42;dir.y+=.31}
    shot={center:[p.x/mm+260,533-p.y/mm,p.z/mm],span:a.kind==='coupler'?83:a.kind==='point'?140:89,dir:dir.toArray()}
   }
   if(!a&&r?.k==='tail-07'&&!r.on){
    const turn=ease(r.t,.27,.43)
    const swing=Math.sin(turn*Math.PI)
    shot={center:[300-69*turn,174,91-181*turn],span:338+118*swing,
     dir:[-.56-.66*swing,.46+.37*swing,1-2*turn]}
   }
   // Track each locating tongue along the moving panel, easing between
   // adjacent joints. Keep the handover across the bike wide and unobscured.
   if(r&&!a&&showLugs){
    const count=r.k==='tail-08'?3:r.list.length
    const cross=r.k==='tail-07'&&!r.on
    const point=marker(r.list[0],r,model)
    for(let i=1;i<count;i++){
     const start=r.segment(i)!.from
     const blend=cross&&i===1?ease(r.t,.27,.43):ease(r.t,start-.052,start+.052)
     if(blend>0)point.lerp(marker(r.list[i],r,model),blend)
    }
    const enter=ease(r.t,0,.10)
    const move=cross?1-ease(r.t,.21,.31)*(1-ease(r.t,.39,.49)):1
    const leave=r.k==='tail-08'?1-ease(r.t,.41,.54):1-ease(r.t,.91,1)
    const zoom=enter*move*leave
    const close=new T.Vector3(point.x/mm+260,533-point.y/mm,point.z/mm)
    shot={center:new T.Vector3(...shot.center).lerp(close,zoom).toArray(),span:T.MathUtils.lerp(shot.span,137,zoom),dir:shot.dir}
   }
   if(r?.k==='nose'&&!a&&intro){
    const t=r.t
    const left=r.on?ease(t,.222,.31)*(1-ease(t,.684,.77)):ease(t,.422,.568)
    const sign=1-2*left
    const handover=Math.sin(left*Math.PI)
    const zoom=ease(t,0,.122)*(1-ease(t,.892,1))*(1-.98*handover)
    const anchor=r.list[left<.5?0:1].position
    const centre=new T.Vector3(...anchor)
    centre.z+=sign*9
    shot={center:new T.Vector3(925,242,0).lerp(centre,zoom).toArray(),
     span:T.MathUtils.lerp(548,137,zoom),dir:[-.56,.45+.75*handover,sign]}
   }
   if(r?.k==='mirror'&&!a){
    // Keep both caps and nuts in one underside shot. Pull back for the lift.
    const sign=r.t<.5?1:-1
    const zoom=mirrorZoom(r)
    const target=new T.Vector3(...mirrorMount(sign).center)
    target.y+=4
    target.z-=7*sign
    const view=new T.Vector3(.79,-.62,-sign*.89).normalize()
    const through=new T.Vector3(-.5,1,0).multiplyScalar(.95*Math.sin(zoom*Math.PI))
    shot={center:new T.Vector3(...shot.center).lerp(target,zoom).toArray(),span:T.MathUtils.lerp(shot.span,81,zoom),
     dir:vec(shot.dir).normalize().lerp(view,zoom).add(through).normalize().toArray()}
   }
   if(r&&intro&&!a&&r.k!=='rad'&&r.k!=='nose'&&r.k!=='mirror'&&r.k!=='fend-chain'&&r.k!=='fend-front'){
    // The interactive guide already opens on the seat. Move continuously
    // from that view into the first fixing, including during a paused seek.
    const first=interactive&&r.k==='seat'&&!r.on?r.segment(0):undefined
    const item=first&&r.t<=first.from?r.list[0]:r.list.find(m=>r.bolt(m).u>0&&r.bolt(m).u<1)
    if(item&&['screw','rivet','terminal'].includes(item.kind)){
     const u=r.bolt(item).u
     const travel=r.k==='fend-rear'?.17:r.k==='both'&&r.on?.26:.155
     const zoom=first&&item===r.list[0]?ease(r.t,0,first.from+(first.to-first.from)*travel):ease(u,0,travel)
     const ratio=(r.bolt(item).hand?(r.k==='fend-rear'?.46:0):1)*zoom*(1-ease(u,1-travel,1))
     const dir=vec(item.axis)
     if(r.k==='fend-rear')dir.set(.72,.87,item.side==='L'?-.8:.82)
     else if(r.k==='both')dir.set(0,-1,1.08)
     else if(Math.abs(dir.y)>.9){dir.x=-.69;dir.z=item.side==='L'?-1:1}
     else if(item.kind==='rivet'){dir.y-=.47;dir.z+=item.side==='L'?.76:-.76}
     else {dir.x+=.66;dir.y+=.46}
     const start=new T.Vector3(...shot.center)
     const target=new T.Vector3(...item.position)
     target.x+=item.axis[0]*20;target.y-=item.axis[1]*20;target.z+=item.axis[2]*20
     // Leave a strip of the neighbouring component around the tool so
     // the owner can identify which of several similar heads is moving.
     const closeSpan=r.k==='both'?115:r.k==='seat'?165:r.k==='fend-rear'?82:item.kind==='terminal'?144:item.kind==='rivet'?126:107
     shot={center:start.lerp(target,ratio).toArray(),span:T.MathUtils.lerp(shot.span,closeSpan,ratio),dir:vec(shot.dir).lerp(dir.normalize(),ratio).toArray()}
    }
   }
   if(r?.k==='lift'&&!a){
    const item=r.list.find(anchor=>r.bolt(anchor).u>0&&r.bolt(anchor).u<1)
    shot.dir=[-.74,1,.13]
    shot.center=[931,206,0]
    shot.span=463
    if(item&&intro){
     const u=r.bolt(item).u
     const tongue=ease(r.amount('lift',item.side),.22,.46)
     const zoom=ease(u,0,.16)*(1-ease(u,.82,1))
     const sign=item.side==='R'?1:-1
     const target=new T.Vector3(873+139*tongue,215-23*tongue,sign*(120-24*tongue))
     shot.center=new T.Vector3(...shot.center).lerp(target,zoom).toArray()
     shot.dir=vec(shot.dir).lerp(new T.Vector3(-.24,1,sign*.64),zoom).toArray()
     shot.span=T.MathUtils.lerp(463,210-38*tongue,zoom)
    }
   }
   if(r?.k==='indy'){
    const s=r.step.side==='L'?-1:1
    const pull=r.on?1-ease(r.t,.12,.69):ease(r.t,.33,.88)
    const close=(!intro||r.on?1:ease(r.t,0,.15))
    const zoom=r.on?ease(r.t,.55,.76):1-ease(r.t,.22,.4)
    const distance=T.MathUtils.lerp(225,151,zoom)
    shot={center:[T.MathUtils.lerp(940,1008,close),T.MathUtils.lerp(368,332,close),s*(151+27*pull+10*(1-zoom))],
     dir:[-1.42,.39+.18*pull,1.08*s],span:T.MathUtils.lerp(505,distance,close)*Math.max(1,w/h/2.6)}
   }
   if(r&&intro&&!a&&(r.k==='hook'||handoff))shot=slotView(r,shot,undefined,interactive)
   if(r?.k==='hook'&&a)shot=slotView(r,shot,selected)
   if(upperJoint&&w<=420&&h<200){
    shot.center[1]-=4
    shot.span+=16
   }
   if(r&&['indicator','reg'].includes(r.k)&&!a){
    const side=r.step.side
    const sh=r.shift(side)
    shot.center=[(r.k==='reg'?929:990)+sh.x/mm,(r.k==='reg'?359:334)-sh.y/mm,(side==='L'?-1:1)*(r.k==='reg'?73:109)+sh.z/mm]
    shot.span=r.k==='reg'?126:65
    if(r.k==='indicator'){
     shot.center=new T.Vector3(...shot.center).lerp(new T.Vector3(819,467,side==='L'?-286:286),detach).toArray()
     shot.dir=[-.72-.32*detach,.29+.18*detach,side==='L'?-1:1]
     shot.span=T.MathUtils.lerp(65,931,detach)
    }
   }
   if(r?.k==='rubber'&&r.on&&intro){
    const pad=1-ease(r.t,.128,.29)
    shot={center:new T.Vector3(...shot.center).lerp(new T.Vector3(1070,148,0),pad).toArray(),
     dir:vec(shot.dir).lerp(new T.Vector3(.37,1,.07).normalize(),pad).normalize().toArray(),
     span:T.MathUtils.lerp(shot.span,322,pad)}
   }
   if(locatorFocus&&r){
    const mid=1048+Math.min(27,105*r.amount('rubber'))
    shot={center:new T.Vector3(...shot.center).lerp(new T.Vector3(mid,224,0),locatorFocus).toArray(),
     dir:vec(shot.dir).lerp(new T.Vector3(-1,.39,.67).normalize(),locatorFocus).normalize().toArray(),
     span:T.MathUtils.lerp(shot.span,282,locatorFocus)}
   }
   if(r?.k==='sensor'&&intro&&!a){
    // Keep the paired sockets in view during the handoff between leads.
    const lamp=ease(r.t,.435,.54)
    const near=ease(r.t,.025,.125)*(1-ease(r.t,.835,.965))
    const close=near*(1-.85*Math.sin(lamp*Math.PI))
    shot={center:[1113+(-9+16*lamp)*close,233+(3-6*lamp)*close,31+(14-28*lamp)*close],
      dir:[.13,.68,1],span:139-56*close}
   }
   if(r?.k==='loomr'&&!a||r?.k==='looml'&&r.on&&!a){
    const t=r.t
    const right=r.on?ease(t,.225,.3)*(1-ease(t,.481,.555))+ease(t,.712,.777):ease(t,.30,.426)
    const spread=Math.sin(right*Math.PI)
    const zoom=intro?ease(t,.01,.089)*(1-ease(t,.927,1))*(1-spread):0
    shot={center:[1012-11*zoom,252+6*zoom,zoom*(right*2-1)*89],
     dir:[-.86,1,.22*(right*2-1)],span:286-211*zoom}
   }
   if(r?.k==='looml'&&!r.on&&!a){
    shot={center:[1016,250,-69],dir:[-.78,1,-.22],span:142}
   }
   if(r?.k==='seat'&&!a){
    // Show the gap above the subframe after withdrawal, keeping both
    // mounting points in view. Stay overhead during the screw close-ups.
    const exposed=r.on?1-ease(r.t,.12,.35):ease(r.t,.68,.96)
    shot.dir=vec(shot.dir).lerp(new T.Vector3(.19,.41,1).normalize(),exposed).toArray()
    shot.center=new T.Vector3(...shot.center).lerp(new T.Vector3(386,121,0),exposed).toArray()
    shot.span=T.MathUtils.lerp(shot.span,556,exposed)
   }
   if(r?.k==='stud'&&!a&&!handoff){
    const handoff=1-ease(r.t,.02,r.on?.39:.29)
    shot.span+=204*handoff
    shot.dir=vec(shot.dir).lerp(new T.Vector3(-.32,.22,r.step.side==='L'?-1:1).normalize(),handoff).toArray()
   }
   if(r?.k==='final'){
    const pull=ease(r.t,.72,1)
    shot={...shot,center:[1012,339+30*pull,0],span:T.MathUtils.lerp(shot.span,1030,pull)}
   }
   if(interactive&&r?.k==='tail-03'&&!a&&(w<=500||h<240)){
    shot={center:[258,174,0],dir:[0,1,.78],span:294}
   }
   if(r?.k==='tail-02'&&r.on)shot={center:[186,173,0],dir:[-1,.015,0],span:470}
   if(rearSocket&&rearFocus){
    const target=new T.Vector3(...rearSocket.position)
    target.y-=7
    const view=vec(shot.dir).normalize().lerp(new T.Vector3(-.66,.13,.74).normalize(),rearFocus)
    shot={center:new T.Vector3(...shot.center).lerp(target,rearFocus).toArray(),span:T.MathUtils.lerp(shot.span,82,rearFocus),dir:view.normalize().toArray()}
   }
   if(lockFocus||lampFocus){
    const point=model.pieces.find(o=>o.id===(lockFocus?'seatLockDetail':'tailLoomC'))!.mesh
    const subject=lockFocus?point:point.getObjectByName('tail-lamp-frame-side-half-estimate')!
    const p=subject.getWorldPosition(new T.Vector3())
    const zoom=lockFocus||lampFocus
    const dir=lockFocus?new T.Vector3(.08,.31,1):new T.Vector3(-.27,.17,1)
    const close=new T.Vector3(p.x/mm+260,533-(p.y+(lockFocus?11:5))/mm,p.z/mm)
    const view=vec(shot.dir).normalize().lerp(dir.normalize(),zoom)
    if(lockFocus)view.y+=Math.sin(Math.PI*zoom)*.66
    shot={center:new T.Vector3(...shot.center).lerp(close,zoom).toArray(),span:T.MathUtils.lerp(shot.span,lockFocus?78:98,zoom),dir:view.normalize().toArray()}
   }
   // The standalone film still introduces the whole bike.
   look(shot,!interactive&&intro&&r&&r.k==='seat'&&!r.on?ease(r.t,0,.135):1)
  }
  const loomWork=r&&['sensor','looml','loomr'].includes(r.k)
  const mirrorFocus=r?.k==='mirror'&&!fixed?(a?1:mirrorZoom(r)):0
  const electrical=r?.k==='indicator'||r?.k==='reg'
  const regIndex=r?.k!=='reg'?-1:selected>=0?selected:r.list.findIndex(item=>{
   const u=r.bolt(item).u
   return u>0&&u<1
  })
  const inside=!locator&&(!upperJoint||handoff&&r.t>.43)&&(electrical||r?.k==='stud')&&detach<1&&(!fixed||fixed.span<995)
  const reveal=handoff?1-ease(r.t,.43,.59):ease(detach,.04,.88)
  const steady=interactive&&r&&steadySteps.has(r.k)
  const chainWork=r?.k==='fend-chain'||r?.k==='chain-check'
  const chainDetail=r?.k==='fend-chain'
  const inboard=chainDetail?ease((cam.position.z-control.target.z)/4800,-.53,.05):0
  const rearWork=r?.k==='fend-rear'||r?.k==='fend-identify'&&r.moves.has('fend-rear')
  const nextStyle=steady?[r.step.id,r.step.side,selected,flip,ghost,cut].join('/'):''
  if(nextStyle!==styleKey){painted.clear();styleKey=nextStyle}
  clip.normal.z=r?.step.side==='L'?1:-1
  clip.constant=0
  for(const {id,mesh,group} of model.pieces){
   // A direct tap seeks to the start of insertion, before the nut ordinarily
   // enters the shot. Show that one loose nut at the marker, over its seat.
   if(a?.kind==='nut'&&id===a.key&&r?.on&&r.bolt(a).n===1)mesh.visible=true
   if(!mesh.visible)continue
   // Service fasteners in other panel layers have only approximate depth.
   // Keep the cutaway on the joint being worked on.
   if(r?.k.startsWith('tail-')&&/^ex-tail-/.test(id)&&
    (group==='fastener'||group==='connector')&&!active.has(id)){
    mesh.visible=false
    continue
   }
   const infill=r&&['low','high','rad'].includes(r.k)
   if(r?.k==='fend-hose'&&group!=='front'&&!['frontSuspension','frontWheel'].includes(mesh.userData.slot||id)&&group!=='fastener'){
    mesh.visible=false;continue
   }
   if(infill&&['frontWheel','frontSuspension','frontC','frontEarR','frontEarL','rearWheel','swingarm','drivetrain','rearSuspension','tailBody','frame','engine'].includes(mesh.userData.slot||id)){mesh.visible=false;continue}
   if(infill&&(group==='connector'||mesh.userData.slot==='exhaust'||/^(loom|harness|regL|regulatorBracketL|blinker|stud|receiver|guard|tail|seat|battery|exhaust|cockpit|passenger|subframe|chain|rearC)/.test(id))){mesh.visible=false;continue}
   // A plug on the far side must fade with its loom. Otherwise the cutaway
   // leaves a disconnected socket hovering at the edge of wide views.
   const localPlug=group==='connector'&&(!electrical||mesh.userData.side===r.step.side)
   const closeContext=inside&&!active.has(id)&&!localPlug&&group!=='hole'
   const sameSide=id.endsWith(r?.step.side||'')
   const nearby=group==='frame'&&['frame','engine','tank','frontMask','cockpit'].includes(id)
   const held=closeContext&&(nearby||sameSide&&(group==='side'||group==='indicator'||id.startsWith('receiver')||id.startsWith('loom')))
   if(closeContext&&!held&&reveal===0) {mesh.visible=false;continue}
   if(!r&&!inspection&&/^(hooks|tailTongue)/.test(id)&&mode!=='solo'&&mode!=='explode'){mesh.visible=false;continue}
   if(upperJoint&&id==='hooks'+r!.step.side)active.add(id)
   const focusPiece=a?id===a.key||a.kind==='point'&&active.has(id):active.has(id)
   const lamp=id===light
   const fixedSupport=id==='regL'||id==='regulatorBracketL'
   const showFins=r?.k==='reg'&&fixedSupport&&!flip&&!ghost
   const opaque=showFins||(upperJoint&&id==='slotBridge'+r!.step.side)||(electrical&&(id.startsWith('harness')||id.startsWith('loom')))||(infill&&group==='rad')||(r?.k==='stud'&&id==='receiver'+r.step.side)||focusPiece||group==='hole'||(r?.k==='battery'&&(id.startsWith('pad')||id.startsWith('battery')))
   if(loomWork&&!active.has(id)&&!['frontMask','frame','cockpit','noseWingR','noseWingL','archR','archL'].includes(id)){mesh.visible=false;continue}
   const nearMirror=a?.side??(r&&r.t<.5?'R':'L')
   const behindMirror=mirrorFocus>0&&id!=='mirror'+nearMirror&&!id.includes('ex-mirror-'+nearMirror+'-')
   if(behindMirror&&mirrorFocus>.98&&(group==='fastener'||group==='hole')){
    mesh.visible=false
    continue
   }
   // The heads live under the side covers. Keep their mounting plate opaque
   // in both the interactive view and the film, and expose the tool path.
   const stayCover=r?.k==='tail-03'&&(group==='tail'||id==='subframe'||id==='tailBody'||id==='seatLockDetail')

   const lugShade=lugSide&&id==='tail'+lugSide
   const setAside=r?.k==='tail-07'&&!r.on&&(id==='tailR'||id==='tailTongueR')?ease(r.t,.28,.4):0
   if(setAside===1){mesh.visible=false;continue}
   const trayView=(r?.k==='tail-09'||r?.k==='tail-05')&&id==='tailBody'
   const tailFade=trayView?.96:setAside?setAside:lugShade?.69*(1-lockFocus):stayCover?Math.max(.98,rearFocus):rearFocus&&id!==rearSocket?.key?rearFocus:lockFocus&&id!=='seatLockDetail'&&id!=='tailL'?lockFocus:lampFocus&&id!=='tailLoomC'?lampFocus:0
   if(tailFade>.94&&['hole','connector','fastener','tail-loom'].includes(group)){
    mesh.visible=false
    continue
   }
   const obstruction=!!inboard&&(mesh.userData.slot||id)==='rearWheel'||behindMirror||tailFade>0
    ||chainWork&&r?.k==='fend-chain'&&['seat','tail','rear','frame'].includes(group)&&!['swingarm','drivetrain','rearWheel'].includes(mesh.userData.slot||id)
    ||rearWork&&['seat','tail','frame'].includes(group)&&!['rearWheel','swingarm'].includes(mesh.userData.slot||id)
    ||r?.k==='fend-rear'&&group==='chain'
    ||loomWork&&!active.has(id)||(r?.k==='three'||r?.k==='trim'||r?.k==='lift'||upperJoint)&&['cockpit','frontSuspension'].includes(mesh.userData.slot||id)
    ||(r?.k==='three'||upperJoint||r?.k==='lift')&&(group==='nose'||id==='frontMask')
    ||(upperJoint||r?.k==='three'||r?.k==='lift')&&/^(upper|backing)/.test(id)
   const mirrorCheck=r?.k==='rubber'&&r.on&&intro&&!manual&&!fixed&&(group==='nose'||id==='frontMask')?1-ease(r.t,.124,.23):0
   const showJoint=locatorFocus>0&&!['lampPins','lampSeats','lampBack'].includes(id)
   const transparent=mirrorCheck>0||showJoint||tailFade>0||!opaque&&(obstruction||ghost||inside&&!localPlug||(flip&&!!r&&group==='frame')||r?.k==='battery'&&group==='tail'||(r&&['low','high','rad'].includes(r.k)&&group==='frame')||r?.k==='seat'&&id==='passenger')
   if(steady){
    if(painted.get(mesh)===focusPiece)continue
    painted.set(mesh,focusPiece)
   }
   mesh.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    if(o.name.startsWith('inner-harness-rib-')){o.visible=!electrical}
    const m=o.material as T.MeshStandardMaterial
    if(id.startsWith('upper')||id==='tank'){
     const texture=transparent?null:m.userData.map
     if(m.map!==texture){m.map=texture;m.needsUpdate=true}
    }
    const bodyAlpha=electrical?.024:.036
    const panelAlpha=electrical?(fixedSupport?.028:.093):.29
    const depthOpacity=held?(nearby?bodyAlpha:panelAlpha):0
    const contextFade=inside&&transparent&&!ghost&&!flip
    const faded=tailFade?T.MathUtils.lerp(m.userData.opacity,.028,tailFade):behindMirror?T.MathUtils.lerp(m.userData.opacity,group==='nose'||id==='screenC'?.055:.012,mirrorFocus):obstruction?(upperJoint&&group==='nose'?.15:.065):infill&&id==='radiator'?.32:.17
    m.opacity=contextFade?T.MathUtils.lerp(depthOpacity,handoff&&obstruction?faded:m.userData.opacity,reveal):transparent?faded:m.userData.opacity
    // The opaque shader forces fragment alpha to one. Re-select the
    // program at each transition, even if the mesh was off screen before.
    const archFade=chainWork&&o.name==='chain-arch'&&!manual
    const screwAlpha=(mesh.userData.chainVisibility??1)*(o.userData.tieVisibility??1)
    const alpha=!!transparent||m.userData.transparent||archFade||screwAlpha<1
    m.opacity*=screwAlpha
    if(chainDetail&&transparent&&obstruction&&!ghost){
     const wheel=(mesh.userData.slot||id)==='rearWheel'
     m.opacity=wheel?T.MathUtils.lerp(m.userData.opacity,.02,inboard):.016*ease((cam.right-cam.left)/cam.zoom/mm,182,474)
    }
    if(archFade)m.opacity=r?.k==='chain-check'?1-.92*ease(r.t,.52,.92):.068+.51*(r?.amount('fend-chain','L')??0)
    if(rearWork&&transparent&&obstruction&&!ghost){
     // Fade distant layers out of the seat close-up. Several overlaid
     // transparent surfaces otherwise look like a solid over the bores.
     const context=r?.k==='fend-rear'?ease((cam.right-cam.left)/cam.zoom/mm,285,540):1
     m.opacity=group==='chain'?.13:.018*context
    }
    if(mirrorCheck)m.opacity=T.MathUtils.lerp(m.opacity,.035,mirrorCheck)
    if(showJoint)m.opacity=T.MathUtils.lerp(m.opacity,id==='noseStay'?.31:.011,locatorFocus)
    if(m.transparent!==alpha){m.transparent=alpha;m.needsUpdate=true}
    m.depthWrite=transparent||archFade?false:m.userData.depthWrite
    m.clippingPlanes=cut?[clip]:null
    if(id==='mirrorPads'&&m.emissive){
     const mark=r?.k==='rubber'&&r.on?1-ease(r.t,.126,.23):0
     m.emissive.setRGB(.88*mark,.21*mark,.01*mark)
     return
    }
    if((id==='lampPins'||id==='lampSeats')&&m.emissive){
     const active=r?.k==='rubber'
     m.color.setHex(id==='lampPins'?active?0xff5334:0x33363b:active?0x14aac7:0x17181a)
     m.emissive.setHex(!active?0:id==='lampPins'?0xaa2208:0x00475e)
     return
    }
    if(lugSide&&id==='tailTongue'+lugSide&&m.emissive){
     m.emissive.setHex(o.name.includes('locating tongue')?0xc72906:0x441305)
     return
    }
    if(rearFocus&&id===rearSocket?.key&&m.emissive){
     m.emissive.setHex(o.name==='lock'?0xffad15:o.name==='plug-shell'?0x952915:o.name==='socket-shell'?0x15496a:0)
     return
    }
    if(lampFocus&&id==='tailLoomC'&&m.emissive){
     const mobile=o.parent?.name.includes('panel-side-half')
     const socket=o.parent?.name.includes('frame-side-half')
     m.emissive.setHex(mobile?0x962510:socket?0x174359:0)
     return
    }
    if(r?.k==='fend-hose'&&m.emissive&&(id==='frontBrakeLink'||o.name.startsWith('front-retainer'))){
     m.emissive.setHex(id==='frontBrakeLink'?0x235572:0xb21a0b)
     return
    }
    if(group==='front'&&m.emissive&&(r?.k==='fend-front'||r?.k==='fend-front-view'||r?.k==='fend-hose')){
     const raise=r.k==='fend-front-view'?1:ease(r.amount('fend-front'),0,.2)
     m.emissive.setRGB(.002+.27*raise,.002+.014*raise,.003+.006*raise)
     return
    }
    if(r?.k==='reg'&&m.emissive){
     // Contrast the active connector and its paired leads with the black
     // heat sink. These are guide colours, not wiring colour codes.
     const i=regIndex
     const target=r.list[i]
     if(target&&id===target.key&&o.name==='lock'){
      m.emissive.setRGB(.94,.29,.015)
      return
     }
     if(target&&(id===target.key&&o.name.endsWith('-shell')||
       o.name===(i===0?'main-910':'main-948')||o.name===(i===0?'regulator-harness-a-bundle':'regulator-harness-b-bundle'))){
      m.emissive.setHex(id===target.key?0xaa2615:0x81332c)
      return
     }
    }
    if(r?.k==='indicator'&&o.name==='lock'&&m.emissive){
     const pulse=Math.sin(Math.PI*r.t)
     m.emissive.setRGB(.84*pulse,.26*pulse,.014*pulse)
     return
    }
    // In the inspection shot the transparent lens is filled by reflected
    // amber light. Preserve the colour of the rubber stem and mounting foot.
    if(o.name==='indicator-lens'){
     m.color.setHex(lamp?0x401b00:0xf3f3ef)
     if(lamp&&!transparent)m.opacity=.72
    }
    if(r?.k==='indy'&&(group==='indicator'||fixedSupport)){
     // Keep the factory lens and radiator fins legible. Only the selected
     // fixing takes the accent colour on the detached panel.
     if(m.emissive)m.emissive.setHex(o.parent?.name==='indicator-fixing'?0x8a1808:0)
     return
    }
    if(r?.k==='tail-02'&&r.on&&m.emissive&&(id==='tailLens'||id==='rearSignalR'||id==='rearSignalL')){
     const light=rearCheck(r.t)
     if(id==='tailLens'&&o.name!=='tailLens')m.emissive.setHex(0)
     else if(id==='tailLens')m.emissive.setRGB(light.brake?.51:light.tail?.065:0,light.brake?.006:0,0)
     else if(id==='rearSignal'+light.side&&o.name==='indicator-amber')m.emissive.setRGB(5,1.9,.06)
     else if(id==='rearSignal'+light.side&&o.name==='indicator-reflector')m.emissive.setRGB(1.9,.32,.008)
     else if(id==='rearSignal'+light.side&&o.name==='indicator-lens'){
      m.color.setHex(0xff840d)
      m.opacity=.59
      m.emissive.setRGB(1.35,.21,.004)
     }
     else m.emissive.setHex(0)
     return
    }
    if(lamp&&['indicator-lens','indicator-amber','indicator-reflector'].includes(o.name)){
     if(o.name==='indicator-amber')m.emissive.setRGB(3.2,.98,.03)
     else m.emissive.setRGB(1,.27,0)
     return
    }
    if(r?.k==='cockpit-check'&&o.name.startsWith('headlight silvered reflector sector')&&m.emissive){
     // Inspection cue only. No beam pattern or left/right circuit assigned.
     const glow=1.34*ease(r.t,.05,.17)*(1-ease(r.t,.37,.47))
     m.emissive.setRGB(glow,glow*.81,glow*.55)
     return
    }
    if(loomWork&&active.has(id)){
     m.emissive?.setHex(o.name.startsWith('nose-loom-strap')?0xb23800:o.name==='horn-lead-schematic'?0xa66000:o.name==='nose-loom-saddle'?0x145963:0)
     return
    }
    if(r?.k==='chain-check'&&o.name.startsWith('rubbing-')&&m.emissive){
     m.emissive.setHex(0x049bc4)
     return
    }
    if(chainWork&&group==='chain'&&m.emissive){
     const lift=r?.k==='chain-check'?1:ease(r!.amount('fend-chain','L'),0,.18)
     m.emissive.setRGB(.025+.32*lift,.004+.014*lift,.004+.009*lift)
     return
    }
    if(rearWork&&group==='rear'&&m.emissive){
     const lift=r?.k==='fend-identify'?1:ease(r!.amount('fend-rear'),0,.18)
     m.emissive.setRGB(.002+(r?.k==='fend-identify'?.67:.32)*lift,.002+.018*lift,.003+.006*lift)
     return
    }
    if(m.emissive)m.emissive.setHex(r?.k==='both'&&id==='bellyR'?0x12645f:r?.k==='both'&&id==='bellyL'?0x191e30:upperJoint&&id==='slotBridge'+r!.step.side?0x00609e:infill&&group==='rad'?(id.startsWith('radUpper')?0x15344c:0x174546):focusPiece?(group==='fastener'?0x97250b:group==='connector'?0x2d0c01:id.startsWith('hooks')?0xc71305:0x3e0906):0)
    if(a&&m.emissive&&(focusPiece||infill&&group==='rad'))m.emissive.multiplyScalar(group==='rad'?.42:.73)
   })
  }
  present(r,labels,a)
 }
 // An orbit changes the camera, not the positions of the hundreds of parts,
 // material states or cable bends. Submit at most once per display refresh.
 function present(r:State|null,labels:boolean,a:ReturnType<typeof poseTarget>){
  ground.visible=!r&&!inspection&&mode!=='solo'&&mode!=='explode'&&!cut&&!ghost&&cam.position.y>0
  shadows(ground.visible)
  // Use a long lens on the assembled bike, preserving the orthographic
  // calibration for all annotations, work, comparison shots and inspection.
  displayCamera=cam
  if(!r&&!inspection&&!fixed){
   const distance=3690
   portrait.position.copy(cam.position).sub(control.target).setLength(distance).add(control.target)
   portrait.quaternion.copy(cam.quaternion)
   portrait.aspect=w/h
   // The long axis can rotate into the short screen dimension as the
   // observer moves overhead. Compensate for that projection while keeping
   // any deliberate pinch zoom and any pan relative to the user's target.
   const longitudinal=Math.abs(upInView.set(0,1,0).applyQuaternion(cam.quaternion).x)
   const fit=vehicle.wheelbase*(.88*longitudinal+.29*Math.sqrt(Math.max(0,1-longitudinal**2)))
   const halfHeight=interactive&&manual?Math.max(cam.top,fit):cam.top
   portrait.fov=T.MathUtils.radToDeg(2*Math.atan(halfHeight/(cam.zoom*distance)))
   portrait.updateProjectionMatrix()
   displayCamera=portrait
  }
  inspectionFill.visible=inspection?.mode==='solo'||!r&&part==='rear'&&(mode==='solo'||mode==='explode')
  if(inspectionFill.visible){
   inspectionFill.intensity=inspection?.picked.key==='rad'?4.6:1.15
   inspectionFill.position.set(-.69,.55,1).applyQuaternion(cam.quaternion)
  }
  const workTarget=a??(r?.k==='both'?r.list.find(row=>r.bolt(row).u>0&&r.bolt(row).u<1):undefined)
  // Switching the number of lights invalidates every lit material. Keep
  // the same program on both sides of each fastener's time window.
  workLight.visible=!!(r&&!fixed&&(workTarget||interactive&&r.k==='both'))
  workLight.intensity=0
  if(workTarget&&r&&workLight.visible){
   const p=marker(workTarget,r,model)
   const length=T.MathUtils.clamp((cam.top-cam.bottom)/cam.zoom,110,320)
   workLight.intensity=workTarget.kind==='coupler'?5.1:workTarget.kind==='rivet'?6:workTarget.kind==='point'?3.2:1.7
   if(!a){
    const u=r.bolt(workTarget).u
    workLight.intensity*=ease(u,0,.16)*(1-ease(u,.84,1))
   }
   workLight.target.position.copy(p)
   workLight.position.set(-.75,.54,1).applyQuaternion(cam.quaternion).multiplyScalar(length).add(p)
  }
  if(interactive)canvas.classList.toggle('free-look',!r&&manual)
  // A direct guide link can skip the assembled view entirely. Its cache
  // is valid only for work, never for the showroom's unguarded fast path.
  if(fromWork&&assembled()){
   overviewDraw?.dispose()
   overviewDraw=undefined
   fromWork=false
  }
  if(overviewDraw&&assembled()){
   overviewDraw(true)
   try{renderer.render(scene,displayCamera)}finally{overviewDraw(false)}
  }else if(r?.k==='hook'&&!manual&&!fixed&&!flip&&!ghost&&!cut&&
    (r.step.side==='R'||r.step.side==='L')){
   drawHook(r.step.side,()=>interactive?renderWork(renderer,undefined,!a):renderer.render(scene,cam))
  }else if(interactive&&r&&displayCamera===cam&&!ground.visible){
   // The lower seam starts wide. Use the checked batches on its paused
   // pose too, so their first upload doesn't interrupt the tool approach.
   const span=(cam.right-cam.left)/cam.zoom
   const wide=!flip&&!cut&&!ghost&&!a&&(
    r.k==='both'||r.k==='seat'&&playing&&span>650*mm)
   const faded=(r.k==='hook'||r.k==='reg'||r.k==='indicator')&&!ghost&&!cut&&!flip&&!a
   renderWork(renderer,wide?overviewDraw:undefined,faded)
  }
  else renderer.render(scene,displayCamera)
  // Queue the work-light shaders after the first usable frame. Activating
  // the lamp on a moving fastener would otherwise link them mid-animation.
  if(interactive&&r&&!playing&&!workLight.visible&&!lampQueued){
   lampQueued=true
   const prepareLamp=()=>{
    if(workLight.visible||ground.visible||inspectionFill.visible||playing){lampQueued=false;return}
    // Compile on independent materials so the idle pass can't overwrite
    // the live materials' current unlit-workshop program bindings.
    const warm=new T.Group()
    for(const sample of programs.children){
     if(sample instanceof T.Mesh)warm.add(new T.Mesh(sample.geometry,sample.material.clone()))
    }
    workLight.visible=true
    try{renderer.compile(warm,cam,scene)}finally{workLight.visible=false}
   }
   if('requestIdleCallback' in window)requestIdleCallback(prepareLamp)
   else setTimeout(prepareLamp,100)
  }
  if(!scheduled&&!overviewDraw&&(assembled()||pausedWideWork())){
   scheduled=true
   const prepare=()=>{
    scheduled=false
    if(!dragging&&(assembled()||pausedWideWork())){
     fromWork=!assembled()
     overviewDraw=overviewBatches(scene,seatFixings)
    }
   }
   if('requestIdleCallback' in window)requestIdleCallback(prepare)
   else setTimeout(prepare,90)
  }
  c.clearRect(0,0,w,h);hits.length=0
  if(r&&labels)annotate(r)
  // Project the component itself after separation, not its original mount.
  // Orbit-only frames skip draw(), but still come through present().
  if(inspection?.locate&&inspection.mode!=='solo'){
   const [x,y]=project(selectedCenter)
   if(x<0||x>w||y<0||y>h)return
   c.save()
   c.beginPath();c.arc(x,y,12,0,2*Math.PI)
   c.strokeStyle='white';c.lineWidth=6;c.stroke()
   c.strokeStyle='#cf1833';c.lineWidth=3;c.stroke()
   c.restore()
  }
 }
 function choose(index:number){
  // The player resolves the segment time and renders the selection once.
  selected=selected===index?-1:index;manual=false;fixed=null;change(selected)
 }
 // A loop can finish at its starting pixel. Keep the entire gesture out
 // of the expensive part picker once it becomes a drag or a pinch.
 let tap:PointerEvent|null=null
 canvas.addEventListener('pointerdown',e=>{
  tap=e.isPrimary&&e.button===0?e:null
 })
 function trackTap(e:PointerEvent){
  if(tap&&(e.pointerId!==tap.pointerId||Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)>5))tap=null
 }
 canvas.addEventListener('pointermove',trackTap)
 canvas.addEventListener('pointercancel',()=>{tap=null})
 canvas.addEventListener('pointerup',e=>{
  trackTap(e)
  if(!tap)return
  tap=null
  const b=canvas.getBoundingClientRect(),x=e.clientX-b.left,y=e.clientY-b.top
  if(inspection?.locate&&inspection.mode!=='solo'){
   const [u,v]=project(selectedCenter)
   if(u>=0&&u<=w&&v>=0&&v<=h&&Math.hypot(x-u,y-v)<22){inspection.locate();return}
  }
  const hit=hits.find(p=>Math.hypot(p.x-x,p.y-y)<22)
  if(hit){choose(hit.index);return}
  pointer.set(x/w*2-1,1-y/h*2)
  ray.setFromCamera(pointer,displayCamera)
  const match=ray.intersectObjects(model.pieces.filter(p=>p.mesh.visible).map(p=>p.mesh),true)[0]
  if(!match)return
  if(!frame)pick(match.object.userData.group,match.object.userData.pid)
  else{
   const j=frame.list.findIndex(a=>a.key===match.object.userData.pid)
   if(j>=0)choose(j)
   else {manual=true;control.target.copy(match.point);cam.zoom=Math.min(cam.zoom*1.65,7);cam.updateProjectionMatrix();control.update();draw()}
  }
 })
 function poseTarget(){return frame?.list[selected]}
 function orbit(){
  orbitFrame=0
  if(!manual)return
  if(!orbiting){orbiting=true;resize()}
  present(frame,true,poseTarget())
 }
 function endOrbit(){
  clearTimeout(settle)
  settle=window.setTimeout(()=>{
   if(!orbiting||dragging)return
   orbiting=false
   if(resize())present(frame,true,poseTarget())
  },180)
 }
 control.addEventListener('start',()=>{dragging=true;manual=true;fixed=null;change()})
 control.addEventListener('end',()=>{dragging=false;endOrbit()})
 control.addEventListener('change',()=>{
  if(!manual)return
  if(!orbitFrame)orbitFrame=requestAnimationFrame(orbit)
  if(!dragging)endOrbit()
 })
 function reset(){locator=false;cam.up.set(0,1,0);manual=false;selected=-1;flip=false;cut=false;ghost=false;mode='';part='';fixed=null}
 function clearSelection(){selected=-1;manual=false;fixed=null}
 function toggle(k:string){
  if(k==='map'){fixed=fixed===whole?null:whole;manual=false;flip=false;selected=-1}
  if(k==='flip'){flip=!flip;manual=false;fixed=null}
  if(k==='ghost')ghost=!ghost
  if(k==='cut')cut=!cut
  if(k==='reset')reset()
  // Preserve the paused guided camera and its labels when leaving an
  // inspection view, including the reduced-motion choice made by the UI.
  draw(frame,introShot)
 }
 function test(shot:Shot,style='',side='R'){reset();fixed=shot;mode=style;part=side;draw(null)}
 function lock(shot:Shot,area=false){fixed=shot;locator=area}
 function diagram(v:Diagram,recenter=false){if(recenter)reset();inspection=v;draw(null)}
 function highlight(g:string){part=g;mode='highlight';draw(null)}
 resize()
 // Link programs in parallel before their first use on a real frame.
 // No drawing-buffer readback or shadow render is needed for the inset.
 const programs=interactive?warmupMeshes(scene):scene
 const overview=!document.body.classList.contains('working')
 if(overview){
  // Link the unshadowed workshop variant together with the showroom.
  // Otherwise the very first tap on a procedure triggers a full shader build.
  shadows(false)
  renderer.compile(programs,cam,scene)
 }
 shadows(overview)
 // The lit view needs its own shadow variant, but identical screws and
 // washers still share that program. Exports retain the full scene pass.
 await renderer.compileAsync(programs,overview?portrait:cam,scene)
 return {draw,resize,reset,toggle,choose,ctx,test,highlight,lock,diagram,model,playback,clearSelection}
}

function warmupMeshes(scene:T.Scene){
 // Warm up representative materials without walking every bolt twice.
 // This group is only a compilation hint. Real frames always render the
 // original scene, including less common shader variants on first use.
 const variants=new T.Group(),warmed=new Set<string>()
 scene.traverse(o=>{
  if(!(o instanceof T.Mesh)||Array.isArray(o.material))return
  const m=o.material,g=o.geometry as T.BufferGeometry
  const key=[m.type,m.side,m.transparent,m.vertexColors,m.flatShading,m.alphaTest,
   !!m.map,!!m.envMap,!!m.normalMap,!!m.roughnessMap,!!m.metalnessMap,!!m.emissiveMap,
   !!m.alphaMap,!!m.aoMap,!!m.transmission,!!m.clearcoat,!!m.sheen,!!m.iridescence,
   m.toneMapped,m.dithering,m.depthWrite,Object.keys(g.attributes).join(','),
   Object.keys(g.morphAttributes).join(','),g.morphAttributes.position?.length].join('/')
  if(warmed.has(key))return
  warmed.add(key)
  variants.add(new T.Mesh(g,m))
 })
 return variants
}
