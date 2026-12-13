const $=id=>document.getElementById(id)
const sourceStep=new URLSearchParams(location.search).get('from')||''
let sel=0,items,parts,viewer,mode='bike'
const info={hooks:'上端の前後2か所。スタッドを外してから車体後方へ。フックの断面と掛かり量は推定。',stud:'裏のスタッドはフレームのゴム受けに入る。手前へ引きすぎず、上端を支える。',frameBolts:'部品図23番はT3330726、M6×12が左右合計4本。頭部と穴径、軸の向きは参考形状。',rivet:'純正ねじ式 T3701170。片側4個、左右合計8個。中央が空回りしたら工具でこじらない。',reg:'レギュレーターは左の内側。ウインカー固定ねじが取付金具を兼ねる。',plug:'左カウルの裏側。青緑の2個がカプラー。単体表示ではレギュレーターと一緒に内側から表示。配線・ロックの形状は省略。',tailTongue:'後端、中央、前端の順に外す。左側はロックワイヤーの接続も確認。',upper:'下側のパネルとつないだまま取り外す。実車の固定位置は図で照合。',lower:'底面の左右連結は計2本。上側と分割せずに車体から取り外す。',screen:'先に左右ミラーを外す。穴の位置と風防の曲率は推定。',noseWing:'ライトごと2人で前方へ。分解図では造形の都合で左右に分けてある。'}
function choose(n,turn=false){
 sel=n;let o=items[n],same=items.filter(a=>a.g===o.g)
 $('group').value=o.g
 const map={L:'左側',R:'右側',C:'中央'}
 $('where').replaceChildren(...[...new Set(same.map(a=>a.side))].map(k=>new Option(map[k],k)));$('where').value=o.side
 $('piece').replaceChildren(...same.filter(a=>a.side===o.side).map(a=>new Option(a.name,a.idx)));$('piece').value=n
 $('caption').textContent=map[o.side]+' · '+o.name;$('figure').src='fig/'+o.img+'.png'
 const group=parts.find(a=>a.key===o.g)
 $('detail').textContent=info[o.id]||group.advice
 $('how').href='./?guide='+o.g
 $('note').textContent=map[o.side]+'　/　'+o.name+'　·　参考CAD'

 $('count').textContent=String(n+1).padStart(2,'0')+' / '+items.length
 viewer.select(n,turn)
 const query=new URLSearchParams({part:o.g,side:o.side,piece:o.id})
 const [key,phase,index]=sourceStep.split('/')
 const origin=parts.find(p=>p.key===key)
 if(origin&&['on','off'].includes(phase)&&/^\d+$/.test(index)&&origin[phase][Number(index)]){
   query.set('from',sourceStep)
   const back=document.querySelector('header nav a')
   back.href='./#'+sourceStep
   back.textContent='工程に戻る'
 }
 history.replaceState(null,'','?'+query)
}
function start(){
 $('group').replaceChildren(...parts.filter(p=>items.some(i=>i.g===p.key)).map(p=>new Option(p.name,p.key)))
 $('group').onchange=()=>choose(items.find(a=>a.g===$('group').value).idx,true)
 $('where').onchange=()=>{let a=items.filter(x=>x.side===$('where').value&&x.g===$('group').value);choose((a.find(x=>x.id===items[sel].id)||a[0]).idx,true)}
 $('piece').onchange=()=>choose(+$('piece').value,true)

 document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
  mode=b.dataset.mode
  document.querySelectorAll('[data-mode]').forEach(x=>x.setAttribute('aria-pressed',x===b))
  viewer.mode(mode)
  $('distance').disabled=$('only').disabled=$('run').disabled=mode==='solo'
  if(mode==='solo')viewer.gap(0)
 })
 $('only').onchange=()=>viewer.focus($('only').checked)
 $('distance').oninput=()=>viewer.gap(+$('distance').value/100)
 $('run').onclick=()=>{
   if(+$('distance').value===100){viewer.gap(0);return}
   $('run').textContent='Ⅱ 停止';viewer.play()
 }
 const q=new URLSearchParams(location.search)
 const possible=items.filter(x=>x.g===q.get('part')&&(!q.has('side')||x.side===q.get('side')))
 const match=possible.find(x=>x.id===q.get('piece'))||possible[0]||items.find(x=>x.id===q.get('piece'))||items[0]
 choose(match.index,true)
 if(['plug','reg','hooks','tailTongue','stud','rivet'].includes(match.id))document.querySelector('[data-mode="solo"]').click()
}
function pop(title,body){$('heading').textContent=title;$('message').innerHTML=body;$('dialog').showModal()}
$('shut').onclick=()=>$('dialog').close()
$('diagram').onclick=$('big').onclick=()=>{pop($('caption').textContent,'<img alt="部位の模式図" src="'+$('figure').src+'"><button id="bigger">拡大・縮小</button>');$('bigger').onclick=()=>$('message').querySelector('img').classList.toggle('large')}
const limits='<p>純正図を元に作図した参考CAD。側面の縮尺は取説149ページの軸間距離1,375 mmを基準に調整。外装の奥行き・板厚・穴位置・裏のツメ形状は推定。左右は一部を鏡像化。配線、全固定具、取付金具、干渉や公差は未再現。</p><p>分解は位置の把握用。実車での移動方向と量は整備書と実車を優先。加工や部品製作には使わない。</p>'
$('info').onclick=()=>pop('精度と出典',limits+'<p>49グループ・76ソリッド。車体付き・外装のみでは選択部を朱色に強調。単体表示の色は識別用。ミラーはアーチと連動し、車体やミラーはSTEPに含まない。ドラッグで回転。部品をタップすると関連する模式図を表示。</p><p>Triumph 整備書 3856909 第16・17章、取説 3854145-JP 16–17、91–94、149ページを参照。</p><a href="https://triumphparts.englemotors.com/us/catalog/assembly/8562?catalogue=Speedmaster&amp;year=2014" target="_blank" rel="noopener">純正部品図とねじの規格</a><a href="https://www.reddit.com/r/Triumph/comments/rpou3b/" target="_blank" rel="noopener">樹脂リベットについてのオーナーの経験談</a>')
$('save').onclick=()=>pop('STEP形式・参考モデル',limits+'<a class="primary" download href="cad/Daytona675R-reference.zip">STEPをダウンロード（ZIP）</a>')

Promise.all([Pit.studio($('stage'),{
  cad:true,pick:o=>choose(o.index),gap:f=>{
   $('distance').value=Math.round(f*100);$('amount').textContent=$('distance').value+'%'
  }, stopped:()=>{$('run').textContent=+$('distance').value===100?'組み戻す':'▶ 分解'}
 }),fetch('parts.json').then(r=>r.json())]).then(([v,p])=>{
 viewer=v;items=v.shell;items.forEach(o=>o.idx=o.index);parts=p;start()
}).catch(e=>{$('note').textContent='3Dを再読込して確認';console.error(e)})
