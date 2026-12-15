import {focus} from './shots'
import {loadCad} from './load-cad'
import {lookup} from './oem'
import {parts} from './catalog/parts'
import {progress} from './progress'
import {trayContent,traySummary,recall} from './tray'
import {filmPreparation,preparation} from './preparation'
import {vehicle,catalog,targets,sideText,phaseText,filmFocus,filmSeries,savedStepId,stepForSide} from './catalog/vehicle'
import {icon,button as btn} from './icons'
import type {Phase, Step} from './types'

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const gl=$<HTMLCanvasElement>('gl'),ink=$<HTMLCanvasElement>('overlay')
const detail=$('detail'),player=$('player'),modal=$<HTMLDialogElement>('sheet')
const guides=catalog(),memory=progress(vehicle.id,savedStepId),pad=(n:number)=>String(n).padStart(2,'0')
type MovieIndex={fps:number,previews?:{file:string,tiles:number[]}[],phases:Record<Phase,{chapters:{id:string,startFrame:number}[]}>}
const media=window as Window&{pitMovies?:MovieIndex,pitGuideFilms?:Record<string,MovieIndex>,pitCollection?:Record<string,MovieIndex>}
const preview=!!media.pitCollection
const params=new URL(location.href).searchParams
const captureMode=['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&params.has('capture')
const requestedGuide=guides.find(g=>g.key===(params.get('guide')||params.get('course')))
let guide=requestedGuide||guides[0],phase:Phase='off',index=0,work=false
type Studio=typeof import('./studio')
let stage:Awaited<ReturnType<Studio['studio']>>|undefined
let state:Studio['state'],duration:Studio['duration'],jointCue:Studio['jointCue']
let time=0,speed=1,playing=false,loop=0,stamp=0,request=0,toastId=0
let playWhenReady=false
let beforeZoom:number|null=null
let awake:WakeLockSentinel|null=null,wantWake=false
let recentCompletion:{guide:string,phase:Phase,step:string,index:number}|null=null
const requestedSide=params.get('side')
let selectedSide:'R'|'L'=requestedSide==='R'||requestedSide==='L'?requestedSide:memory.note('view:side')==='L'?'L':'R'
const steps=()=>{
 const rows=guide[phase]
 if(!rows[index]?.selectSide)return rows
 const view=rows.slice()
 view[index]=stepForSide(rows[index],selectedSide)
 return view
}
const step=()=>steps()[index]
const key=(s:Step)=>[guide.key,phase,s.id].join('/')+(s.selectSide?'/'+selectedSide:'')
const done=(s:Step)=>memory.has(key(s))
const action=(a:string)=>document.querySelector<HTMLButtonElement>('[data-action="'+a+'"]')
// The opt-in review server also supplies draft films. Released guides
// have their own manifest and offline image atlas.
const reviewFilms=media.pitGuideFilms
function clip(at=index){
 const series=preview&&filmSeries[guide.key]
 const row=guide[phase][at]
 const detail=series&&row?.sideSteps?.[selectedSide]
 const key=series?(detail?series.detail:series.base):guide.key
 const primary=key===guides[0].key
 const film=primary?media.pitMovies:(media.pitCollection||reviewFilms)?.[key]
 if(!film||!series&&guide[phase].some(s=>s.selectSide&&s.side!==selectedSide))return
 const chapters=film.phases[phase].chapters
 const first=series?(detail?at:phase==='on'?1:0):0
 const local=detail?chapters.findIndex(c=>c.id===detail):0
 if(detail?local<0:chapters.length!==guide[phase].length-(series?1:0)||chapters.some((c,i)=>c.id!==guide[phase][first+i]?.id))return
 const dir=primary?'media/':'media/guides/'+key+'/'
 const off=film.phases.off.chapters.length
 const rows=Math.ceil((off+film.phases.on.chapters.length)/5)
 const atlas=primary||preview?{url:dir+'preview.webp',previews:film.previews,offset:(phase==='on'?off:0)+local-first,rows}:null
 const src=detail?'media/guides/'+guide.key+'/'+selectedSide+'-'+phase+'.mp4':dir+phase+'.mp4'
 const label=series?(detail?sideText[selectedSide]+series.detailLabel:series.baseLabel):''
 return {src,first,label,starts:detail?[0]:chapters.map(c=>c.startFrame/film.fps),atlas}
}
function positionPreview(photo:HTMLElement,i:number){
 const atlas=clip(i)?.atlas
 if(!atlas)return
 const chapter=i+atlas.offset
 const sheet=atlas.previews?.find(p=>p.tiles.includes(chapter))
 const tile=sheet?sheet.tiles.indexOf(chapter):chapter
 const rows=sheet?Math.ceil(sheet.tiles.length/5):atlas.rows
 photo.style.backgroundImage='url('+(sheet?'media/'+sheet.file:atlas.url)+')'
 photo.style.backgroundSize='500% '+(rows*100)+'%'
 photo.setAttribute('aria-label',stepForSide(guide[phase][i],selectedSide).title+'　工程動画の参考画像')
 photo.style.backgroundPosition=(tile%5)*25+'% '+Math.floor(tile/5)*100/Math.max(1,rows-1)+'%'
}
function updatePreview(){
 const surface=$('stage')
 $('step-preview')?.remove()
 if(!work||!clip()?.atlas||stage)return
 const photo=document.createElement('div')
 photo.id='step-preview'
 photo.setAttribute('role','img')
 positionPreview(photo,index)
 surface.append(photo)
}
// Keep a single history entry for a working session, not one per step.
// Opening the step list on top of it should only cost one Back gesture.
function enterWork(){
 if(!preview||work||history.state?.pitWork)return
 history.replaceState({pitHome:true},'')
 history.pushState({pitWork:true},'')
}
window.addEventListener('popstate',()=>{
 if(!preview)return
 if(modal.open){modal.close();return}
 if(history.state?.pitList&&work){action('steps')?.click();return}
 if(history.state?.pitHome&&work)hero()
 else if(history.state?.pitWork&&!work)resume()
})
modal.addEventListener('close',()=>{
 if(modal.open)return
 const media=modal.querySelector('video')
 if(media){media.pause();media.removeAttribute('src');media.load()}
 if(history.state?.pitList)history.back()
 if(preview&&new URL(location.href).searchParams.get('menu')==='courses'){
  const url=new URL(location.href)
  url.searchParams.delete('menu')
  url.searchParams.set('course',guide.key)
  history.replaceState(history.state,'',url)
 }
})
// While a film is visible, give its decoder and controls priority over
// parsing geometry, generating meshes, compiling programs and caching.
async function waitForWorkshop(){
 while(modal.open&&modal.querySelector('video')){
  await new Promise<void>(resolve=>modal.addEventListener('close',()=>resolve(),{once:true}))
 }
}
function toast(text:string){
 $('toast').textContent=text;clearTimeout(toastId);toastId=window.setTimeout(()=>{$('toast').textContent=''},3600)
}
function clearRecentCompletion(){
 recentCompletion=null
 document.querySelectorAll('[data-action="undo-last"]').forEach(el=>el.remove())
}
function sheet(title:string,html:string){
 stop()
 modal.firstElementChild!.innerHTML='<div class="sheetbar"><h2 id="sheet-title">'+title+'</h2>'+btn('close','閉じる','close','','',true)+'</div>'+html
 modal.setAttribute('aria-labelledby','sheet-title')
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
}
function resume(){
 const last=memory.last
 if(!last)return
 const g=guides.find(g=>g.key===last.guide)
 if(!g)return
 const i=g[last.phase].findIndex(s=>s.id===last.step)
 if(i<0)return
 guide=g;phase=last.phase;go(i)
}
// The text column scrolls independently from the fixed action bar.
// Keep a continuation cue in the existing readout, clear it at the end.
function syncReadingCue(){
 const body=detail.querySelector<HTMLElement>('.text')
 const cue=detail.querySelector<HTMLElement>('.more-content')
 if(body&&cue)cue.hidden=body.scrollHeight-body.clientHeight-body.scrollTop<=2
}
const textSize=new ResizeObserver(syncReadingCue)
function filmLinks(){
 if(!preview||!clip())return ''
 const buttons=filmFocus[guide.key][phase].map(([id,label])=>{
  const n=guide[phase].findIndex(s=>s.id===id)
  if(n<0)return ''
  const thumbnail=document.createElement('i')
  thumbnail.setAttribute('aria-hidden','true')
  positionPreview(thumbnail,n)
  return '<button data-action="film-at" data-value="'+id+'">'+thumbnail.outerHTML+'<b>'+pad(n+1)+'</b><span>'+label+'</span>'+icon('play')+'</button>'
 }).join('')
 return (filmSeries[guide.key]?sideSwitch(selectedSide):'')+
  '<section class="film-links" aria-label="動画で予習"><h3>動画で予習<span>'+(guide.benchAfter?'作業する側を選択':'全'+guide[phase].length+'工程')+'</span></h3>'+
  '<p class="film-safety">形状や動きは推定。現車と違えば中止</p>'+buttons+'</section>'
}
function sideSwitch(selected:Step['side']){
 return '<div class="switch" role="group" aria-label="乗車姿勢での作業側">'+(['R','L'] as const).map(side=>'<button data-action="work-side" data-value="'+side+'" aria-pressed="'+(selected===side)+'">'+sideText[side]+'カウル</button>').join('')+'</div>'
}
// A detached component can be serviced on either side independently.
const prerequisite=()=>guides.find(g=>g.key===guide.benchAfter)
function followUp(){
 const next=guides.find(g=>g.benchAfter===guide.key)
 return next?btn('open-bench','取り外し後　'+next.name+'へ','arrow','course-link',next.key):''
}
function guideRows(){
 return guides.map((g,i)=>'<button class="menurow" data-action="select" data-value="'+i+'" aria-pressed="'+(g===guide)+'"><b>'+pad(i+1)+'</b><span>'+g.name+'</span><small>'+(g.benchAfter?'片側ずつ':g[phase].length+'工程')+'</small>'+icon('next')+'</button>').join('')
}
function hero(){
 textSize.disconnect()
 stop();clearRecentCompletion();work=false;document.body.classList.remove('working','reading')
 if(document.body.classList.contains('preparing'))$('loading').textContent='3Dモデルを準備中'
 updatePreview()
 stage?.reset()
 $('map').hidden=true
 $('status').innerHTML='<strong>'+vehicle.maker+'　/　'+vehicle.year+'</strong><h1>'+vehicle.name+'</h1>'
 $('views').innerHTML=btn('reset','視点を戻す','reset','glass','',true)+btn('full','全画面','full','glass','',true)
 player.innerHTML='<div class="hint">ドラッグで回転　·　ピンチで拡大</div>'+btn('accent','選択部品を強調','ghost')+
  (preview?btn('film-start','動画を見る','play','ghost'):'<a href="cad.html">分解図 '+icon('arrow')+'</a>')
 const last=memory.last
 const prev=last&&guides.find(g=>g.key===last.guide)
 const prevIndex=prev&&last?prev[last.phase].findIndex(s=>s.id===last.step):-1
 const prevStep=prev&&prevIndex>=0?stepForSide(prev[last!.phase][prevIndex],selectedSide):undefined
 const picked=guides.indexOf(guide)
 const heading=preview?'<button class="course-picker" data-action="courses" aria-haspopup="dialog" aria-label="作業部位を選ぶ　'+guide.name+'">'+guide.name+icon('down')+'</button>':'<h2>外装整備</h2>'
 detail.innerHTML='<div class="top">'+heading+(preview?btn('prepare','準備','tool','plain'):'')+btn('oem','品番検索','search','plain')+'</div>'+
  '<div class="switch">'+(['off','on'] as const).map(p=>'<button data-action="phase" data-value="'+p+'" aria-pressed="'+(phase===p)+'">'+phaseText[p]+'</button>').join('')+'</div>'+
  (prev&&prevStep?btn('resume','再開　'+prev.name+' / '+phaseText[last!.phase]+' '+pad(prevIndex+1)+' '+prevStep.title,'rewind','resume'):'')+
  '<div class="menus">'+(preview?filmLinks()+'<p class="preview-note">'+
   (guide.benchAfter?'カウルを外してから、作業する側だけを確認してください。':'先行版　実作業は最初の工程から。')+
   '形状・工具の向き・動作量は推定です。現車と違えば作業を止めてください。</p>'+
   (prerequisite()?btn('base-guide','先にカウルを外す手順へ','prev','course-link','off'):phase==='off'?followUp():''):guideRows())+'</div><div class="bottom"><small>VIN '+vehicle.vin+'以降　/　'+vehicle.trim+'</small>'+
  btn('start',guide.name+'の'+phaseText[phase]+'へ','arrow','primary')+'</div>'
 if(picked>3)action('start')?.closest('aside')?.querySelector('[aria-pressed=true].menurow')?.scrollIntoView({block:'nearest'})
 render()
}
function chooseGuide(g:typeof guide){
 guide=g;hero();stage?.highlight(g.highlightGroup||g.key)
}
function readButton(reading:boolean){
 const b=action('read')!,s=step()
 const label=reading?(document.body.classList.contains('text-only')?'手順に戻る':'3Dに戻る'):'工具・注意・確認'
 b.innerHTML=icon(reading?'close':'warning')+
  (reading||!s.alert?'<span>'+label+'</span>':'<span><small>工具・注意'+(s.torque?'　<b>'+s.torque+'</b>':'')+'</small>'+s.alert+'</span>')
 b.setAttribute('aria-expanded',String(reading))
 b.title=label
 b.setAttribute('aria-label',label+(reading||!s.alert?'':'　'+s.alert+(s.torque?'　'+s.torque:'')))
}
function go(i:number,keepPlaying=false,keepUndo=false){
 if(i<0||i>=steps().length)return
 const initial=!detail.firstElementChild
 const focusTitle=!initial&&!keepPlaying&&detail.contains(document.activeElement)&&
  document.activeElement?.matches(':focus-visible:not([data-action=work-side])')
 if(!keepPlaying)stop(true)
 beforeZoom=null
 if(!keepUndo)clearRecentCompletion()
 work=true;index=i;time=0;document.body.classList.remove('reading')
 stage?.reset();document.body.classList.add('working')
 const s=step(),list=targets(s,phase)
 updatePreview()
 if(filmSeries[guide.key]&&memory.note('view:side')!==selectedSide)memory.record('view:side',selectedSide)
 memory.visit(guide.key,phase,s.id)
 const n=steps().filter(done).length
 const label=phaseText[phase]+'　'+(guide.benchAfter?'片側ずつ':pad(index+1)+' / '+pad(steps().length))
 const canUndo=recentCompletion&&recentCompletion.guide===guide.key&&recentCompletion.phase===phase&&
   (index===recentCompletion.index||index===recentCompletion.index+1)
 const counter=canUndo
   ?'<button data-action="undo-last" class="undo-inline" aria-label="'+(index===recentCompletion?.index?'この工程':'直前の工程')+'の完了を取り消す">完了 '+n+'<b>取消</b></button>'
   :'<span>完了 '+n+'</span>'
 const underView=focus(s).dir[1]<-.9&&list.length>0&&list.every(a=>a.axis[1]<-.9)
 const upperJoint=['hook','hookin','stud'].includes(s.motion)
 const lugs=['tail-06','tail-07','tail-08'].includes(s.motion)
 const orientation=guide.key==='chain'?'乗車左・位置は推定':guide.key==='front'&&s.motion.startsWith('fend-')?'前輪を外した状態':s.clip?'後輪上・位置は推定':lugs?(s.motion==='tail-08'?'左':'右')+'　/　乗車基準':upperJoint?'乗車時の'+sideText[s.side]:
  underView?'底面図　作業は横から':s.motion==='loomr'||s.motion==='looml'&&phase==='on'?'乗車時の左右':s.motion==='nose'?'乗車基準・位置推定':s.motion==='reg'?sideText[s.side]+'カウル裏':s.motion==='lift'?'左右・片側ずつ':sideText[s.side]+'　/　乗車基準'
 const hasCue=upperJoint||['both','reg','indicator','indy','mirror','sensor','loomr','looml','nose','rubber','cockpit-check','tail-02','tail-03','tail-06','tail-07','tail-08','tail-10','fend-rear','fend-rear-hole','chain-check','fend-chain','fend-chain-hole','fend-hose','fend-front','fend-front-hole','fend-front-view'].includes(s.motion)
 $('status').classList.toggle('upper-joint',upperJoint)
 $('status').innerHTML='<span class="plate">'+orientation+'</span>'+(hasCue?'<span class="joint-action" id="joint-action"></span>':'')
 $('views').innerHTML=(clip()?btn('movie','MP4','play','glass video-trigger'):'')+btn('reset','視点を戻す','reset','glass','',true)+btn('full','全画面','full','glass','',true)
 player.innerHTML='<div class="timeline">'+btn('rewind','先頭に戻す','rewind','','',true)+btn('play','再生','play','play','',true)+
 '<input id="time" type="range" min="0" max="1000" step="1" value="0" aria-label="工程の再生位置">'+
 '<select id="speed" aria-label="再生速度">'+[.25,.5,1,2].map(v=>'<option value="'+v+'" '+(speed===v?'selected':'')+'>'+v+'×</option>').join('')+'</select></div>'+
 '<div class="options">'+btn('loop',['単発','反復','連続'][loop],'repeat')+btn('ghost','透過','ghost')+btn('flip','裏側','flip')+btn('cut','断面','cut')+'</div>'
 const sidePicker=s.selectSide?sideSwitch(s.side):''
 const otherSide=guide.benchAfter?steps().findIndex(row=>row.side!==s.side):-1
 const nav=otherSide>=0
  ?btn('jump',sideText[steps()[otherSide].side]+'側を見る','','',String(otherSide))+
   btn('done',sideText[s.side]+(done(s)?'側は確認済み':'側の完了を記録'),'check','primary')
  :btn('back','前の工程','prev','','',true)+btn('done',done(s)?'確認済み・次へ':i===steps().length-1?'完了を記録':'確認して次へ','check','primary')+btn('next','次の工程','next','','',true)
 const connector=list.length===1&&list[0].kind==='coupler'
 const zoom=connector?'<span class="zoom-in">'+icon('zoomIn')+'接続部を拡大</span><span class="zoom-out">'+icon('zoomOut')+'拡大を解除</span>':''
 const rearPair=s.motion==='nose'
 const markers=list.length?'<div class="targets'+(connector?' connector':rearPair?' rear-pair':'')+'">'+list.map((a,j)=>'<button data-action="focus" data-value="'+j+'"><b>'+(j+1)+'</b>'+(rearPair?sideText[a.side]+'後端':a.motion==='fend-rear'&&a.label.startsWith(sideText[a.side])?a.label:sideText[a.side]+' '+(lugs&&a.label.startsWith(sideText[a.side])?a.label.slice(1):a.label))+zoom+'</button>').join('')+'</div>':''
 detail.innerHTML='<div class="top">'+btn('home','戻る','prev','plain')+btn('read','工具・注意','warning','read')+btn('steps','工程一覧','list','plain')+'</div>'+
 '<div class="readout"><span>'+label+'</span><button class="more-content" data-action="more" aria-controls="step-text" hidden>続きを読む ↓</button>'+counter+'</div>'+
 '<div class="segments">'+steps().map((v,j)=>'<i class="'+(j===i?'now':done(v)?'ok':'')+'"></i>').join('')+'</div>'+
 '<div class="text" id="step-text" tabindex="0" aria-label="作業内容・注意・完了条件"><h2 tabindex="-1">'+s.title+'</h2><div class="location">'+icon('reset')+s.loc+'</div>'+sidePicker+
 (connector||rearPair?markers:'')+'<p class="instruction">'+s.body+'</p>'+(connector||rearPair?'':markers)+traySummary(list)+
 (s.legend?'<p class="legend">'+s.legend+'</p>':'')+'<div class="tools">'+icon('tool')+'<span>'+s.tool+'</span>'+(s.torque?'<strong>'+s.torque+'</strong>':'')+'</div>'+
 (s.partNo?btn('oem','純正品番　'+s.partNo,'search','partno',s.partNo):'')+
 '<div class="warning">'+icon('warning')+'<span>'+s.note+'</span></div>'+
 '<p class="check">'+icon('check')+s.check+'</p>'+
 (list.some(a=>a.kind==='screw')?'<p class="tool-check">ねじ頭が傷んでいる、または工具の形やサイズを判断できないときは、回さずに作業を止めてください。</p>':'')+
 '<small>'+s.ref+'</small>'+
 '<small class="estimate">形状・位置・動作量は推定。実車と合わなければ中止。'+(s.confidence==='unverified'?' この工程は実車未検証。':'')+'</small>'+
 (guide.benchAfter?btn('base-guide','カウルを外す手順へ','prev','course-link','off'):'')+'</div>'+
 '<div class="bottom"><div class="nav">'+nav+'</div></div>'
 recall(detail,list,memory.notes())
 const content=detail.querySelector<HTMLElement>('.text')!
 if(!stage){
  if(clip())player.insertAdjacentHTML('beforeend',btn('preview-movie','この工程から動画を再生','play','primary'))
  for(const b of document.querySelectorAll<HTMLButtonElement>('.options button,.targets button'))b.disabled=true
 }
 textSize.disconnect()
 textSize.observe(content)
 content.addEventListener('scroll',syncReadingCue,{passive:true})
 readButton(false)
 action('home')!.title=guide.name+'のメニューへ'
 if(otherSide<0){action('back')!.disabled=i===0;action('next')!.disabled=i===steps().length-1}
 $('map').hidden=!stage;$('map').setAttribute('aria-pressed','false')
 const pt=focus(s).center
 $('map').style.setProperty('--mx',Math.min(92,Math.max(8,(pt[0]+55)/14.5))+'%')
 $('map').style.setProperty('--my',Math.min(91,Math.max(9,(pt[1]+39)/8.4))+'%')
 $('time').oninput=e=>{
  beforeZoom=null
  stop(true);time=Number((e.target as HTMLInputElement).value)/1000;stamp=performance.now()
  if(!seekFrame)seekFrame=requestAnimationFrame(()=>{seekFrame=0;render()})
 }
 $('speed').onchange=e=>{speed=Number((e.target as HTMLSelectElement).value)}
 // A direct link starts at the top. Forcing layout on the first insertion
 // would block the renderer import and all six model requests.
 if(!initial){
  detail.scrollTop=0
  if(!keepPlaying)window.scrollTo(0,0)
  if(focusTitle)content.querySelector('h2')?.focus({preventScroll:true})
 }
 if(!memory.available)toast('この端末で保存できないため、進捗は画面を閉じるまで保持します')
 render();sync()
}
let seekFrame=0
function sync(){
 if(!work)return
 const play=action('play')!
 play.disabled=!stage&&!document.body.classList.contains('preparing')
 const title=stage?(playing?'一時停止':'再生'):play.disabled?'3Dを利用できません':playWhenReady?'再生予約を取り消す':'3Dの準備ができたら再生'
 play.innerHTML=icon(playing||playWhenReady?'pause':'play');play.setAttribute('aria-label',title);play.title=title
 if(!stage&&!play.disabled)loadingMessage()
 const v=stage?.ctx()
 $('map').setAttribute('aria-pressed',String(!!v?.overview))
 for(const k of ['ghost','flip','cut'] as const)action(k)!.setAttribute('aria-pressed',String(v?.[k]||false))
 document.querySelectorAll<HTMLElement>('[data-action=focus]').forEach((b,j)=>b.setAttribute('aria-pressed',String(v?.selected===j)))
}
function loadingMessage(){
 $('loading').textContent=playWhenReady?'準備後に再生　もう一度押すと取消':time?'3D準備中　開始位置 '+Math.round(time*100)+'%':'3Dモデルを準備中'
}
function render(){
 if(work){
  const bar=$<HTMLInputElement>('time')
  bar.value=String(Math.round(time*1000));bar.style.setProperty('--fill',time*100+'%')
  if(!stage){
   if(document.body.classList.contains('preparing'))loadingMessage()
   return
  }
  const r=state(steps(),phase,index,time)
  const target=stage?.ctx().selected??-1
  const segment=r.chapterSegment(target)
  if(segment&&(time>segment.to+.001||time+.001<segment.from)){
   stage?.clearSelection()
   sync()
  }
  // Keep a paused cut or a direct seek on the same joint as playback.
  const prompt=$('joint-action')
  if(prompt&&prompt.textContent!==jointCue(r))prompt.textContent=jointCue(r)
  if(r.k==='tail-07'&&!r.on){
   const plate=$('status').querySelector('.plate')
   const direction=(r.t<.35?'右':'左')+'　/　乗車基準'
   if(plate&&plate.textContent!==direction)plate.textContent=direction
  }
  const follow=playing||r.k==='loomr'||r.k==='looml'||r.k==='nose'||r.k==='rubber'||r.k==='sensor'||r.k==='chain-check'||r.k==='fend-chain'||r.k==='both'||r.k==='hook'||r.k==='stud'&&r.on||r.k==='seat'&&!r.on||r.k==='fend-rear'||r.k==='fend-identify'&&r.moves.has('fend-rear')||r.k==='fend-front'||r.k==='fend-hose'||r.k==='fend-front-view'
  stage?.draw(r,follow&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
 }else stage?.draw(null)
}
function stop(willDraw=false){playWhenReady=false;playing=false;cancelAnimationFrame(request);stage?.playback(false,willDraw);sync()}
function tick(now:number){
 if(!playing)return
 // A click can arrive after this display frame's timestamp. Keep the
 // paused image until time actually advances and never move stamp back.
 if(now<=stamp){request=requestAnimationFrame(tick);return}
 // A slow frame or returning from the background must not jump past an
 // entire fastener. Show the last pose, then the first pose on each repeat.
 const elapsed=Math.min(150,now-stamp)
 stamp=now
 if(time>=1&&loop===1){
  time=0
  render()
 }else{
  time+=elapsed*speed/(duration(step(),phase)*1000)
  // 120 × (50 ms / 6000 ms) can accumulate just short of 1. End on
  // this display tick instead of leaving a full timeline in play mode.
  if(time>=1-1e-10)time=1
  const finished=time===1&&loop!==1
  const advance=finished&&loop===2&&index+1<steps().length
  // Render the terminal pose once at still resolution. Manual pause
  // still restores the current pose immediately, even without a next tick.
  if(finished&&!advance)stage?.playback(false,true)
  render()
  if(advance)go(index+1,true)
  else if(finished){stop();return}
 }
 request=requestAnimationFrame(tick)
}
function togglePlay(){
 if(!stage){
  if(document.body.classList.contains('preparing')){
   playWhenReady=!playWhenReady
   sync()
  }
  return
 }
 if(playing){stop();return}
 beforeZoom=null
 if(time>=1)time=0
 stage.playback(true);stamp=performance.now();playing=true;sync();request=requestAnimationFrame(tick)
}
function tray(){
 const items=work?targets(step(),phase):[]
 const notes=memory.notes()
 sheet('パーツトレー',trayContent(items,notes,work,!!stage))
 modal.querySelectorAll<HTMLInputElement>('input[data-key]').forEach(el=>{
  const k=el.dataset.key!
  el.value=notes[k]??''
  el.oninput=()=>{
   memory.record(k,el.value)
   if(!memory.available)toast('メモはこの画面のみで保持します')
  }
 })
 modal.addEventListener('close',()=>{
  if(work){
   recall(detail,targets(step(),phase),memory.notes())
   syncReadingCue()
  }
 },{once:true})
}
async function wake(){
 try{
  if(!wantWake){await awake?.release();awake=null}
  else{awake=await navigator.wakeLock.request('screen');awake.onrelease=()=>action('wake')?.setAttribute('aria-pressed','false')}
  action('wake')?.setAttribute('aria-pressed',String(!!awake))
  toast(awake?'この画面のスリープを防止中':'スリープ防止を解除しました')
 }catch{wantWake=false;toast('このブラウザではスリープ防止を利用できません')}
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else if(wantWake)void wake()})
document.addEventListener('click',async e=>{
 const b=(e.target as Element).closest<HTMLButtonElement>('button[data-action]')
 if(!b)return
 const {action:a,value:v}=b.dataset
 if(a==='work-side'&&(work?step().selectSide:filmSeries[guide.key])&&(v==='R'||v==='L')){
  selectedSide=v
  memory.record('view:side',v)
  if(work)go(index)
  else hero()
  detail.querySelector<HTMLButtonElement>('[data-action="work-side"][data-value="'+v+'"]')?.focus({preventScroll:true})
  return
 }
 if(a==='close')modal.close()
 if(a==='prepare')sheet('作業前の準備',preparation(guide))
 if(a==='oem'){
  sheet('純正品番を探す','<div class="oem-search"><input id="number-search" type="search" placeholder="品番・部品名・左右で検索" aria-label="品番・部品名・左右で検索" autocomplete="off" spellcheck="false"><label>VIN下6桁で絞り込む<input id="oem-vin" type="text" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="任意"></label><output id="oem-count" for="number-search oem-vin"></output></div>'+
   '<p class="oem-pending" role="status">3Dを準備中です。読み込み後、対応する部品に分解図へのリンクが表示されます。</p><p class="oem-disclaimer">販売店の部品表から抜粋。左右は乗車基準で、3Dは位置の目安です。色・仕向地・現物は発注前に別途照合してください。部品表を開くには通信が必要です。</p><div id="oem-list"></div>')
  lookup(modal,v||'',stage?parts(stage.model):[])
 }
 if(a==='oem-step'){
  const {guide:id,side,phase:direction,step:target}=b.dataset
  const selected=guides.find(g=>g.key===id)
  if(!selected||(side!=='L'&&side!=='R')||(direction!=='on'&&direction!=='off'))return
  const at=selected[direction].findIndex(s=>s.id===target&&(s.selectSide||selected.benchAfter&&s.side===side))
  if(at<0)return
  selectedSide=side
  memory.record('view:side',side)
  guide=selected
  phase=direction
  modal.close()
  go(at)
  return
 }
 if(a==='oem-guide'){
  const selected=guides.find(g=>g.key===v)
  if(selected){modal.close();chooseGuide(selected)}
 }
 if(a==='movie'||a==='preview-movie'||a==='film-start'||a==='film-at'){
  if(a==='film-at'){
   const chapter=guide[phase].findIndex(s=>s.id===v)
   if(work||chapter<0)return
   index=chapter
  }
  if(a==='film-start')index=0
  const initial=clip()
  if(!initial)return
  let video=initial
  const rows=guide[phase].map(row=>stepForSide(row,selectedSide))
  const parts=initial.label?[clip(0)!,clip(rows.length-1)!]:[initial]
  const downloads=parts.map(part=>'<a class="primary" href="'+part.src+'" download>'+part.label+'MP4を保存</a>').join('')
  sheet(phaseText[phase]+'　/　全工程',filmPreparation(guide,phase)+'<div class="film"><video controls playsinline preload="metadata" aria-label="全工程動画"></video><section>'+
   '<div class="film-picker"><span aria-hidden="true"></span><select aria-label="動画の工程">'+rows.map((s,i)=>'<option value="'+i+'">'+pad(i+1)+'　'+s.title+'</option>').join('')+'</select></div>'+
   (initial.label?'<small class="film-part"></small>':'')+
   '<strong class="film-alert"></strong><div class="film-action"></div><div class="film-note"></div></section></div>'+
   '<p>形状・工具の向き・動作量は推定です。現車と異なる場合は作業を止めてください。動画は通信が必要です。3D手順は保存後にオフラインで使えます。</p>'+downloads)
  downloadStatus()
  const el=modal.querySelector('video')!
  const chapters=modal.querySelector('select')!
  let current=-1
  let still:HTMLElement|undefined
  const showChapter=(i:number)=>{
   if(i===current)return
   current=i
   if(still)positionPreview(still,i)
   chapters.selectedIndex=i
   modal.querySelector('.film-picker span')!.textContent=chapters.options[i].text
   if(video.label)modal.querySelector('.film-part')!.textContent='全体 '+pad(i+1)+' / '+rows.length+'　映像 '+video.label+
    (video.starts.length>1?' '+pad(i-video.first+1)+' / '+video.starts.length:'')
   const row=rows[i]
   modal.querySelector('.film-alert')!.textContent=row.alert||row.loc
   modal.querySelector('.film-action')!.textContent=row.body
   modal.querySelector('.film-note')!.textContent=row.note
  }
  showChapter(index)
  let ready=false
  let opening=true
  // WebKit can reject MP4 fragment URLs. Seek after metadata is available,
  // honouring any chapter selected while the browser loaded the file.
  el.onloadedmetadata=()=>{
   if(!modal.open||!el.isConnected||el.error)return
   const start=video.starts[current-video.first]
   if(start)el.currentTime=start
   ready=true
  }
  const selectChapter=(i:number,advance=false)=>{
   const part=parts.find(p=>i>=p.first&&i<p.first+p.starts.length)
   if(!part)return
   const changed=part.src!==video.src
   video=part
   showChapter(i)
   if(still)return
   opening=true
   if(changed){
    const resume=advance||!el.paused
    const rate=el.playbackRate
    ready=false
    el.src=video.src
    el.defaultPlaybackRate=el.playbackRate=rate
    if(resume)void el.play().catch(()=>{})
   }else if(ready&&!el.error)el.currentTime=video.starts[i-video.first]
  }
  chapters.onchange=()=>selectChapter(chapters.selectedIndex)
  el.onended=()=>{
   const next=video.first+video.starts.length
   if(ready&&modal.open&&el.isConnected&&el.ended&&next<rows.length)selectChapter(next,true)
  }
  const syncChapter=()=>{
   if(!ready||!modal.open||!el.isConnected||el.error||el.readyState<1||el.seeking)return
   // Some media backends emit a time update at zero before the opening
   // seek settles. Keep the requested instructions visible through it.
   if(opening&&el.currentTime+0.001<video.starts[current-video.first])return
   opening=false
   const next=video.starts.findIndex(t=>t>el.currentTime+0.001)
   showChapter(video.first+(next<0?video.starts.length-1:Math.max(0,next-1)))
  }
  el.ontimeupdate=el.onseeked=syncChapter
  el.onerror=()=>{
   if(!el.isConnected||!modal.open||still)return
   const notice=document.createElement('div')
   notice.setAttribute('role','status')
   notice.textContent='動画を読み込めません。通信や端末の対応状況を確認してください。'
   if(video.atlas){
    still=document.createElement('div')
    still.className='film-still'
    still.setAttribute('role','img')
    positionPreview(still,current)
    el.style.display='none'
    el.after(still)
    notice.textContent='動画を読み込めないため、工程の参考画像を表示しています。'
   }
   chapters.after(notice)
  }
  // A direct chapter link has no user gesture. The published films are silent.
  el.muted=true
  el.src=video.src
  el.defaultPlaybackRate=el.playbackRate=speed
  void el.play().catch(()=>{})
 }
 if(a==='source')sheet('対象と精度','<h3>'+vehicle.maker+' '+vehicle.name+'　'+vehicle.year+'</h3><p>VIN '+vehicle.vin+' 以降の'+vehicle.trim+'。左右は乗車姿勢を基準とします。社外品・年式違いには使用できません。</p><p>'+vehicle.reference+'</p><p>3Dは位置と動きの参考です。穴の位置・厚み・工具形状・配線経路・ロックの向きは推定です。加工には使えません。実物に違いがあるときは作業を止めて整備書に戻ってください。</p><p id="cacheState"></p>'+btn('oem','品番検索','search','plain'))
 if(a==='source')$('cacheState').textContent=document.body.dataset.offline==='ready'?'オフライン利用可　／　この端末に手順と3Dを保存済み':'オフライン保存は未確認です。通信を維持してください。'
 if(a==='more'){
  const body=detail.querySelector<HTMLElement>('.text')!
  // Leave a line of overlap and move focus before the last tap hides the button.
  body.focus({preventScroll:true})
  body.scrollTop+=Math.max(1,body.clientHeight-parseFloat(getComputedStyle(body).lineHeight))
  syncReadingCue()
 }
 if(a==='read'||a==='handoff'){
  if(a==='handoff')modal.close()
  stop()
  const reading=document.body.classList.toggle('reading',a==='handoff'||!document.body.classList.contains('reading'))
  readButton(reading)
  const body=detail.querySelector<HTMLElement>('.text')!
  const warning=body.querySelector('.warning')!,check=body.querySelector('.check')!
  const tools=body.querySelector('.tools')!
  if(reading)body.querySelector('.location')!.after(warning,check,tools)
  else {
   body.querySelector('.tool-check,small')!.before(warning,check)
   ;(body.querySelector('.legend')||body.querySelector('.step-tray')||body.querySelector('.targets:not(.connector)')||body.querySelector('.instruction')!).after(tools)
  }
  body.scrollTop=0
  syncReadingCue()
 }
 if(a==='map'){beforeZoom=null;stop(true);stage?.toggle('map');sync()}
 if(a==='home'||a==='menu'){
  if(history.state?.pitWork)history.back()
  else hero()
 }
 if(a==='courses')sheet('作業部位を選ぶ',guideRows())
 if(a==='select'){
  if(modal.open)modal.close()
  chooseGuide(guides[Number(v)])
  action('courses')?.focus({preventScroll:true})
 }
 if(a==='open-bench'){
  const next=guides.find(g=>g.key===v&&g.benchAfter===guide.key)
  if(next){modal.close();guide=next;phase='off';go(0)}
 }
 if(a==='bench-refit'&&guide.benchAfter){
  const match=guide.on.findIndex(row=>row.side===step().side)
  if(match>=0){modal.close();phase='on';go(match)}
 }
 if(a==='base-guide'&&(v==='off'||v==='on')){
  const base=prerequisite()
  if(base){modal.close();guide=base;phase=v;go(0)}
 }
 if(a==='phase'){phase=v as Phase;hero()}
 if(a==='resume'){enterWork();resume()}
 if(a==='start'){enterWork();go(0)}
 if(a==='play')togglePlay()
 if(a==='rewind'){beforeZoom=null;stop(true);time=0;render()}
 if(a==='loop'){loop=(loop+1)%3;b.querySelector('span')!.textContent=['単発','反復','連続'][loop];toast(['この工程だけ再生','この工程を繰り返す','以降の工程を連続再生。完了は手動で記録'][loop])}
 if(a==='back'||a==='next')go(index+(a==='next'?1:-1))
 if(a==='done'){
  stop()
  const current=step(),wasDone=done(current)
  if(!wasDone){memory.mark(key(current),true);recentCompletion={guide:guide.key,phase,step:current.id,index}}
  if(guide.benchAfter){
   go(index,false,!wasDone)
   const undo=recentCompletion?btn('undo-last','この工程の完了を取り消す','prev','undo-completion'):''
   const pending=phase==='on'?guide.on.findIndex(row=>row.side!==current.side&&!done(row)&&
    guide.off.some(off=>off.side===row.side&&memory.has([guide.key,'off',off.id].join('/')))):-1
   const next=phase==='off'?btn('bench-refit',sideText[current.side]+'側の取り付けへ','arrow','primary'):
    pending>=0?btn('jump',sideText[guide.on[pending].side]+'側の取り付けを確認','arrow','primary',String(pending)):
     btn('base-guide','カウルの取り付けに戻る','arrow','primary','on')
   const note=pending>=0?'反対側の取り付けが未確認です。':'反対側の記録は変わりません。'
   sheet(sideText[current.side]+'側の'+phaseText[phase]+'を記録',undo+next+
    '<p>'+note+(phase==='on'?'外した部品がすべて戻ってからカウルを復旧してください。':'')+'</p>')
   return
  }
  if(index+1<steps().length)go(index+1,false,!wasDone)
  else{
   go(index,false,!wasDone)
   const first=steps().findIndex(s=>!done(s))
   const undo=recentCompletion?btn('undo-last','この工程の完了を取り消す','prev','undo-completion'):''
   if(first<0&&current.handoff){
    sheet('この工程だけでは走行不可',
     '<p>'+current.handoff+'</p>'+btn('handoff','復旧条件を確認','warning','primary')+
     undo+btn('finish','整備メニューへ','arrow','plain'))
    return
   }
   sheet(first>=0?'未確認の工程があります':phaseText[phase]+'を記録しました',
     undo+(first>=0?btn('jump','未確認の工程へ','next','primary',String(first)):btn('finish',phase==='off'?'取り付け手順へ':'整備メニューへ','arrow','primary'))+
     (first<0&&phase==='off'?followUp():''))
  }
 }
 if(a==='undo-last'){
  const undo=recentCompletion
  if(undo&&undo.guide===guide.key&&undo.phase===phase&&steps()[undo.index]?.id===undo.step){
   memory.mark(key(steps()[undo.index]),false)
   clearRecentCompletion();if(modal.open)modal.close();go(undo.index)
  }
 }
 if(a==='finish'){modal.close();if(phase==='off'){phase='on';go(0)}else hero()}
 if(a==='steps'){
  if(preview&&!history.state?.pitList)history.pushState({pitList:true},'')
  sheet('工程一覧','<p>'+guide.name+'　/　'+phaseText[phase]+'</p>'+guide[phase].map(s=>stepForSide(s,selectedSide)).map((s,j)=>'<div class="steprow">'+btn('jump',pad(j+1)+'　'+s.title,'',j===index?'current':'',String(j))+(done(s)?btn('undo','完了を取り消す','check','checked',String(j),true):'')+'</div>').join(''))
  const current=modal.querySelector<HTMLButtonElement>('.steprow .current')
  current?.setAttribute('aria-current','step')
  current?.focus({preventScroll:true})
  current?.scrollIntoView({block:'center',behavior:'instant'})
  modal.querySelector('.steprow .current')?.setAttribute('aria-current','step')
 }
 if(a==='undo'){memory.mark(key(steps()[Number(v)]),false);modal.close();go(index)}
 if(a==='jump'){modal.close();go(Number(v))}
 if(a==='tray'||a==='step-tray')tray()
 if(a==='tray-focus'&&stage&&work){
  modal.close()
  if(document.body.classList.contains('reading'))action('read')!.click()
  stage.clearSelection()
  stage.choose(Number(v))
  const target=detail.querySelector<HTMLButtonElement>('.targets [aria-pressed="true"]')
  target?.focus({preventScroll:true})
  target?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 if(a==='focus'){if(document.body.classList.contains('reading'))action('read')!.click();stage?.choose(Number(v))}
 if(a==='accent'){const on=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(on));if(on)stage?.highlight(guide.highlightGroup||guide.key);else {stage?.reset();render()}}
 if(a==='wake'){wantWake=!wantWake;await wake()}
 if(a==='full'){
  const box=$('workshop')
  try{
   if(document.fullscreenElement)await document.exitFullscreen()
   else if(box.requestFullscreen)await box.requestFullscreen()
   else box.classList.toggle('expanded')
  }catch{box.classList.toggle('expanded')}
 }
 if(a&&['ghost','flip','cut','reset'].includes(a)){
  if(a==='reset')beforeZoom=null
  stop(true);stage?.toggle(a);sync()
 }
})
function downloadStatus(){
 modal.querySelectorAll<HTMLAnchorElement>('a[download]').forEach(link=>{link.hidden=navigator.onLine===false})
}
window.addEventListener('offline',downloadStatus)
window.addEventListener('online',downloadStatus)
async function init(){
 document.title=vehicle.name+' ｜ PIT GUIDE'
 $('bike').innerHTML=vehicle.name+' '+icon('down')
 $('utilities').innerHTML=btn('tray','トレー','tray')+btn('wake','スリープ防止','wake')+btn('source','資料','book')
 const requested=preview&&!captureMode?params.get('film'):null
 const phases=['off','on'] as const
 // Keep curated deep links globally unique in the same way as before. The
 // first step is also a useful entry point, but `seat` is shared by several
 // guides, so only the first (side) guide owns that fallback.
 const selectedByFocus=requested&&guides.find(g=>phases.some(p=>filmFocus[g.key][p].some(([id])=>id===requested)))
 const firstGuide=guides[0]
 const selected=selectedByFocus||requested&&firstGuide&&phases.some(p=>firstGuide[p][0]?.id===requested)&&firstGuide
 const watch=selected&&phases.find(p=>filmFocus[selected.key][p].some(([id])=>id===requested)||
  selected.key===firstGuide?.key&&selected[p][0]?.id===requested)
 if(selected&&watch){guide=selected;phase=watch}
 else if(preview&&!requestedGuide&&!captureMode){
  const last=memory.last
  const previous=last&&guides.find(g=>g.key===last.guide&&g[last.phase].some(s=>s.id===last.step))
  if(previous&&last){guide=previous;phase=last.phase}
 }
 if(!watch&&requestedGuide&&params.get('phase')==='on')phase='on'
 if(!watch&&params.has('guide')&&requestedGuide){
  const at=guide.benchAfter?guide[phase].findIndex(row=>row.side===params.get('side')):0
  go(Math.max(0,at))
 }
 else{
  hero()
  if(preview&&!watch&&params.get('menu')==='courses')action('courses')?.click()
  if(watch){
   const chapter=Array.from(detail.querySelectorAll<HTMLButtonElement>('[data-action=film-at]')).find(b=>b.dataset.value===requested)
   if(chapter)chapter.click()
   else if(guide.key===firstGuide?.key&&guide[phase][0]?.id===requested)action('film-start')?.click()
  }
 }
 // Only the single-bundle build has the renderer in memory on first paint.
 if(!preview)await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
 await waitForWorkshop()
 const controller=new AbortController()
 try{
  const code=import('./studio')
  const input=loadCad(controller.signal,true,waitForWorkshop)
  const runtime=await code
  await waitForWorkshop()
  ;({state,duration,jointCue}=runtime)
  const v=await runtime.studio(gl,ink,selected=>{
   if(!work||selected===undefined){stop();return}
   stop(true)
   // A connector may be behind the loose panel at the start. A second
   // tap returns to that view unless the user has played or scrubbed.
   const r=state(steps(),phase,index,time)
   const segment=r.chapterSegment(selected)
   if(segment){
    if(r.list.length===1&&r.list[selected].kind==='coupler')beforeZoom=time
    time=segment.from
   }else if(selected<0&&beforeZoom!==null){
    time=beforeZoom
    beforeZoom=null
   }
   render()
  },g=>{
   const item=guides.find(a=>a.key===g);if(item)chooseGuide(item)
  },!captureMode,{controller,input})
  await waitForWorkshop()
  stage=v
  const search=modal.querySelector<HTMLInputElement>('#number-search')
  if(search&&modal.open)lookup(modal,search.value,parts(v.model))
  document.body.classList.remove('preparing')
  $('step-preview')?.remove()
  const previewMovie=action('preview-movie')
  if(previewMovie&&previewMovie===document.activeElement)action('movie')?.focus({preventScroll:true})
  previewMovie?.remove()
  for(const b of document.querySelectorAll<HTMLButtonElement>('.options button,.targets button'))b.disabled=false
  sync()
  $('loading').hidden=true
  if(captureMode){Object.assign(window,{capture:runtime.capture(v,gl,ink)});return}
  $('map').hidden=!work
  // The user's first tap also counts while the CAD streams are in flight.
  // Start at the chosen pose. Do not charge loading time to the first step.
  const start=playWhenReady&&work&&!document.hidden&&!modal.open
  playWhenReady=false
  if(start)v.playback(true)
  render()
  new ResizeObserver(()=>{if(v.resize())render()}).observe(gl)
  if(start)togglePlay()
 }catch(e){
  controller.abort()
  // The first WebGL submission can fail even after studio creation.
  // Discard the failed viewer without asking it to draw a paused frame.
  stage=undefined
  $('loading').hidden=false
  $('map').hidden=true
  document.body.classList.remove('preparing')
  document.body.classList.add('text-only')
  stop()
  updatePreview()
  $('loading').textContent='3Dを読み込めません。手順と注意点は文章で確認できます。'
  gl.tabIndex=-1
  if(work)readButton(document.body.classList.contains('reading'))
  console.error(e)
 }
 // A failed WebGL initialization must not re-fetch all six CAD files
 // through the offline installer after the scene transfers were cancelled.
 if(stage&&!captureMode&&!reviewFilms&&'serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{document.body.dataset.offline='ready'}).catch(()=>toast('オフライン保存を利用できません'))
 }
}
init()
