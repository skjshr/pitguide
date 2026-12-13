const $=id=>document.getElementById(id)
let bike,accent=false
function highlight(on){
 accent=on
 $('toggleShell').setAttribute('aria-pressed',on)
 $('toggleShell').textContent=on?'強調を解除':'部位を強調'
 bike?.group(part.key,on)
}
$('toggleShell').onclick=()=>highlight(!accent)
async function initBike(){
 bike=await Pit.studio($('gl'),{pick:o=>{
  select(o.g)
  highlight(true)
  $('cadOpen').href='cad.html?part='+o.g+'&side='+o.side+'&piece='+o.id
 }})
 bike.group(part.key,accent)
}
const glyph={
 tool:'<path d="M14 6a6 6 0 0 0-1 6L4 20a2 2 0 0 1-3-3l9-8a6 6 0 0 1 8-7l-4 4 4 4 4-4a6 6 0 0 1-8 7"/>',
 book:'<path d="M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15"/>',
 info:'<circle cx="12" cy="12" r="10"/><path d="M12 11v6m0-10v.3"/>',
 play:'<path fill="currentColor" d="M6 4v16l13-8z"/>',
 plus:'<path d="M5 12h14M12 5v14"/>',minus:'<path d="M5 12h14"/>',
 rotate:'<path d="M4 11a8 8 0 1 1 2 7M4 5v6h6"/>',
 close:'<path d="m5 5 14 14M5 19 19 5"/>',list:'<path d="M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2"/>',
 zoom:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6M10 7v6"/>',grid:'<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
 check:'<path d="m4 12 6 6L21 6"/>'}
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+glyph[k]+'</svg>'
document.querySelectorAll('[data-i]').forEach(i=>i.outerHTML=icon(i.dataset.i))
const btn=(a,t,c='',data='')=>'<button class="'+c+'" data-act="'+a+'" '+data+'>'+t+'</button>'
const modal=$('modal'),sheet=$('sheet'),pad=n=>String(n).padStart(2,'0')
let parts=[],part,phase='off',idx=0,lastView='side',state={},mem=true
try{state=JSON.parse(localStorage.getItem('d675work1')||'{}')}catch{}
function save(){try{localStorage.setItem('d675work1',JSON.stringify(state))}catch{mem=false;$('savehint').textContent='進捗はこの画面のみ'}}
function closeModal(){if(modal.open)modal.close();sheet.innerHTML=''}
modal.addEventListener('cancel',()=>{sheet.innerHTML=''})
modal.addEventListener('click',e=>{if(e.target===modal&&e.clientX<modal.getBoundingClientRect().left)closeModal()})
function popup(title,body,large=false){
 modal.className=large?'large':''
 sheet.innerHTML='<div class="mhead"><h2>'+title+'</h2>'+btn('close',icon('close'),'','aria-label="閉じる"')+'</div>'+body
 if(!modal.open)modal.showModal();modal.scrollTop=0
}
const label=p=>p==='off'?'取り外し':'取り付け'
function select(k){
 part=parts.find(x=>x.key===k)||parts[0]
 $('cadOpen').href='cad.html?part='+part.key;lastView=part.key;state.last=part.key;save()
 highlight(!!bike&&part.key!=='all')
 const movieKey=clipFor(part.key)
 document.querySelector('.play').hidden=['chain','front','rear'].includes(part.key)
 const title={side:'サイド取り外し',nose:'フロント',screen:'スクリーン',tail:'テール'}[movieKey]
 document.querySelector('.play').innerHTML=icon('play')+title+'動画 <small>'+(movieKey==='side'?'1:57':'0:10')+'</small>'
 $('toggleShell').hidden=part.key==='all'
 $('list').innerHTML=parts.filter(x=>x.key!=='all').map((p,i)=>btn('choose','<b class="num">'+pad(i+1)+'</b><span>'+p.name+'</span><small>'+p.off.length+'工程</small>','row '+(part===p?'active':''),'aria-pressed="'+(part===p)+'" data-key="'+p.key+'"')).join('')
 let last=state[part.key],active=last&&!last.done,txt=active?'続きから · '+(last.i+1)+'/'+part[last.p].length:'取り外しを始める'
 $('focus').innerHTML='<div class="stitle" style="color:inherit"><h2>'+part.name+'</h2>'+btn('outline',icon('list')+'工程一覧','link')+'</div><p>'+part.advice+'</p><div class="flex">'+btn(active?'resume':'start',txt,'primary')+btn(active&&last.p==='on'?'start':'restore',active&&last.p==='on'?'取り外し':'取り付け','second')+'</div>'
 $('focus').querySelector('h2').insertAdjacentHTML('beforebegin','<span class="indexLabel">'+pad(parts.indexOf(part)+1)+'</span>');if(!matchMedia('(prefers-reduced-motion: reduce)').matches)$('focus').animate([{opacity:.4,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:230});if(active)$('focus').querySelector('p').textContent=label(last.p)+'中　／　'+part[last.p][last.i].title
}
function intro(p){
 popup(part.name+'の'+label(p),'<div class="pad"><img class="focusimg" src="fig/'+part.img+'" alt="対象部品の図"><p class="note">'+part.advice+'</p><p>純正外装、VIN末尾564948以降が対象。実車と図が違う、または引っ掛かる場合は止めて裏側を確認。</p><p>'+(p==='off'?'キーを抜き、車体を安定させて十分に冷ます。ねじ頭に合う工具、ライト、養生用の布、小分けトレーを用意。左右は乗車姿勢が基準。':'元のねじ位置と配線写真を確認。低トルクまで測れる工具で指定値に合わせる。樹脂の浮きや配線の挟み込みがないか確認。')+'</p><div class="flex">'+btn('go',label(p)+' · '+part[p].length+'工程','primary','data-p="'+p+'"')+btn('outline','工程一覧','second')+'</div></div>')
}
function jump(p,i,replace=false){
 closeModal()
 const target='#'+part.key+'/'+p+'/'+i
 if(location.hash===target){route();return}
 if(replace){history.replaceState(null,'',target);route()}else location.hash=target
}
function outline(){
 let list=p=>'<h3>'+label(p)+'　'+part[p].length+'工程</h3>'+part[p].map((s,j)=>btn('jump','<small>'+pad(j+1)+'</small>'+s.title,'jump '+(phase===p&&idx===j&&!$('work').hidden?'active':''),'data-n="'+j+'" data-p="'+p+'"')).join('')
 popup(part.name,'<div class="pad"><p>'+part.advice+'</p>'+list('off')+list('on')+'</div>')
 if(!$('work').hidden)modal.querySelector('.active')?.scrollIntoView({block:'center'})
}
function route(){
 closeModal()
 let [k,p,n]=location.hash.slice(1).split('/'),a=parts.find(x=>x.key===k)
 if(!a||!['off','on'].includes(p)||!Number.isInteger(+n)||+n<0||+n>a[p].length){
  $('home').hidden=false;$('work').hidden=true;phase='off';select(lastView);scrollTo(0,0);return
 }
 $('home').hidden=true;$('work').hidden=false;part=a;lastView=k;phase=p;idx=+n;const arr=a[p],s=arr[idx]
 state[k]={p,i:idx,done:!s};state.last=k;save()
 const work=$('work')
 const other=p==='off'?'on':'off'
 const symbol=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>'
 const arrow=symbol('<path d="M4 12h16m-7-7 7 7-7 7"/>')
 const cube=symbol('<path d="m12 2 10 5v10l-10 5-10-5V7Zm0 20V12L2 7m10 5 10-5M7 4.5l10 5"/>')
 const crosshair=symbol('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>')
 const warning=symbol('<path d="M10.5 4a1.7 1.7 0 0 1 3 0l8 14a1.7 1.7 0 0 1-1.5 2.5H4A1.7 1.7 0 0 1 2.5 18ZM12 9v4m0 3v.3"/>')
 const swap=symbol('<path d="M3 8h17l-4-4m5 12H4l4 4"/>')
 const meta=`<div class="pg-nav">
   ${btn('home',icon('grid')+'部位選択','pg-link')}
   <strong>${part.name}</strong>
   ${btn('outline',icon('list')+'工程一覧','pg-link')}
  </div>`
 const paint=html=>{
  work.innerHTML=meta+html
  work.querySelector('h2').focus({preventScroll:true})
  scrollTo(0,0)
 }
 if(!s){
  paint(`<section class="pg-done">
   <span class="pg-flag">${icon('check')} ${pad(arr.length)} / ${pad(arr.length)}</span>
   <h2 tabindex="-1">${label(p)}完了</h2>
   <p>${p==='off'?'外した部品と固定具を左右・場所別に保管。取り付けは配線、ツメ、締め付けの順番を確認しながら進める。':'走行前に固定、灯火、操作時の干渉を再確認。前輪など別工程で外した部品の復旧も必要。異常があれば走行しない。'}</p>
   ${p==='off'?btn('restore','取り付けへ'+arrow,'primary'):''}
   ${btn('home','部位選択に戻る',p==='off'?'second':'primary')}
   ${btn('prev','最後の工程に戻る','pg-link')}
  </section>`)
  return
 }
 const figure=s.img.split('.')[0]
 // Common prerequisites can belong to a different panel than the chosen guide.
 const left=/左(?!右)/.test(s.title)&&!/右/.test(s.title)
 const side=left?'L':'R'
 const targets={
  trim:'trim trim',lift:'trim trim',rad:'rad rivet',low:'rad radLower C',high:'rad radUpper',
  three:'side flange',two:'side frameBolts',both:'side belly',hook:'side hooks',hookin:'side hooks',
  stud:'side stud',reg:'side plug L',indicator:'indicator indicatorLens',indy:'indicator blinker',
  mirror:'nose arch',glass:'screen screen C',sensor:'nose lens',looml:'nose noseWing L',
  loomr:'nose noseWing R',nose:'nose noseWing',rubber:'nose lens',
  'tail-01':'tail tail L','tail-02':'tail tailTop C','tail-03':'tail tailBase C',
  'tail-04':'tail tailTop C','tail-05':'tail tail','tail-06':'tail tailTongue',
  'tail-07':'tail tailTongue','tail-08':'tail tail L','tail-09':'tail tailBase C','tail-10':'tail tailBase C',
  'fend-front-view':'front front C','fend-front':'front frontEar','fend-front-hole':'front frontEar',
  'fend-identify':'rear rear C','fend-rear':'rear rear C','fend-rear-hole':'rear rear C',
  'fend-chain':'chain chain L','fend-chain-hole':'chain chain L'
 }
 const [area,piece,view=side]=(targets[figure]||k).split(' ')
 const cadQuery=new URLSearchParams({from:k+'/'+p+'/'+idx,part:area,...(piece?{side:view,piece}:{})})
 const time={
  seat:6,battery:12,trim:18,lift:24,low:30,high:36,three:42,both:48,guard:54,
  two:left?93:60,stud:66,hook:73,indicator:left?105:87,reg:99,
  nose:0,rubber:0,glass:0,'tail-06':0,'tail-07':0
 }[figure]
 const motion=p==='off'&&time!==undefined
 const actions=s.body.match(/[^。]+。?/g)||[s.body]
 const format=t=>t.replace(/\d+(?:\.\d+)?\s*N[·・⋅]m/g,value=>`<strong class="pg-torque">${value}</strong>`)
   .replace(/\d+(?:本|個|か所|人|枚|組)/g,value=>`<strong class="pg-count">${value}</strong>`)
 const details=actions.map(t=>`<li>${format(t.trim())}</li>`).join('')
 const count=idx+1
 const next=count===arr.length?label(p)+'を完了':'確認して次へ'
 paint(`<article class="pg-work" data-phase="${p}">
  <div class="pg-meter">
   <div class="pg-meter-row">
    <span class="pg-phase">${label(p)}</span>
    <span class="pg-numeric"><b>${pad(count)}</b> / ${pad(arr.length)}</span>
    ${btn('switch',swap+label(other)+'手順','pg-link')}
   </div>
   <div class="pg-track" role="progressbar" aria-label="${label(p)}の工程" aria-valuetext="全${arr.length}工程の${count}工程目" aria-valuenow="${count}" aria-valuemin="0" aria-valuemax="${arr.length}">
    ${arr.map((_,i)=>`<i class="${i<idx?'past':i===idx?'now':''}"></i>`).join('')}
   </div>
  </div>
  <div class="pg-heading">
   <h2 tabindex="-1"><span class="pg-sr">${label(p)} ${count}工程目　</span>${s.title}</h2>
   <p>${crosshair}<span>${s.loc}</span></p>
  </div>
  <div class="pg-media">
   ${btn('zoom',`<img src="fig/${s.img}" width="900" height="620" alt="${s.loc}の模式図"><span>${icon('zoom')}</span>`,'pg-figure','aria-label="模式図を拡大"')}
   <div class="pg-media-buttons">
    ${btn('zoom',icon('zoom')+'拡大','pg-link')}
    <a class="pg-link" href="cad.html?${cadQuery}">${cube}分解図</a>
    ${motion?btn('motion',icon('play')+'動画','pg-link',`data-time="${time}" aria-label="該当箇所の動画を再生"`):''}
   </div>
  </div>
  <div class="pg-copy">
   <ol class="pg-actions">${details}</ol>
   ${s.note?`<div class="pg-notice">${warning}<p>${s.note}</p></div>`:''}
   ${s.check?`<div class="pg-check"><span>${icon('check')}</span><p><b>完了の目安</b>${s.check}</p></div>`:''}
  </div>
  <div class="pg-dock">
   ${btn(idx?'prev':'home',arrow+(idx?'前へ':'部位選択'),'second')}
   ${btn('next',next+(count===arr.length?icon('check'):arrow),'primary')}
  </div>
 </article>
 <div class="pg-extra">
  <small>${s.ref}　／　固定位置は整備書と実車で照合</small>
  <div><small>${mem?'この端末に進捗を保存':'保存はこの画面のみ'}</small>${btn('reset',icon('rotate')+'最初から','pg-link')}</div>
 </div>`)
}
function clipFor(k){
 if(['screen','nose','tail'].includes(k))return k
 if(['tail-06.png','tail-07.png'].includes(k))return 'tail'
 if(['nose.png','rubber.png'].includes(k))return 'nose'
 if(k==='glass.png')return 'screen'
 return 'side'
}
function watch(t,k){
 let key=clipFor(k)
 if(key!=='side'){
 const title={nose:'フロントを前へ抜く',screen:'スクリーンを外す',tail:'テール側面のツメを外す'}[key]
 popup(title,'<div class="pad"><video id="movie" controls playsinline loop src="'+key+'.mp4"></video><p class="help">動きの模式図。ねじと配線は整備書と実車で確認。</p></div>')
 $('movie').play().catch(()=>{});return
 }

 popup('サイド・アンダーの取り外し','<div class="pad"><video id="movie" controls playsinline preload="metadata" src="side-guide.mp4" poster="video-poster.webp"></video><div class="chapters">'+[[0,'準備'],[18,'内板'],[42,'固定ねじ'],[66,'3Dの動き'],[99,'左の配線']].map(([n,s])=>btn('seek',s,'','data-n="'+n+'"')).join('')+'</div><a href="side-guide.mp4" download="Daytona675R-side.mp4">動画を保存</a><p class="help">無音・字幕付き。3Dは右側の動きを誇張した模式図。実際の移動量や配線の長さは現車で確認。</p></div>')
 const v=$('movie');if(t)v.currentTime=t;v.play().catch(()=>{})
}
const torques=[['スクリーン','1'],['コックピット内板・サイド上縁','3'],['アンダー左右の連結','3'],['フロントカウル後端','3'],['前ウインカー固定','3'],['テール上・左右・下パネル','3'],['リアハガー','4'],['サイドとフレームの固定','5'],['フロントフェンダー','6'],['ミラー・後ろのウインカーステー','8'],['乗車席・純正プロテクター','9'],['チェーンガード','9']]
function torque(){
 popup('締め付けトルク','<div class="pad"><p>2014年式 675R・純正固定具用。樹脂リベット、社外スライダーには適用しない。</p><table><tr><th>取り付け箇所</th><th>N·m</th></tr>'+torques.map(t=>'<tr><td>'+t[0]+'</td><td>'+t[1]+'</td></tr>').join('')+'</table><p class="help">整備書 12.11、13.2、16章、17.29 ／ 日本語取説 94。整備書と実車で固定箇所を照合。</p></div>')
}
function sources(){
 popup('対象車と参照資料',`<div class="pad"><h3>Triumph Daytona 675R ／ 2014</h3><p>ステアリングヘッドの刻印または左側プレートで、VINの末尾6桁が564948以降か確認。純正の公道仕様が対象。転倒で変形したステー、社外品、レース外装は実車と製品の説明書を優先。</p><h3>図の読み方</h3><p>図は自作モデルによる位置の目安。本文の番号は参照先の整備書に対応。左右は乗車姿勢で判断。3Dは図を基にした概略で、寸法や固定具の位置、配線は再現していない。</p><h3>参照した資料</h3><h3>整備書 3856909 ／ 2012年11月</h3>第16章はPDFの592ページから。サイドは617〜620、フロントは621〜623、テールは612〜614ページ。<h3>日本語取扱説明書 3854145-JP ／ 2014年9月</h3>22、60〜61、91〜94、128ページ。右のみの手順は内板を残す。左右を外す本ガイドは整備書の順に統一。<a target="_blank" rel="noopener" href="https://static.nhtsa.gov/odi/tsbs/2013/MC-10192909-9999.pdf#page=16">Triumph Technical News 146 ／ 項目7</a>VIN 601623以降のテール前側ステー。<a target="_blank" rel="noopener" href="https://triumphparts.englemotors.com/us/catalog/assembly/8562?catalogue=Speedmaster&amp;year=2014">純正部品図 ／ Side Fairings</a>図13はねじ式リベット T3701170、左右計8個。<p class="help">SKJSHR Pit Guide は非公式ガイド。ねじの頭や接続部が図と違う場合は中断し、販売店に照会。</p></div>`)
}
document.addEventListener('click',e=>{
 let b=e.target.closest('[data-act]');if(!b)return
 const d=b.dataset
 switch(d.act){
 case 'choose':case 'all':select(d.key||'all');bike?.moveView(({chain:'left',trim:'top',rad:'face',screen:'spin',rear:'left'})[part.key]||'spin');if(innerWidth<=760)$('viewer').scrollIntoView({block:'start'});break
 case 'home':location.hash='home';break
 case 'close':closeModal();break
 case 'zoom':popup(part[phase][idx].loc,'<div class="scroll"><img src="fig/'+part[phase][idx].img+'" alt="拡大図"></div><div class="tight">'+btn('bigger','2倍に拡大','link')+'</div>',true);break
 case 'bigger':b.textContent=sheet.querySelector('.scroll').classList.toggle('big')?'全体を表示':'2倍に拡大';break
 case 'source':sources();break
 case 'torque':torque();break
 case 'video':watch(0,part.key);break
 case 'motion':watch(Number(d.time)||0,part[phase][idx].img);break
 case 'seek':$('movie').currentTime=+d.n;$('movie').play().catch(()=>{});break
 case 'outline':outline();break
 case 'start':intro('off');break
 case 'restore':intro('on');break
 case 'switch':intro(phase==='off'?'on':'off');break
 case 'go':jump(d.p||phase,0,!$('work').hidden);break
 case 'resume':jump(state[part.key].p,state[part.key].i);break
 case 'jump':jump(d.p,+d.n,!$('work').hidden);break
 case 'prev':case 'next':jump(phase,idx+(d.act==='next'?1:-1),true);break
 case 'reset':popup('この手順を最初に戻す','<div class="pad"><p>'+part.name+'の'+label(phase)+'の進捗を最初の工程に戻す。</p>'+btn('go','最初に戻す','primary full')+'</div>');break
 }
})
window.addEventListener('hashchange',route)
fetch('parts.json').then(r=>r.json()).then(p=>{parts=p;lastView=new URLSearchParams(location.search).get('guide')||state.last||'side';route();initBike().catch(()=>{$('viewer').classList.add('offline');$('toggleShell').hidden=true;document.querySelector('.status').textContent='静止画 / 再読込で再試行'})}).catch(()=>{$('focus').textContent='手順を読み込めなかった。通信状態を確認して再読み込み。'})
