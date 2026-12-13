'use strict'
const {check,closest,register}=window.traceGeometry
const find=id=>document.getElementById(id)
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
const modes=[...document.querySelectorAll('[data-key]')]
const empty=()=>({outline:[],bores:[],crease:[]})
const historyBack=[],historyNext=[]
let lines=empty(),image=null,tool='bores',index=-1,view=new DOMMatrix()
let gesture=null,pan=false,dirty=false

const point=(x,y,m=view)=>new DOMPoint(x,y).matrixTransform(m)
function local(e){
 const p=point(e.offsetX,e.offsetY,view.inverse())
 return [Math.round(p.x),Math.round(p.y)]
}
function draft(){
 return {part:find('part').value.trim(),view:find('direction').value.trim(),
  size:[image.naturalWidth,image.naturalHeight],...lines}
}
function paint(){
 const dpr=window.devicePixelRatio
 ctx.resetTransform()
 ctx.clearRect(0,0,canvas.width,canvas.height)
 if(!image)return
 ctx.setTransform(new DOMMatrix().scale(dpr).multiply(view))
 ctx.drawImage(image,0,0)
 ctx.setTransform(dpr,0,0,dpr,0,0)
 const project=([x,y])=>point(x,y)
 for(const button of modes){
  const k=button.dataset.key,points=lines[k].map(project)
  if(!points.length)continue
  const color=getComputedStyle(button).getPropertyValue('--accent').trim()
  ctx.beginPath()
  for(const p of points)ctx.lineTo(p.x,p.y)
  if(k==='outline')ctx.closePath()
  if(k==='bores')ctx.setLineDash([6,5])
  ctx.strokeStyle='#000a';ctx.lineWidth=4;ctx.stroke()
  ctx.strokeStyle=color;ctx.lineWidth=1.75;ctx.stroke()
  ctx.setLineDash([])
  if(k!=='bores'&&find('lines').getAttribute('aria-pressed')==='true')continue
  points.forEach((p,i)=>{
   const selected=k===tool&&i===index
   ctx.beginPath();ctx.arc(p.x,p.y,k==='bores'?9:selected?6:k===tool?4:2.5,0,Math.PI*2)
   ctx.strokeStyle=selected?'white':'#08090b';ctx.lineWidth=2
   if(k==='bores'){
    ctx.font='bold 14px sans-serif'
    ctx.strokeText(String(i+1),p.x+12,p.y-10)
    ctx.fillStyle='white';ctx.fillText(String(i+1),p.x+12,p.y-10)
    ctx.moveTo(p.x-14,p.y);ctx.lineTo(p.x+14,p.y)
    ctx.moveTo(p.x,p.y-14);ctx.lineTo(p.x,p.y+14)
    ctx.lineWidth=4;ctx.stroke();ctx.lineWidth=2;ctx.strokeStyle=selected?'white':color
   }else{ctx.fillStyle=color;ctx.fill()}
   ctx.stroke()
  })
 }
}
function refresh(){
 find('load').disabled=!image
 find('start').hidden=!!image
 find('fit').disabled=!image
 find('undo').disabled=!historyBack.length
 find('redo').disabled=!historyNext.length
 find('remove').disabled=index<0
 find('level').disabled=lines.bores.length!==2||Math.hypot(...lines.bores[0].map((v,i)=>v-lines.bores[1][i]))<1
 for(const b of modes)b.setAttribute('aria-pressed',String(b.dataset.key===tool))
 const errors=image?check(draft()):['写真を選択してください']
 find('save').disabled=errors.length>0
 find('status').textContent=errors[0]||('取付穴 '+lines.bores.length+'　外周 '+lines.outline.length+'　折れ線 '+lines.crease.length+' 点')
 paint()
}
function fit(horizontal=false){
 if(!image)return refresh()
 const w=canvas.clientWidth,h=canvas.clientHeight
 const [a,b]=draft().size
 let spin=new DOMMatrix()
 if(horizontal){
  const map=register(lines.bores,[[0,0],[1,0]])
  const [x,y]=map([0,0]),[u,v]=map([1,0])
  spin.rotateSelf(Math.atan2(v-y,u-x)*180/Math.PI)
 }
 const width=Math.abs(a*spin.a)+Math.abs(b*spin.c)
 const height=Math.abs(a*spin.b)+Math.abs(b*spin.d)
 view=new DOMMatrix().translate(w/2,h/2).scale(.95*Math.min(w/width,h/height)).multiply(spin).translate(-a/2,-b/2)
 refresh()
}
new ResizeObserver(()=>{
 canvas.width=Math.round(canvas.clientWidth*devicePixelRatio)
 canvas.height=Math.round(canvas.clientHeight*devicePixelRatio)
 fit()
}).observe(find('view'))
function snapshot(){
 historyBack.push(structuredClone(lines))
 if(historyBack.length>200)historyBack.shift()
 historyNext.length=0
 dirty=true
}
function restore(from,to){
 if(!from.length)return
 to.push(lines)
 lines=from.pop();index=-1;dirty=true;refresh()
}
function reset(data){
 lines=data;index=-1;gesture=null;dirty=false
 historyBack.length=historyNext.length=0
 fit()
}
const canReplace=()=>!dirty||confirm('保存していない編集を破棄しますか？')
find('photo').onchange=async e=>{
 const file=e.target.files[0];e.target.value=''
 if(!file||!canReplace())return
 const img=new Image()
 img.src=URL.createObjectURL(file)
 try{
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error()
  await img.decode()
  image=img
  find('part').value=find('direction').value=''
  reset(empty())
 }catch{find('status').textContent='JPEG、PNG、WebP を確認してください'}
 finally{URL.revokeObjectURL(img.src)}
}
find('load').onchange=async e=>{
 const file=e.target.files[0];e.target.value=''
 if(!file||!canReplace())return
 try{
  const data=JSON.parse(await file.text())
  const errors=check(data)
  if(errors.length)throw Error(errors[0])
  if(data.size.some((v,i)=>v!==draft().size[i]))throw Error('写真と点列の解像度が異なります')
  find('part').value=data.part
  find('direction').value=typeof data.view==='string'?data.view:''
  reset({bores:data.bores,outline:data.outline,crease:data.crease})
 }catch(e){find('status').textContent=e instanceof SyntaxError?'JSONを確認してください':e.message}
}
for(const b of modes)b.onclick=()=>{tool=b.dataset.key;index=-1;refresh()}
for(const id of ['part','direction'])find(id).oninput=()=>{dirty=true;refresh()}
find('lines').onclick=()=>{
 const el=find('lines')
 el.setAttribute('aria-pressed',String(el.getAttribute('aria-pressed')!=='true'))
 paint()
}
find('fit').onclick=()=>fit()
find('level').onclick=()=>fit(true)
find('undo').onclick=()=>restore(historyBack,historyNext)
find('redo').onclick=()=>restore(historyNext,historyBack)
find('remove').onclick=()=>{
 if(index<0)return
 snapshot();lines[tool].splice(index,1);index=-1;refresh()
}
find('save').onclick=()=>{
 const data=draft()
 if(check(data).length)return
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}))
 a.download=data.part.replace(/[^a-z0-9_-]/gi,'_')+'-trace.json'
 a.click();dirty=false
 setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function within([x,y]){return x>=0&&y>=0&&x<image.naturalWidth&&y<image.naturalHeight}
