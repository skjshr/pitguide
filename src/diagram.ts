import inspections from '../vehicles/daytona-675r-2014/inspection.json'
import {parts} from './catalog/parts'
import {catalog,vehicle} from './catalog/vehicle'
import {button as btn} from './icons'
import {studio} from './stage'

export async function diagram(){
 const el=(id:string)=>document.getElementById(id)!
 const gl=el('gl') as HTMLCanvasElement,ink=el('overlay') as HTMLCanvasElement
 const menu=catalog()
 const scoped=document.body.hasAttribute('data-scoped')
 const query=new URL(location.href).searchParams
 const title=vehicle.name+'　/　分解図'
 document.title=title+' ｜ PIT GUIDE'
 el('bike').textContent=title
 el('bike').onclick=()=>location.assign('./')
 el('utilities').innerHTML='<a href="./">整備手順</a>'
 el('views').innerHTML=btn('reset','視点を戻す','reset','glass','',true)+btn('full','全画面','full','glass','',true)
 let raf=0
 const stop=()=>{cancelAnimationFrame(raf);raf=0;if(el('run'))el('run').textContent='分解'}
 const v=await studio(gl,ink,()=>{},(_,pid)=>{if(items.some(o=>o.id===pid))select(pid,false)})
 const items=parts(v.model)
 const initial=items.find(p=>p.key===(query.get('part')||'side')&&(!query.has('side')||p.side===query.get('side'))&&(!query.has('piece')||p.id===query.get('piece')+p.side||p.id===query.get('piece')))
 if(scoped&&!initial){
  document.body.classList.add('text-only')
  gl.hidden=ink.hidden=true
  el('loading').textContent='指定の部品は表示できません'
  el('detail').innerHTML='<div class="text"><h2>この分解図に該当する部品がありません</h2>'+
   '<p>部位と左右を確認し、品番検索から選び直してください。</p></div>'+
   '<div class="bottom"><a class="primary" href="./">整備メニューへ</a></div>'
  return
 }
 let picked=initial||items[0]
 let mode=scoped&&picked.id===query.get('piece')?'solo':'bike',angle='diagonal',fraction=scoped?0:.36,only=false
 el('loading').hidden=true
 el('player').innerHTML='<div class="options cad-options">'+['diagonal','right','front','left','top','bottom','back'].map((d,i)=>'<button data-dir="'+d+'">'+['斜め','右','前','左','上','下','後'][i]+'</button>').join('')+'</div>'
 el('detail').innerHTML='<div class="top"><h2>外装の分解図</h2>'+(scoped?'':'<a href="cad/Daytona675R-reference.zip" download>旧版 STEP ↓</a>')+'</div>'+
  '<div class="switch">'+['bike','panels','solo'].map((m,i)=>'<button data-style="'+m+'">'+['車体付き','外装のみ','単体'][i]+'</button>').join('')+'</div>'+
  '<div class="text cad-list"><label>部位<select id="region">'+menu.filter(g=>items.some(p=>p.key===g.key)).map(g=>'<option value="'+g.key+'">'+g.name+'</option>').join('')+'</select></label>'+
  '<label>個別の部品<select id="piece"></select></label>'+
  '<p id="part-note" hidden></p>'+
  '<div id="local-views" hidden>'+['face','reverse','right-front','left-front','right-rear','left-rear'].map((d,i)=>'<button data-dir="'+d+'">'+['表側','裏側','右前','左前','右後','左後'][i]+'</button>').join('')+'</div>'+
  '<div id="separation"><div class="nav"><button id="run">分解</button><input id="gap" type="range" aria-label="分解の間隔" min="0" max="100"><output id="percent"></output></div>'+
  '<label class="only"><input id="only" type="checkbox">選択した側の部位だけ動かす</label></div>'+
  '<p>分解表示は部品の位置関係を示します。実際の手順と移動方向は整備画面で確認してください。</p><small>左右は乗車基準。形状、配線、穴やツメの位置は推定です。'+(scoped?'':'旧版の STEP は参考用で、今回の曲面や配線の変更を含みません。')+'製作・穴あけには使用できません。</small></div>'+
  '<div class="bottom"><a id="how" class="primary">整備手順を開く</a></div>'
 const input=el('gap') as HTMLInputElement
 const region=el('region') as HTMLSelectElement
 const piece=el('piece') as HTMLSelectElement
 function openPart(){
  stop()
  mode='solo';angle='face'
  update(true)
 }
 function update(reset=false){
  const solo=mode==='solo'
  el('stage').classList.toggle('white-shell',solo&&(!scoped||angle!=='reverse')&&/^(upper|nose|tail)/.test(picked.id))
  el('separation').hidden=solo
  const note=solo?inspections.find(entry=>entry.roots.includes(picked.id))?.note:''
  el('part-note').hidden=!note
  el('part-note').textContent=note||''
  el('local-views').hidden=!solo
  if(!solo&&el('local-views').querySelector('[data-dir="'+angle+'"]'))angle=picked.side==='L'?'left':'diagonal'
  el('status').classList.toggle('locating',scoped&&!solo)
  if(scoped)gl.setAttribute('aria-label',(solo?'部品の3Dモデル。':'赤い輪をタップして単体表示。')+'ドラッグで回転、ピンチで拡大')
  v.diagram({items,picked,angle,mode,fraction,only,locate:scoped?openPart:undefined},reset)
  input.value=String(Math.round(fraction*100))
  el('percent').textContent=input.value+'%'
  for(const id of ['run','gap','only'])(el(id) as HTMLInputElement).disabled=mode==='solo'
  document.querySelectorAll<HTMLElement>('[data-dir],[data-style]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.dir===angle||b.dataset.style===mode)))
 }
 function select(id:string,reset=true){
  stop()
  picked=items.find(p=>p.id===id)!
  region.value=picked.key
  piece.replaceChildren(...items.filter(p=>p.key===picked.key).map(p=>new Option(p.label,p.id)))
  piece.value=picked.id
  el('status').innerHTML='<span class="plate">'+picked.label+'</span>'
  const guide=menu.find(g=>g.key===picked.key)!
  const how=el('how') as HTMLAnchorElement
  how.href='./?guide='+guide.key+(guide.benchAfter?'&side='+picked.side:'')
  if(scoped)how.textContent=guide.name+'の整備手順へ'
  history.replaceState(null,'','?'+new URLSearchParams({part:picked.key,side:picked.side,piece:picked.id}))
  if(reset)angle=mode==='solo'?'face':picked.side==='L'?'left':'diagonal'
  update(reset||mode==='solo')
 }
 region.onchange=()=>select(items.find(p=>p.key===region.value)!.id)
 piece.onchange=()=>select(piece.value)
 input.oninput=()=>{stop();fraction=Number(input.value)/100;update()}
 el('only').onchange=e=>{only=(e.target as HTMLInputElement).checked;update()}
 el('run').onclick=()=>{
  if(raf){stop();return}
  if(fraction>=1){fraction=0;update();return}
  el('run').textContent='停止'
  const start=performance.now()-fraction*2100
  function tick(now:number){fraction=Math.min(1,(now-start)/2100);update();if(fraction===1)stop();else raf=requestAnimationFrame(tick)}
  raf=requestAnimationFrame(tick)
 }
 document.addEventListener('click',e=>{
  const b=(e.target as Element).closest('button')
  if(!b)return
  if(b.dataset.dir||b.dataset.style||b.dataset.action==='reset'){
   if(b.dataset.style){
    mode=b.dataset.style
    if(mode==='solo')angle='face'
   }
   if(b.dataset.dir)angle=b.dataset.dir
   if(b.dataset.action==='reset')angle='diagonal'
   stop();update(true)
  }
  if(b.dataset.action==='full')el('workshop').classList.toggle('expanded')
 })
 new ResizeObserver(()=>{v.resize();update(true)}).observe(el('stage'))
 select(picked.id)
}
if(typeof document!=='undefined'&&document.body.classList.contains('diagram'))diagram().catch(error=>{
 document.body.classList.add('text-only')
 const part=new URL(location.href).searchParams.get('part')
 const guide=catalog().find(g=>g.key===part)
 const status=document.getElementById('loading')!
 status.hidden=false
 status.textContent='3Dの読み込みに失敗しました。通信とWebGLを確認してください。'
 document.getElementById('gl')!.tabIndex=-1
 const detail=document.getElementById('detail')!
 detail.innerHTML='<div class="text"><h2>分解図を表示できません</h2>'+
  '<p>作業箇所と注意点は整備手順でも確認できます。通信が回復したら分解図を再読み込みしてください。</p>'+
  '<button type="button" class="plain">再読み込み</button></div>'+
  '<div class="bottom"><a id="how" class="primary" href="./">整備手順を開く</a></div>'
 detail.querySelector('button')!.onclick=()=>location.reload()
 if(guide){
  const link=detail.querySelector('a')!
  link.href='./?guide='+encodeURIComponent(guide.key)
  link.textContent=guide.name+'の整備手順を開く'
 }
 console.error(error)
})
