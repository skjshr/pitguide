import {duration,state,couplerMoving,whole,focus,ease,type Shot} from './motion'
import {guides,side,stepForSide} from './catalog/side'
import {vehicle,phaseText,sideText} from './catalog/vehicle'
import type {Phase,Point} from './types'
import {jointCue,slotView} from './joint-view'
import {studio} from './stage'

export function capture(stage:Awaited<ReturnType<typeof studio>>,gl:HTMLCanvasElement,ink:HTMLCanvasElement){
 const w=innerWidth,h=innerHeight, scale=w/1920
 const out=document.createElement('canvas');out.width=w;out.height=h
 const c=out.getContext('2d')!
 const introH=Math.round(h*.108),height=Math.round(h*.724)
 let overview=''
 const inset=document.createElement('canvas')
 inset.width=560;inset.height=288
 const ix=inset.getContext('2d')!
 // Accept only catalog keys. A typo must never label the side-fairing
 // procedure as a different repair.
 const params=new URLSearchParams(location.search)
 const key=params.get('guide')??side.key
 const match=guides.find(g=>g.key===key)
 if(!match)throw Error('Unknown capture guide: '+key)
 const selectable=[...match.off,...match.on].some(step=>step.selectSide)
 const workSide=params.get('side')
 if(workSide!==null&&(!selectable||workSide!=='R'&&workSide!=='L'))throw Error('Invalid capture side for '+key)
 const guide=workSide?{...match,
  off:match.off.map(s=>stepForSide(s,workSide)),
  on:match.on.map(s=>stepForSide(s,workSide)),
 }:match
 const chapters=Object.fromEntries((['off','on'] as const).map(p=>[p,guide[p].map(s=>({id:s.id,title:s.title,seconds:duration(s,p)}))]))
 function paper(){
  const g=c.createLinearGradient(0,0,0,h)
  g.addColorStop(0,'#d1d5d8');g.addColorStop(.6,'#f3f4f5');g.addColorStop(1,'#c1c6ca')
  c.fillStyle=g;c.fillRect(0,0,w,h)
 }
 function frame(phase:Phase,index:number,t:number,locked=false){
  if(gl.width!==w||gl.height!==height)stage.resize(w,height,1)
  const r=state(guide[phase],phase,index,t)
  stage.reset()
  // Keep the separated halves visible in the inset when the main camera
  // pulls back to show the panel leaving the machine.
  const separated=r.k==='indicator'&&!r.on&&t>.71
  const lugs=['tail-06','tail-07','tail-08'].includes(r.k)
  const workingSide=r.k==='tail-08'||r.k==='tail-07'&&!r.on&&t>=.35?'L':'R'
  const insetKey=phase+index+(separated?' separated':'')+(lugs?workingSide:'')
  if(overview!==insetKey){
   stage.resize(560,288,1)
   if(!separated&&['reg','indicator','stud','hook'].includes(r.k)){
    stage.lock({center:[838,434,r.step.side==='L'?-100:100],dir:[.14,.19,r.step.side==='L'?-1:1],span:1040},r.k==='indicator'||r.k==='reg')
   }
   if(lugs)stage.lock({center:[320,211,0],dir:[-.26,.37,workingSide==='L'?-1:1],span:665})
   if(r.k==='fend-rear')stage.lock(focus(r.step))
   if(r.k==='fend-chain')stage.lock({center:[350,439,-78],span:434,dir:[-.32,.35,-1]})
   if(r.k==='fend-front')stage.lock({center:[1100,430,0],dir:[1,.27,.22],span:362})
   stage.draw(state(guide[phase],phase,index,lugs&&workingSide==='L'&&r.k==='tail-07'?.44:separated?.655:r.k==='indicator'&&r.on?.215:(r.k==='fend-rear'||r.k==='fend-chain'||r.k==='fend-front')&&r.on?1:0))
   stage.reset()
   ix.fillStyle='#f4f6f8';ix.fillRect(0,0,560,288)
   ix.drawImage(gl,0,0);ix.drawImage(ink,0,0)
   stage.resize(w,height,1)
   overview=insetKey
  }
  if(locked){
   const shot=focus(r.step)
   if(r.k==='fend-chain'){shot.span=595;shot.center=[275,393,-88];shot.dir=[-.21,.36,-1]}
   if(r.k==='fend-rear')shot.span=520
   if(r.k==='fend-front'){shot.span=630;shot.center=[1183,452,0];shot.dir=[.54,.23,1]}
   if(r.k==='indicator'||r.k==='reg'){
    const sign=r.step.side==='L'?-1:1
    shot.center=r.k==='reg'?[889,355,126*sign]:[830,403,250*sign]
    shot.span=r.k==='reg'?150:996
   }
   stage.lock(shot)
  }
  stage.draw(r,!locked)
  paper()
  c.drawImage(gl,0,introH);c.drawImage(ink,0,introH)
  c.save();c.scale(scale,h/1080)
  c.fillStyle='#15181d';c.fillRect(0,0,1920,117);c.fillRect(0,898,1920,182)
  c.fillStyle='#ea1e37';c.fillRect(0,892,1920*t,6)
  const text=(str:string,x:number,y:number,size:number,max=1790,color='#fff')=>{
   c.font='bold '+size+'px "Yu Gothic UI",sans-serif';c.fillStyle=color;c.fillText(str,x,y,max)
  }
  // Both lugs belong to the same rigid shell. Sample another camera on
  // this exact frame rather than reusing the stationary location image.
  const rear=!locked&&r.k==='hook'?ease(t,.065,.16)*(r.on?1:1-ease(t,.575,.69)):
   !locked&&r.k==='stud'&&r.on?1-ease(t,.41,.49):0
  if(rear>0){
   stage.lock(slotView(r,focus(r.step),1))
   stage.draw(r,true,false)
   stage.reset()
   c.save()
   c.globalAlpha=rear
   // Keep the second view above the working joint. A side inset would
   // cover the left socket label as the cowl approaches the slot.
   c.translate(1469,-259)
   c.fillStyle='#24272b';c.fillRect(32,402,387,253)
   c.fillStyle='#edf0f2';c.fillRect(35,405,381,205)
   const sw=gl.height*381/205
   c.drawImage(gl,(gl.width-sw)/2,0,sw,gl.height,35,405,381,205)
   text('2　後ろもカウルと一緒に動く',48,642,26,355)
   c.restore()
  }
  if(!locked&&r.k==='indy'){
   // Show the wire and shared bracket from the inner face at the same
   // time as the outer fixing. This inset follows the same animated pose.
   const left=r.step.side==='L',sign=left?-1:1
   stage.lock({center:[left?965:1013,343,119*sign],dir:[.28,.24,-sign],span:left?306:206})
   stage.draw(r,false,false)
   stage.reset()
   const x=left?1390:30
   c.fillStyle='#20242a';c.fillRect(x,144,500,338)
   c.fillStyle='#e8ecee';c.fillRect(x+3,147,494,270)
   const sw=gl.height*494/270
   c.drawImage(gl,(gl.width-sw)/2,0,sw,gl.height,x+3,147,494,270)
   text(left?'左裏　共締め金具を支える':'右裏　配線を通す位置の例',x+19,461,28,464)
  }
  // Keep the three header columns disjoint even with fallback CJK fonts.
  text('PIT GUIDE  /  '+vehicle.name+'  /  '+(guide===side?'':guide.name+'  /  ')+phaseText[phase],54,76,37,638)
  text((guide.key==='rear'?'後輪上  ハガー':'乗車基準  '+(r.k==='loomr'||r.k==='looml'&&r.on||r.k==='nose'?'左右':sideText[lugs?workingSide:r.step.side]))+'      '+String(index+1).padStart(2,'0')+'  /  '+guide[phase].length,1470,76,36,400)
  const behind=['indicator','reg','stud','hook'].includes(r.k)
  if(behind||r.k==='two'||(r.on&&r.k==='three')){
   c.fillStyle='#ffbd83';c.fillRect(718,39,5,44)
   text('カウルを手で支える　／　配線を張らない',747,75,33,683,'#ffdbb8')
  }
  if(r.k==='indy'){
   text('カウル取り外し後　／　'+(r.step.side==='L'?'裏の金具も支える':'電線を引かない'),745,75,32,678,'#ffdbb8')
  }else if(guide!==side&&!behind&&r.k!=='two'&&!(r.on&&r.k==='three')){
   text('検証用　／　'+(r.step.alert||'現車で適合と作業位置を確認'),745,75,32,678,'#ffdbb8')
  }
  if(!locked&&(behind||(r.list.length>1&&t>.145&&t<.96))){
   c.fillStyle='#24272b';c.fillRect(32,143,387,241)
   c.drawImage(inset,35,146,381,196)
   const zone=r.k==='indicator'||r.k==='reg'
   const orientation=r.k==='reg'?'左カウルの裏を拡大':r.step.side==='L'?'前方 ←　左カウル裏':'右カウル裏　→ 前方'
   text(lugs?sideText[workingSide]+'パネル　'+(workingSide==='L'?'← 前方':'前方 →'):separated?'端子の分離を確認':zone?orientation:behind?sideText[r.step.side]+'カウル　'+(r.k==='hook'||rear?'上縁の前後2か所':'作業位置'):r.k==='lift'?'左右の位置　片側ずつ作業':(r.k==='rad'?'上側 4 ＋ 下側 4':'対象位置　全 '+r.list.length+' か所'),51,372,24,331)
  }
  text(r.step.title,55,976,46,1280)
  const tailWiring=r.k==='tail-09'&&(r.on?t<.27:t>.8)
  const turnPlug=r.k==='tail-02'&&!r.on||r.k==='tail-03'&&r.on&&t>=.71
  const lampCheck=r.k==='tail-02'&&r.on
  const tool=r.k==='sensor'?'本体を手で保持':r.k==='nose'?(r.on&&r.t>.5?r.step.torque||'指定値を確認':r.on?'手で仮掛け':'現物に合う工具'):r.k==='rubber'?'補助者・保護布':r.k==='loomr'||r.k==='looml'?(r.on?'経路記録・新品バンド':'撮影・結束位置の記録'):r.k==='fend-chain'&&r.on&&r.step.clip?.parked===undefined&&!r.step.torque?'手で2本を仮掛け':r.k==='fend-front'&&r.on&&r.step.clip?.parked===undefined&&!r.step.torque?'4本を手で仮掛け':turnPlug?'配線を引かない':lampCheck?'点灯を現車で確認':r.k==='tail-03'&&r.on?'固定ねじ4本　'+r.step.torque:tailWiring?'配線を挟まない':r.k==='fend-rear'&&r.step.clip?.parked===undefined&&!r.step.torque?(r.on?'手で掛ける':'適合工具・現物確認'):r.k==='tail-08'||r.k==='tail-10'?'手作業・現物確認':r.step.torque||r.step.tool
  text(tool,1395,975,36,470,'#ffccc1')
  const head=r.list.find(a=>r.bolt(a).u>0&&r.bolt(a).u<1)
  const live=head&&r.k!=='rad'&&head.kind!=='point'?'【'+(r.list.indexOf(head)+1)+'】 '+sideText[head.side]+' ／ '+head.label+'    '+(head.kind==='nut'?(r.bolt(head).hand?(r.on?'キャップを戻す':'キャップを外す'):r.on?(r.bolt(head).u<.45?'手で掛ける':'規定値で締める'):'ミラーを支えて外す'):r.on&&head.kind==='screw'?(r.bolt(head).u<.72?'手でねじを掛ける':'締め付けを確認'):''):null
  const warning:Record<string,string>={reg:'カウルを支え、配線経路を記録。電線を引かない',indicator:'ロックの向きは現物確認。両方の樹脂ボディを持つ',stud:'ゴム受けを確認。抵抗があれば止める',hook:'上下を一緒に支え、配線が張る前に止める',rad:'ねじ式リベット T3701170 の現物確認。異なる場合は中止',low:'ねじ式のみ。フィンやリベットをこじらない',high:'片側2個ずつ。内板を手で支える',guard:'純正品装着時のみ。エンジンマウントは緩めない',both:'横から底面を確認。車体の下に入らない',two:'フレームねじは上下各1本。パネルを支え続ける'}
  const hint=live&&head?.kind==='rivet'?live+'　／　'+(warning[r.k]||r.step.alert||r.step.loc):r.k==='final'?(t<.5?'右ウインカーの点灯と取り付けを確認':'左ウインカーを確認。ハンドルを切って配線の張りも点検'):r.on?live||r.step.loc:warning[r.k]||live||r.step.loc
  const cue=r.k==='cockpit-check'?jointCue(r)+'　／　光は目印。実際の作動は現車で確認'
   :r.k==='sensor'?jointCue(r)+'　／　ロックの形は一例。電線を引かない'
   :r.k==='looml'||r.k==='loomr'?jointCue(r)+'　／　'+(r.k==='loomr'&&r.t<.7?'橙は結束バンドの例。配線を傷つけない':r.k==='looml'&&r.on&&r.t>.51?'元の経路で左右に各1本。締め過ぎない':'接続と保持の区別がつかなければ中止')
   :r.k==='rubber'?jointCue(r)+'　／　'+(r.on&&r.t<.205?'左右のミラー用ゴムの位置を現車で確認':(r.on?r.t>.32&&r.t<.91:r.t>.1&&r.t<.61)?'赤はライトの突起・青は車体側の受け（位置推定）':'ライトを付けたまま。配線が張る前に止める')
   :r.k==='nose'?jointCue(r)+'　／　'+(r.on&&r.t<.5?'両側のねじを先に手で掛ける。無理に引き寄せない':'2人でカウルとライトを支える。軸と位置は推定')
   :turnPlug?jointCue(r)+'　／　ロックの位置と向きは現物で確認。樹脂の本体を持つ'
   :lampCheck?jointCue(r)
   :r.k==='tail-06'||r.k==='tail-07'?jointCue(r)+'　　ツメの形と移動量は模式'
   :r.k==='tail-08'?'左パネル裏　／　'+jointCue(r)+'　　形と角度は模式'
   :r.k==='fend-identify'&&guide.key==='rear'?'キーを抜き車体を安定させ、排気系が冷えるまで待つ。赤い幅広のカバーを確認'
   :r.k==='fend-chain'&&r.step.clip?.parked===false?'停止した状態で緩みと接触を点検。不明点があれば走行しない'
   :r.k==='fend-chain'&&r.step.clip?.parked?jointCue(r)+'　／　'+(r.on?'ねじで引き寄せない':'経路は一例。引っ掛かれば中止')
   :r.k==='fend-front'&&r.step.clip?.parked?jointCue(r)+'　／　'+(r.on?'左右4穴を合わせる。ねじで引き寄せない':'軌跡は一例。抵抗があれば止める')
   :r.step.clip?.parked===false?'ひび・ガタ・タイヤ接触を点検。異常や不明点が残る場合は走行しない'
   :r.step.clip?.parked?jointCue(r)+'　／　'+(r.on?'3か所を合わせる。ねじで引き寄せない':'取り出す方向は一例。干渉したら中止')
   :r.k==='fend-rear'?jointCue(r)+'　／　'+(head?head.label+(r.on&&!r.step.torque?'・抵抗があれば中止':'・工具の向きは現物で確認'):'固定位置・動かす方向は現物で確認')
   :r.k==='chain-check'?'キーを抜き車体を安定して支持。後輪を回さず、青い擦れ止めは残す'
   :r.k==='fend-chain'?jointCue(r)+'　／　'+(head?(head===r.list[0]?'後輪を透過。ねじ頭の側は推定':'位置・向きは現物確認'):'ガードを支える。抵抗があれば中止')
   :r.k==='tail-10'?'下側パネルを支えたまま、ロックを現物で確認。配線を引かない'
   :r.k==='tail-09'&&r.on&&t<.16?'尾灯のコネクターを先に接続。向きは現物確認'
   :r.k==='indicator'&&(r.on?t<.16:t>.71)?(r.on?'下から支えて車体へ寄せる。配線を引っ張らない':'下から支えて車体から離す。配線を引っ掛けない')
   :r.k==='indicator'&&!r.on?'ロックを現物で確認。解除後、樹脂の外殻を離す'
   :r.k==='reg'&&!head?(r.on?'金具と本体を支えたまま、記録した配線経路を確認':'本体と取付金具は外さない。配線経路を記録する')
   :r.k==='reg'&&head?'【'+(r.list.indexOf(head)+1)+'】 '+(r.on?'相手の形を確認。合わなければ押し込まず中止':'ロックを現物で確認。電線を引かず、樹脂の外殻を持つ')
   :r.k==='fend-front-view'?'前部を支持し、前輪を外した状態。キャリパーをホースで吊らない'
   :r.k==='fend-hose'?jointCue(r)+'　／　青はブレーキホース。保持位置は推定。ABS線は省略'
   :r.k==='fend-front'?jointCue(r)+'　／　'+(head?head.label+'。工具は現品と照合':r.on?'4本を掛けてから本締め。ねじで引き寄せない':'他の固定や引っ掛かりがあれば中止')
   :r.k==='both'?(r.on?(t<.5?'左右の穴を合わせ、2本とも手で掛ける。ねじで引き寄せない':'2本が掛かったことを確認して、1本ずつ規定値で締める'):'車体の横から下端を支える。色分けした左右の境目に2本。車体の下に入らない')
   :r.k==='stud'?(r.on?(t<.5?'赤いフックを前へ送り、青い受けに掛ける。配線を挟まない':'下側の突起をゴム受けに合わせる。無理に押さない'):'突起はカウル側、ゴム受けは車体側。抜く向きは現物で確認')
   :r.k==='lift'?(!head?'左右は片側ずつ。前端の受け位置を現物で確認':sideText[head.side]+'側　'+(r.on?(r.amount('lift',head.side)>.45?'ツメを受けに合わせる。抵抗があれば中止':'前端のはまりを確認して後端を下ろす'):(r.amount('lift',head.side)<.36?'後端だけを持ち上げる。前端はこじらない':'後方へ引き、前端のツメをゴム受けから外す')))
   :r.k==='hook'?(r.on?'前後のフック（図の赤）を受け（図の青）の入口に合わせる':'前後のフック（図の赤）を受け（図の青）から車体後方へ抜く')
   :r.step.alert&&hint===r.step.loc?hint+'　／　'+r.step.alert:hint
  const prompt=r.k==='indy'?jointCue(r)+'　／　'+(r.step.side==='L'?'金具と灯体は共締め。レギュレーター本体のねじには触れない':'通し方が不明な場合や抵抗があれば止める'):r.k==='both'&&head?jointCue(r)+'　／　'+cue:cue
  const checkAt=r.k==='nose'?.96:r.k==='sensor'||r.k==='looml'||r.k==='rubber'?.947:r.k==='fend-chain'?.957:turnPlug||lampCheck?.98:r.k==='fend-rear'?.94:r.k==='fend-front'?.962:r.k==='both'?.94:.86
  text(t>checkAt?r.step.check:prompt,55,1042,32,1290,'#dfe2e7')
  const caption=r.k==='sensor'?'色・順・向きは例示':r.k==='loomr'||r.k==='looml'?'位置は推定・配線の先は省略':r.k==='rubber'?'支持の印・手の位置は未指定':guide.key==='chain'?'位置・向き・経路は推定':guide.key==='rear'?'位置・方向・形状は推定':r.k==='fend-hose'?'継手は接続中・両端は表示省略':turnPlug?'色・ロック・動きは模式':lampCheck?'点灯は例・番号灯は現車確認':r.k==='tail-03'?'外装透過・取付板と位置は推定':r.k==='indy'?'形状は推定・配線端子は省略':r.k==='reg'||r.k==='indicator'
   ? !r.on&&head&&couplerMoving(r,head)?'矢印は外殻の動きの例':r.k==='reg'?'金具・配線・ロック形状は推定':'配線経路・ロック形状は推定'
   : '形状・工具・動作量は推定'
  text(caption,1460,1041,29,398,'#bec4cb')
  c.restore()
  return out.toDataURL('image/jpeg',.95)
 }
 function view(dir:Point,mode='',part='R',camera?:Pick<Shot,'center'|'span'>){
  if(gl.width!==w||gl.height!==h)stage.resize(w,h,1)
  const shot:Shot=camera?{...camera,dir}:part==='front'?{center:[1084,413,0],dir,span:365}:mode==='solo'?{center:[810,430,part==='L'?-105:105],dir,span:830}:{...whole,dir,span:mode==='explode'?1790:1480}
  stage.test(shot,mode,part);paper();c.drawImage(gl,0,0)
  return out.toDataURL('image/jpeg',.97)
 }
 return {frame,view,chapters,guideKey:guide.key,selectable,workSide}
}
