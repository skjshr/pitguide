import {nosePairStroke} from './nose-loom'
import {rearCheck} from './rear-check'
import * as T from 'three'
import {anchors,sideText} from './catalog/vehicle'
import {pos,vec} from './model'
import {ease,couplerMoving,type State,type Shot} from './motion'
import type {Point} from './types'
import cockpit from '../vehicles/daytona-675r-2014/cockpit.json'
import tray from '../vehicles/daytona-675r-2014/undertray.json'

// Use one view of the same body-side bridge on both sides of the chapter
// boundary. The work camera moves down only while the supported panel stops.
const lugs=anchors.filter(a=>a.motion==='hook')
export function slotView(r:State,lower:Shot,detail?:number,interactive=false):Shot{
 const a=lugs.filter(p=>p.side===r.step.side)[detail??0]
 const s=a.side==='L'?-1:1
 const [x,h,z]=a.position
 const at=new T.Vector3(x+9,h-7,z)
 const dir=new T.Vector3(-.12,.19,s)
 if(r.k==='hook'||detail!==undefined){
  // The paused view already shows both lugs. Move on the first play tick,
  // then settle before the shell moves. Film and refit timing stay fixed.
  const approach=interactive&&!r.on?1-(1-ease(r.t,0,.112))**2:ease(r.t,.025,r.on?.21:.112)
  const amount=detail!==undefined?1:approach*(r.on?1:1-ease(r.t,.59,.89))
  const centre=new T.Vector3(...lower.center)
  // Include both sides of the slot and a strip of its parent flange.
  const {rotation,offset}=r.panelPose(a.side)
  const p=pos(x,h,z),delta=p.clone().applyQuaternion(rotation).add(offset).sub(p)
  const projectedUnit=pos(x+1,h,z).distanceTo(p)
  at.x+=.46*delta.x/projectedUnit
  at.z+=.46*delta.z/projectedUnit
  dir.y+=.38*ease(Math.abs(delta.z)/projectedUnit,3,31)
  // When the panel is still well behind its seat, leave space outside
  // both ends for their labels even after the lateral gap has closed.
  const spread=interactive&&r.on?ease(Math.abs(delta.x)/projectedUnit,10,40)*36:0
  const extra=Math.max(spread,ease(Math.abs(delta.z)/projectedUnit,3,31)*55)
  return {center:centre.lerp(at,amount).toArray(),dir:vec(lower.dir).lerp(dir.normalize(),amount).toArray(),
   span:T.MathUtils.lerp(lower.span,76+extra,amount)}
 }
 const travel=ease(r.t,.43,.65)
 return {center:at.lerp(new T.Vector3(...lower.center),travel).toArray(),
  dir:dir.normalize().lerp(vec(lower.dir),travel).toArray(),
  span:T.MathUtils.lerp(76,lower.span,travel)+Math.sin(Math.PI*travel)*222}
}