canvas.onpointerdown=e=>{
 if(!image||!e.isPrimary||e.button>1)return
 canvas.focus({preventScroll:true})
 canvas.setPointerCapture(e.pointerId)
 if(pan||e.button===1){gesture={pan:true,x:e.offsetX,y:e.offsetY,view};return}
 const p=local(e)
 const path=lines[tool]
 let dist=11;index=-1
 path.forEach(([x,y],i)=>{
  const q=point(x,y),d=Math.hypot(q.x-e.offsetX,q.y-e.offsetY)
  if(d<dist){index=i;dist=d}
 })
 if(index>=0)gesture={moved:false}
 else if(within(p)&&(tool!=='bores'||path.length<2)){
  snapshot();index=e.shiftKey?closest(path,p,tool==='outline'):path.length
  path.splice(index,0,p);gesture={moved:true}
 }
 refresh()
}
canvas.onpointermove=e=>{
 if(!image||!e.isPrimary)return
 const p=local(e)
 find('xy').textContent=within(p)?p.join(', ')+' px':''
 if(!gesture)return
 if(gesture.pan){
  view=new DOMMatrix().translate(e.offsetX-gesture.x,e.offsetY-gesture.y).multiply(gesture.view)
  paint()
 }else if(index>=0&&within(p)){
  if(!gesture.moved)snapshot()
  gesture.moved=true;lines[tool][index]=p;paint()
 }
}
canvas.onlostpointercapture=()=>{gesture=null;refresh()}
canvas.onwheel=e=>{
 if(!image)return
 e.preventDefault()
 const z=Math.exp(Math.max(-.45,Math.min(.45,-e.deltaY*.002)))
 const scale=Math.hypot(view.a,view.b)*z
 if(scale<.01||scale>100)return
 view=new DOMMatrix().translate(e.offsetX,e.offsetY).scale(z).translate(-e.offsetX,-e.offsetY).multiply(view)
 paint()
}
window.addEventListener('keydown',e=>{
 if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||gesture)return
 if(e.code==='Space'&&!(e.target instanceof HTMLButtonElement)){pan=true;e.preventDefault()}
 if(e.key==='Delete')find('remove').click()
 if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){e.preventDefault();find(e.shiftKey?'redo':'undo').click()}
})
window.addEventListener('keyup',e=>{if(e.code==='Space')pan=false})
window.addEventListener('blur',()=>{pan=false})
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}})
refresh()