// The neighbouring channel and tongue share one registered profile with
// the mesh generator. Crossing this line only describes the projected motion.
const tip=Math.max(...cockpit.tongueProfile.map(p=>p[0]))
const lip=Math.min(...cockpit.socketProfile.map(p=>p[0]))
function overlap(r:State){
 const [x,h,z]=lugs.find(a=>a.side===r.step.side)!.position
 const {rotation,offset}=r.panelPose(r.step.side)
 return pos(x+tip,h-9,z).applyQuaternion(rotation).add(offset).x-pos(x+lip,h-5,z).x
}
export function hookGuide(c:CanvasRenderingContext2D,project:(p:T.Vector3)=>number[],r:State,w:number,h:number,index=0,names=false){
 const [x,y,z]=lugs.filter(a=>a.side===r.step.side)[index].position
 const {rotation,offset}=r.panelPose(r.step.side)
 const front=pos(x+tip,y-9,z).applyQuaternion(rotation).add(offset)
 const [u,v]=project(front)
 const [a,b]=project(pos(x+lip,y-5.6,z))
 const [f,g]=project(pos(x+lip+10,y-5.6,z))
 const unit=Math.hypot(f-a,g-b)/10
 if(unit<Math.max(w/375,1.24)||u<0||u>w||b<0||b>h)return false
 const sign=(f>a?1:-1)*(r.on?1:-1)
 const d=Math.max(1,Math.min(3,w/665))
 const rail=Math.max(20*d,Math.min(v,b)-unit*9)
 const end=u+sign*Math.min(unit*11,52*d)
 c.save()
 c.lineCap='round'
 c.lineJoin='round'
 // Two opposed ticks project the fixed lip without painting over the gap.
 c.beginPath()
 c.moveTo(a,b+unit*4.8);c.lineTo(a,b+unit*7.4)
 c.moveTo(a,rail-7*d);c.lineTo(a,rail-14*d)
 c.lineWidth=d*4;c.strokeStyle='white';c.stroke()
 c.lineWidth=d*2.25;c.strokeStyle='#005581';c.stroke()
 c.beginPath()
 c.moveTo(u,v-unit*2.8);c.lineTo(u,rail);c.lineTo(end,rail)
 c.moveTo(end-sign*6*d,rail-4*d);c.lineTo(end,rail);c.lineTo(end-sign*6*d,rail+4*d)
 c.lineWidth=d*4.5;c.strokeStyle='white';c.stroke()
 c.lineWidth=d*2.1;c.strokeStyle='#c61428';c.stroke()
 // Put a short leader on each solid outside edge, leaving the slot,
 // tracking marks and the travel arrow clear in the centre.
 if(names){
  const size=T.MathUtils.clamp(w*.027,11,20)
  const facing=f>a?1:-1
  const alpha=ease(unit*360/w,1.45,2.25)
  const name=(p:T.Vector3,sign:number,label:string,color:string)=>{
   const [x,y]=project(p)
   const gap=size*1.24,width=size*(label.length+1),height=size*1.72
   const outer=sign===1?w-x:x
   const opacity=alpha*ease(outer-width-gap,3,14)
   if(opacity<=0||y<height/2+54||y>h-height/2-56)return
   const start=x+sign*gap,centre=start+sign*width/2
   c.globalAlpha=opacity
   c.beginPath();c.moveTo(x,y);c.lineTo(start,y)
   c.lineWidth=4;c.strokeStyle='white';c.stroke()
   c.lineWidth=2;c.strokeStyle=color;c.stroke()
   c.beginPath();c.roundRect(centre-width/2,y-height/2,width,height,4)
   c.fillStyle=color;c.fill()
   c.lineWidth=1.5;c.strokeStyle='white';c.stroke()
   c.font='bold '+size+'px "Yu Gothic UI",sans-serif'
   c.textAlign='center';c.textBaseline='middle';c.fillStyle='#fff'
   c.fillText(label,centre,y)
  }
  name(pos(x-2,y-8.2,z).applyQuaternion(rotation).add(offset),-facing,'フック','#a31525')
  name(pos(x+30,y-7.5,z),facing,'受け','#095583')
 }
 c.restore()
 return true
}

// In the undertray view use the same horizontal reference line for both
// fasteners. Looking straight up at this joint would collapse the screw axes.
export const underAngle:Point=[0,-1,.45]
export function jointCue(r:State){
 if(r.k==='cockpit-check')return r.t<.48?'ライトの作動を確認':r.t<.84?'ホーンの応答を確認':'異常時は走行しない'
 if(r.k==='sensor'){
  if(r.t>.93)return r.on?'両方のロックを確認':'2対の分離を確認'
  const index=r.t<.495?0:1
  const {u}=nosePairStroke(r.on,r.t,index)
  const action=r.on?u<.12?'向きを合わせる':u<.8?'差し込む':'ロック確認'
   :u<.26?'ロック確認':u<.84?'本体を抜く':'分離を確認'
  return (index?'黄・ライト':'青・気圧')+'　'+action
 }
 if(r.k==='loomr')return r.t<.31?'左の結束を外す':r.t<.7?'右の結束を外す':'右・構造不明なら中止'
 if(r.k==='looml')return r.on?r.t<.26?'左・経路を戻す':r.t<.51?'右・経路を戻す':r.t<.739?'左・新品のバンド':'右・新品のバンド':'左・ホーン線も確認'
 if(r.k==='rubber')return r.on?
  (r.t<.14?'左右のゴムを確認':r.t<.55?'2人で支えて合わせる':r.t<.9?'4か所を穴に合わせる':'ねじ固定まで支える'):
  (r.t<.39?'2人で支えて前方へ':r.t<.55?'4か所と配線を確認':'2人で支持を続ける')
 if(r.k==='nose'){
  const i=r.list.findIndex(a=>r.bolt(a).u>0&&r.bolt(a).u<1)
  if(i<0)return r.t>.94?(r.on?'両側の締結を確認':'2人で保持を続ける'):'2人で支える'
  return (i===0?'① 右':'② 左')+(r.on?(r.t<.5?' 手で仮掛け':' 規定値で締結'):' ねじを外す')
 }
 if(r.k==='chain-check')return '赤が対象・青は残す'
 if(r.k==='fend-chain'){
  const i=r.list.findIndex(a=>{const u=r.bolt(a).u;return u>0&&u<1})
  if(i>=0)return (i+1)+' / 2　'+(i?'前':'後ろ')+'・'+(!r.on?'外す':r.bolt(r.list[i]).hand?'仮掛け':'本締め')
  if(r.step.clip?.parked===false)return '接触・ガタを確認'
  if(r.on)return r.step.clip?.parked?'両脚を合わせる':r.step.torque?'2本を本締め':'手で2本掛ける'
  return r.step.clip?.parked?'支えて取り出す':'ガードを支える'
 }
 if(r.k==='fend-hose'){
  if(r.on)return r.t<.18?'記録した経路と照合':r.t<.78?'保持部に戻す':'復旧・点検まで走行不可'
  return r.t<.27?'取り回しを撮影':r.t<.8?'保持部だけを外す':'引っ掛かりを確認'
 }
 if(r.k==='fend-front'){
  const i=r.list.findIndex(a=>{const u=r.bolt(a).u;return u>0&&u<1})
  if(i>=0)return (i+1)+' / 4　'+(r.list[i].side==='L'?'左':'右')+'・'+(!r.on?'外す':r.bolt(r.list[i]).hand?'仮掛け':'本締め')
  if(r.on)return r.step.clip?.parked?'穴と受けを合わせる':!r.step.torque?'4本とも手で掛ける':r.t<.964?'本締め':'次はホースを復旧'
  return r.t<.68?'本体を支える':r.t<.95?'支えて取り出す':'本体の離脱を確認'
 }
 if(r.k==='indy'){
  const left=r.step.side==='L'
  if(r.on)return r.t<.3?'配線を元の経路へ':r.t<.7?(left?'金具を受け突起へ':'挟み込みを確認'):r.t<.96?'根元の1本を締める':'固定を確認'
  return r.t<.09?(left?'裏の金具も支える':'配線経路を記録'):r.t<.33?'根元の1本を外す':r.t<.88?'電線を引かない':'灯体を保護する'
 }
 if(r.k==='tail-06')return r.on?(r.t<.52?'① 右中央を下側パネルの上へ':'② 前へ滑らせ、後ろをランプへ'):(r.t<.52?'① 後ろへずらしてランプから抜く':'② 後端を上げて中央を外す')
 if(r.k==='tail-07'){
  if(r.on)return '① 右前のツメを溝に合わせる'
  return r.t<.29?'① 右を外へ開いて前を抜く':r.t<.43?'左側へ・ワイヤーに注意':r.t<.6?'② 左を後ろへずらす':r.t<.76?'③ 後端を上げて中央を外す':r.t<.94?'④ 左を外へ開いて前を抜く':'左は支えたまま'
 }
 if(r.k==='fend-rear'){
  const i=r.list.findIndex(a=>r.bolt(a).u>0&&r.bolt(a).u<1)
  if(i>=0)return (i+1)+' ／ 3　'+(!r.on?'支えて外す':r.bolt(r.list[i]).hand?'手で掛ける':'本締め')
  if(r.step.clip?.parked===false)return '接触がないか確認'
  if(r.on)return r.step.clip?.parked?'3つの穴を合わせる':r.step.torque?'3本を本締め':'3本とも手で掛ける'
  return !r.step.clip?.parked?'本体を支える':r.t<.92?'支えて取り出す':'本体の離脱を確認'
 }
 if(r.k==='tail-08'){
  if(r.on)return r.t<.17?'① 前のツメを溝へ':r.t<.295?'② 中央を下側パネルの上へ':r.t<.43?'③ 前へ滑らせ、後ろをランプへ':r.t<.54?'左のロックワイヤーへ':r.t<.66?'④ インナー先端をレバーへ':r.t<.745?'④ 溝に通して向きを戻す':r.t<.91?'⑤ 外筒を受けに戻す':'キーで動きと戻りを確認'
  return r.t<.35?'① 外筒を受けから外す':r.t<.56?'溝にワイヤーを合わせる':r.t<.78?'② インナー先端を外す':'パネルを支える'
 }
 if(r.k==='tail-02')return r.on?rearCheck(r.t).label:r.t<.16?'経路と向きを記録':r.t<.36?'ロックは現物確認':'配線を引かない'
 if(r.k==='tail-03')return r.on?(r.t<.36?'配線の挟み込み注意':r.t<.71?'ステーを支えて締結':'ウインカーを接続'):'ステーを下から支える'
 if(r.k==='tail-10')return '配線を引かない'
 if(r.k==='mirror'){
  const side=r.t<.5?'右':'左'
  const i=r.list.findIndex(a=>r.bolt(a).u>0&&r.bolt(a).u<1)
  if(i<0)return side+'ミラーを支える'
  const action=r.bolt(r.list[i]).hand?(r.on?'キャップを戻す':'キャップを外す'):(r.on?'ナットを締める':'ナットを外す')
  return side+' '+(i+1)+' '+action
 }
 if(r.k==='reg'||r.k==='indicator'){
  if(r.k==='indicator'&&(r.on?r.t<.2:r.t>.71))return 'カウルを下から支える'
  if(r.on)return r.k==='reg'?'合わなければ中止':'形を合わせて接続'
  const moving=r.list.some(a=>couplerMoving(r,a))
  if(moving)return 'プラグを抜く例'
  return r.k==='reg'?'解除不明なら中止':'解除方向は現物確認'
 }
 if(r.k==='hook')return r.on?(r.t<.7?'入口に合わせる':'前後の入口を確認'):overlap(r)>0?'後方へスライド':'前後の抜けを確認'
 if(r.k==='stud'&&!r.on)return r.step.alert||'グロメットを確認'
 if(r.k==='stud'&&r.on)return r.t<.53?'フックを前へ':'突起を受けへ'
 if(r.k!=='both')return ''
 // A tap seeks to the exact first instant of a screw's interval (u=0).
 // Keep that screw's action visible even before the first rendered advance.
 const i=r.list.findIndex((_,index)=>{
  const window=r.segment(index)
  return window&&r.t>=window.from&&r.t<window.to
 })
 const action=!r.on?'緩める':r.t<.5?'手で掛ける':'本締め'
 if(i>=0)return (i+1)+' '+r.list[i].label.replace('底面・','')+'　'+action
 return !r.on?'下端を支える':r.t<=.08?'左右の穴を合わせる':r.t<.55?'2本の掛かりを確認':'締め忘れを確認'
}
export function jointTags(c:CanvasRenderingContext2D,project:(p:T.Vector3)=>number[],r:State,w:number,h:number){
 const size=Math.max(11,Math.min(28,w*.018))
 const caption=(at:number[],label:string,fill:string)=>{
  const [x,y]=at,width=label.length*size+size*1.4,height=size*1.78
  if(x<width*.6||x>w-width*.6||y<height||y>h-height)return
  if(w<960&&((y<65&&(x-width*.5<124||x+width*.5>w-(w<=420?106:170)))||(y>h-59&&(x<125||x>w-85))))return
  c.save();c.beginPath();c.roundRect(x-width/2,y-height/2,width,height,4)
  c.fillStyle=fill;c.fill();c.strokeStyle='rgba(255,255,255,.86)';c.lineWidth=1;c.stroke()
  c.fillStyle='white';c.font='bold '+size+'px "Yu Gothic UI",sans-serif'
  c.textAlign='center';c.textBaseline='middle';c.fillText(label,x,y)
  c.restore()
 }
 const [fore,aft]=r.list
 if(!fore||!aft)return
 // Highlight only the exposed common edge. A straight line between screw
 // centres would run across the heads and conceal the offset of both tabs.
 const edge=tray.innerEdge.slice(2,-1)
 const [cx,cy]=project(pos((fore.position[0]+aft.position[0])/2,fore.position[1],0))
 const scale=Math.max(1,Math.min(2.5,w/700))
 c.save()
 c.lineJoin='round';c.lineCap='round'
 c.beginPath()
 for(const [x,z] of edge){
  const [px,py]=project(pos(x,fore.position[1],z))
  c.lineTo(px,py)
 }
 c.strokeStyle='rgba(9,19,33,.68)';c.lineWidth=scale*3.2;c.stroke()
 c.strokeStyle='rgba(239,252,255,.94)';c.lineWidth=scale*1.25;c.stroke()
 c.restore()
 const x=T.MathUtils.clamp(cx,w*.35,w*.65)
 const screws=r.list.map(anchor=>project(pos(...anchor.position))[0])
 for(const side of ['L','R'] as const){
  const s=side==='L'?-1:1
  const py=cy-s*Math.min(h*.235,Math.abs(project(pos(fore.position[0],626,82))[1]-cy))
  const y=T.MathUtils.clamp(py,Math.max(h*.126,size*2),h-size*2)
  const small=w<=420
  const targetX=small?T.MathUtils.clamp(x,153,w-128):w<610?T.MathUtils.clamp(x,185,w-207):x
  const safeX=small?[targetX,w/2+49,w/2-49,w/2+32,w/2-32,w/2+75,w/2-75].find(px=>{
   if(y<65&&(px<153||px>w-128))return false
   if(y>h-59&&(px<119||px>w-104))return false
   return screws.every(u=>Math.abs(px-u)>(s>0?31:46))
  }):targetX
  if(safeX!==undefined)caption([safeX,y],sideText[side]+(small?'側':'カウル'),s<0?'#222c47':'#00615d')
 }
}
