/*!
The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
import * as T from 'three'
import { software } from './software.js'
import { mountControls, animatePress } from './controls.js'

const {sin, cos, PI, abs, max, min} = Math
const clamp = T.MathUtils.clamp
const base = new URL('.', document.currentScript.src)
const fetchFile = async (p, json=false) => {
  const r = await fetch(new URL(p,base))
  if(!r.ok) throw Error(p)
  if(json) return r.json()
  if(p.endsWith('chassis.bin')) return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return r.arrayBuffer()
}
const white=0xeceef2, carbon=0x282f39, steel=0xb8c4d0, red=0xe32323
const palette={upper:white,lower:carbon,belly:0x1c232b,lip:red,vent:0x1a1e25,flange:0x353d45,
  frameBolts:steel,blinker:0x151921,indicatorLens:0xff9a26,reg:0x768290,plug:0x119989,
  radUpper:carbon,radLower:carbon,rivet:0x242930,noseWing:white,arch:white,lens:0x425660,
  screen:0x5a7282,trim:carbon,tail:white,tailTop:white,tailBase:0x23282d,front:carbon,
  frontEar:carbon,rear:carbon,chain:0x25282b}
const hidden=new Set(['hooks','stud','tailTongue'])
const order=['base','archR','archL']
const views={right:[0,0],left:[PI,0],spin:[.43,.14],face:[PI/2,0],rear:[-PI/2,0],top:[0,1.5707],bottom:[0,-1.5707]}
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
const rgb=n=>[n>>16&255,n>>8&255,n&255]
// Accumulate only neighboring normals on the same side of a crease.
function smooth(geo) {
  const p=geo.attributes.position.array
  geo.computeVertexNormals()
  const n=geo.attributes.normal.array,src=n.slice(),index=new Map(),prev=new Int32Array(n.length/3)
  for(let i=0;i<p.length;i+=3){
    const key=(Math.round(p[i]*20)*32768+Math.round(p[i+1]*20))*32768+Math.round(p[i+2]*20)
    prev[i/3]=index.get(key)??-1; index.set(key,i)
  }
  for(const first of index.values()){
    for(let a=first;a>=0;a=prev[a/3]){
      let x=0,y=0,z=0
      for(let b=first;b>=0;b=prev[b/3]){
        const dot=src[a]*src[b]+src[a+1]*src[b+1]+src[a+2]*src[b+2]
        if(abs(dot)<.76) continue
        const sign=dot>0?1:-1
        x+=src[b]*sign;y+=src[b+1]*sign;z+=src[b+2]*sign
      }
      const d=Math.sqrt(x*x+y*y+z*z)||1
      n[a]=x/d;n[a+1]=y/d;n[a+2]=z/d
    }
  }
  return geo
}
function geometry(points, colors){
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(points,3))
  geo.setAttribute('color',new T.BufferAttribute(colors,3,true))
  geo.computeBoundingBox()
  return smooth(geo)
}
function partMesh(o,buffer,offset){
  const v=new Int16Array(buffer,offset,o.n*3),f=new Uint16Array(buffer,offset+o.n*6,o.t*3)
  const p=new Float32Array(f.length*3),c=new Uint8Array(p.length),color=rgb(palette[o.id]??0xffac25)
  for(let i=0;i<f.length;i++){
    const j=f[i]*3
    p[3*i]=v[j]/20;p[3*i+1]=-v[j+1]/20;p[3*i+2]=v[j+2]/20
    c.set(color,i*3)
  }
  return geometry(p,c)
}
function frameMeshes(data) {
  const view=new DataView(data)
  let at=0,objects=[]
  for(const name of order) {
    const n=view.getUint32(at,true);at+=4
    const raw=new Int16Array(data,at,n*9);at+=18*n
    const col=new Uint8Array(data,at,n*3);at+=3*n
    // CLusters are generated in order by tools/media/chassis.py.
    const segments=name==='base'&&n===107924?[
      [0,96440,'base'],[96440,100356,'tailBaseC'],[100356,104292,'noseWingR'],
      [104292,105084,'base'],[105084,106320,'noseWingR'],[106320,107556,'noseWingL'],[107556,n,'base']
    ]:[[0,n,name]]
    for(const [a,b,key] of segments){
      const p=Float32Array.from(raw.subarray(a*9,b*9),(v,i)=>v*(i%3===1?-.05:.05))
      const c=new Uint8Array(p.length)
      for(let i=a;i<b;i++)for(let j=0;j<3;j++)c.set(col.subarray(i*3,i*3+3),(i-a)*9+j*3)
      objects.push({geo:geometry(p,c),key})
    }
  }
  return objects
}
function paintTexture() {
  const canvas=document.createElement('canvas')
  canvas.width=2048; canvas.height=1024
  const ctx=canvas.getContext('2d')
  ctx.scale(2048/1320,1024/760)
  function word(s,x,y,size,tilt,color,w){
    ctx.save();ctx.translate(x,y);ctx.rotate(tilt);ctx.fillStyle=color
    ctx.font='italic 900 '+size+'px Arial,sans-serif'
    ctx.fillText(s,0,0,w);ctx.restore()
  }
  word('TRIUMPH',667,187,24,-.13,'#10171f',109)
  word('DAYTONA',808,390,21,-.22,'#181b20',99)
  word('675',909,367,18,-.22,'#181b20',31)
  word('R',940,360,21,-.22,'#dc151e',17)
  word('675',229,149,15,.12,'#20262c',27)
  word('R',257,153,17,.12,'#e61622',17)
  ctx.beginPath();ctx.moveTo(639,591);ctx.lineTo(910,614);ctx.lineTo(912,621);ctx.lineTo(692,603)
  ctx.fillStyle='#d92121';ctx.fill()
  const t=new T.CanvasTexture(canvas); t.anisotropy=4
  return t
}
// Studio light strips, a matte rubber response and woven composite panels.
const vertexShader=`
attribute vec3 color;
varying vec3 N,C,P;
void main(){
  N=normalMatrix*normal;C=color;P=position;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const fragmentShader=`
uniform sampler2D ink;
uniform float chosen,kind,base,ghost;
varying vec3 N,C,P;
float panel(vec3 r, vec3 light,float w,float h) {
  vec3 f=normalize(light), u=normalize(cross(f,vec3(0,1,0))),v=cross(u,f);
  float z=max(.01,dot(r,f));
  return (1.-smoothstep(.6,1.1,abs(dot(u,r)/z)/w))*(1.-smoothstep(.5,1.3,abs(dot(v,r)/z)/h));
}
void main(){
  vec3 n=normalize(N);if(n.z<0.)n=-n;
  vec3 d=C;float l=max(d.r,max(d.g,d.b));
  float metal=step(.37,l)*(1.-step(.88,l));
  float pearl=step(.88,l)*step(.8,d.b);
  vec2 uv=vec2(P.x/1320.,1.+P.y/760.);
  vec2 u=uv;
  if(P.z<0.){
    float center=P.x<450.?252.:P.x<790.?720.:885.;
    u.x=(2.*center-P.x)/1320.;
  }
  vec4 decal=texture2D(ink,u);
  if((pearl>.5 && abs(P.z)>40.) || kind==2.) d=mix(d,decal.rgb,decal.a);
  if(kind==2.){
    vec2 c=mat2(.84,.54,-.54,.84)*vec2(P.x+.27*P.z,P.y)*.45;
    float weave=mod(floor(c.x)+floor(c.y),2.);
    d*=.95+.12*cos(6.28*mix(c.x,c.y,weave));
  }
  float sky=.5+.5*n.y;
  float key=max(0.,dot(n,normalize(vec3(-.42,.73,.56))));
  float rim=pow(1.-clamp(n.z,0.,1.),3.);
  vec3 r=reflect(vec3(0.,0.,-1.),n);
  float top=panel(r,vec3(-.65,.92,.14),1.45,.23);
  float strip=panel(r,vec3(.79,.54,-.52),.18,1.35);
  float back=panel(r,vec3(-.8,.24,-.75),.23,1.3);
  float gloss=.28+metal*.55+pearl*.34;
  if(l<.13) gloss=.105;
  vec3 light=vec3(.46,.49,.55)+vec3(.25,.25,.27)*sky+vec3(.44,.43,.41)*key;
  vec3 col=d*light;
  col+=gloss*(.39*top+.45*strip+.56*back+.18*rim)*vec3(.92,.97,1.);
  col+=gloss*.14*pow(max(0.,dot(n,normalize(vec3(-.12,.39,.91)))),42.);
  if(kind==3.)col=mix(col,vec3(.51,.71,.85)*(.45+rim+.68*top),.5);
  if(chosen>0.) col=mix(col,vec3(1.,.23,.09)*light,chosen*.52)+chosen*rim*vec3(.6,.17,.04);
  if(ghost>.5)col*=.46;
  gl_FragColor=vec4(col,1.);
}`
function webgl(canvas,gl,scene,camera,objects){
  const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true,powerPreference:'high-performance'})
  const ink=paintTexture()
  for(const o of objects){
    const kind=['lower','front','rear','trim','frontEar'].includes(o.id)?2:o.id==='screen'?3:1
    o.mesh.material=new T.ShaderMaterial({side:T.DoubleSide,vertexShader,fragmentShader,
      uniforms:{ink:{value:ink},chosen:{value:0},kind:{value:kind},base:{value:+o.frame},ghost:{value:0}}})
  }
  return (w,h)=>{
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false)
    for(const o of objects){
      o.mesh.material.uniforms.chosen.value=o.chosen
      o.mesh.material.uniforms.ghost.value=+o.ghost
    }
    renderer.render(scene,camera)
  }
}

async function loadObjects(){
  const [a,b,d]=await Promise.all([fetchFile('cad/index.json',true),fetchFile('cad/body.bin'),fetchFile('cad/chassis.bin')])
  let offset=0
  const shell=a.map((o,i)=>{
    const geo=partMesh(o,b,offset)
    offset+=(o.n+o.t)*6
    return {...o,geo,index:i,frame:false}
  })
  const chassis=frameMeshes(d).map(({geo,key})=>{
    const p=shell.find(o=>o.id+o.side===key)
    return {...(p||{g:'base',offset:[0,0,0],id:key}),geo,frame:true}
  })
  return {shell,objects:[...shell,...chassis]}
}

async function studio(canvas,api={}){
  const {shell,objects}=await loadObjects()
  const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,10,6900)
  const ray=new T.Raycaster()
  const fallback=new T.MeshBasicMaterial({side:T.DoubleSide})
  for(const o of objects){
    o.mesh=new T.Mesh(o.geo,fallback)
    o.mesh.userData.part=o;scene.add(o.mesh)
    o.bound=new T.Box3().copy(o.geo.boundingBox)
  }
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'high-performance'})
  const output=gl?webgl(canvas,gl,scene,cam,objects):software(canvas,objects,cam)
  let az=.33,el=.115,zoom=1,panX=0,panY=0,mode='bike',separate=0,focused=false,
    selection=shell[0],angleGoal=null,emphasis=0,playing=false,was=0,busy=false,pointer=false
  let group=api.group||'side',onCAD=!!api.cad,blink=false
  const stage=canvas.closest('.studio'),guide=stage.querySelector('[data-angle]'),label=stage.querySelector('[data-reading]')
  function redraw(){
    if(!busy){busy=true;requestAnimationFrame(render)}
  }
  function render(time){
    busy=false
    const dt=min(65,time-(was||time-16));was=time
    if(!canvas.clientWidth||document.hidden)return
    let mix=reduced?1:1-Math.exp(-dt/88)
    if(playing){
      const t=clamp((time-playing)/1750,0,1)
      updateGap(.5-.5*cos(PI*t));if(t>=1){playing=false;api.stopped?.()}else redraw()
    }
    if(angleGoal){
      const delta=Math.atan2(sin(angleGoal[0]-az),cos(angleGoal[0]-az))
      az+=delta*mix;el+=(angleGoal[1]-el)*mix
      if(abs(delta)+abs(el-angleGoal[1])<.002||reduced){[az,el]=angleGoal;angleGoal=null}else redraw()
    }
    const now=blink?(onCAD?.93:.58):0
    emphasis+=(now-emphasis)*mix
    if(abs(now-emphasis)>.01)redraw()
    const w=canvas.clientWidth,h=canvas.clientHeight
    const horiz=new T.Vector3(cos(az),0,-sin(az))
    const vert=new T.Vector3(-sin(az)*sin(el),cos(el),-cos(az)*sin(el))
    const axis=new T.Vector3(sin(az)*cos(el),sin(el),cos(az)*cos(el))
    let x1=Infinity,x2=-Infinity,y1=Infinity,y2=-Infinity
    const temp=new T.Vector3()
    for(const o of objects){
      const same=o.g===group,chosen=onCAD?o.index===selection.index:same
      const connector=mode==='solo'&&['plug','reg'].includes(selection.id)
      const pair=connector&&['plug','reg'].includes(o.id)
      o.mesh.visible=mode==='solo'?(!o.frame&&(chosen||pair)):mode==='panels'?!o.frame:true
      if(!o.mesh.visible)continue
      const gap=(mode==='solo'?0:(focused&&(!same||o.side!==selection.side)?0:separate))
      if(o.mesh.visible&&hidden.has(o.id)&&gap<.055&&!(chosen&&onCAD)&&mode==='bike')o.mesh.visible=false
      if(!o.mesh.visible) continue
      const [x,y,z]=o.offset
      o.mesh.position.set(x*gap,-y*gap,z*gap)
      o.chosen=chosen&&!o.frame&&mode!=='solo'?emphasis:0
      o.ghost=mode==='bike'&&o.g==='base'&&separate>.12
      if(mode==='bike'&&o.g==='base'){
        // Use actual extremities rather than the empty corners of a chassis box.
        const xyz=o.geo.attributes.position.array
        for(let i=0;i<xyz.length;i+=15){
          temp.fromArray(xyz,i)
          const a=temp.dot(horiz),b=temp.dot(vert)
          x1=min(x1,a);x2=max(x2,a);y1=min(y1,b);y2=max(y2,b)
        }
      }else{
        const {min:lo,max:hi}=o.bound
        for(let k=0;k<8;k++){
          temp.set(k&1?lo.x:hi.x,k&2?lo.y:hi.y,k&4?lo.z:hi.z).add(o.mesh.position)
          const a=temp.dot(horiz),b=temp.dot(vert)
          x1=min(x1,a);x2=max(x2,a);y1=min(y1,b);y2=max(y2,b)
        }
      }
    }
    const frame=max((x2-x1)/w,(y2-y1)/h,.02)*1.075/zoom
    const center=horiz.clone().multiplyScalar((x1+x2)/2-panX*frame).addScaledVector(vert,(y1+y2)/2+panY*frame)
    cam.up.copy(vert);cam.position.copy(center).addScaledVector(axis,3000)
    cam.lookAt(center);cam.left=-frame*w/2;cam.right=-cam.left;cam.top=frame*h/2;cam.bottom=-cam.top
    cam.updateProjectionMatrix();cam.updateMatrixWorld();scene.updateMatrixWorld()
    const ratio=min(pointer?1.4:2.6,max(1.45,devicePixelRatio),1900/w,1550/h)
    output(Math.round(w*ratio),Math.round(h*ratio))
    const names=['右側','右前方','正面','左前方','左側','左後方','後方','右後方']
    guide.textContent=mode==='solo'&&['plug','reg'].includes(selection.id)?(cos(az)>0?'内側':'外側'):abs(el)>1.36?(el>0?'上面':'下面'):names[(Math.round(az*4/PI)%8+8)%8]
    label.textContent=String((Math.round(az*180/PI)%360+360)%360).padStart(3,'0')+'°'
    stage.style.setProperty('--yaw',az+'rad')
    stage.classList.toggle('lift',mode!=='bike'||abs(el)>.52||zoom>1.1||separate>.25)
    stage.classList.add('ready')
    if(!canvas.dataset.rendered){canvas.dataset.rendered=gl?'WebGL 2':'CPU';api.ready?.()}
  }
  const moveView=(kind)=>{
    angleGoal=Array.isArray(kind)?kind:views[kind];zoom=1;panX=panY=0
    if(reduced)[az,el]=angleGoal
    redraw()
  }
  function updateGap(value){separate=clamp(value,0,1);api.gap?.(separate);redraw()}
  function cancel(){playing=false;api.stopped?.()}
  function pick(x,y){
    const box=canvas.getBoundingClientRect()
    ray.setFromCamera({x:(x-box.left)/box.width*2-1,y:1-2*(y-box.top)/box.height},cam)
    const hit=ray.intersectObjects(objects.filter(o=>o.mesh.visible&&o.g!=='base').map(o=>o.mesh),false)[0]
    if(hit) api.pick?.(hit.object.userData.part)
  }
  const fingers=new Map()
  let start,slip=false
  function touch(){
    const [a,b]=[...fingers.values()]
    if(!a)return null
    return b?[(a[0]+b[0])/2,(a[1]+b[1])/2,Math.hypot(a[0]-b[0],a[1]-b[1])]:[...a,0]
  }
  canvas.onpointerdown=e=>{
    pointer=true;angleGoal=null;canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId,[e.clientX,e.clientY]);start=touch()
    slip=fingers.size>1
  }
  canvas.onpointermove=e=>{
    if(!fingers.has(e.pointerId))return
    fingers.set(e.pointerId,[e.clientX,e.clientY]);let t=touch(),dx=t[0]-start[0],dy=t[1]-start[1]
    if(!slip&&Math.hypot(dx,dy)<4)return
    slip=true
    if(t[2]||e.shiftKey){
      panX+=dx;panY+=dy;if(start[2])zoom=clamp(zoom*t[2]/start[2],.65,7)
    }else{az-=dx*4.8/canvas.clientWidth;el=clamp(el+dy*.009,-1.5707,1.5707)}
    start=t;redraw()
  }
  function end(e){
    if(!fingers.delete(e.pointerId))return
    if(!slip&&e.type==='pointerup')pick(e.clientX,e.clientY)
    pointer=!!fingers.size;start=touch();slip=true;redraw()
  }
  canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=end
  const mag=f=>{zoom=clamp(zoom*f,.65,7);redraw()}
  canvas.onwheel=e=>{if(e.ctrlKey||document.activeElement===canvas){e.preventDefault();mag(Math.exp(-e.deltaY*.002))}}
  canvas.ondblclick=()=>{if(zoom>1.3)moveView([az,el]);else mag(1.7)}
  canvas.onkeydown=e=>{
    if(e.key==='+'||e.key==='-')mag(e.key==='+'?1.2:.83)
    if(e.key.startsWith('Arrow')){e.preventDefault();moveView([az+({ArrowRight:.26,ArrowLeft:-.26}[e.key]||0),clamp(el+({ArrowUp:.19,ArrowDown:-.19}[e.key]||0),-1.56,1.56)])}
  }
  new ResizeObserver(redraw).observe(canvas)
  document.addEventListener('visibilitychange',redraw)
  const viewer={
    shell,moveView,mag,
    group(k,highlight=true){group=k;blink=highlight;redraw()},
    select(i,turn=true){
      selection=shell[i];group=selection.g;blink=true
      if(turn) moveView(mode==='solo'&&['plug','reg'].includes(selection.id)?[.38,.23]:selection.side==='L'?[PI-.37,.16]:selection.id==='belly'?[.25,-1.1]:[.37,.16])
      redraw()
    },
    mode(k){mode=k;zoom=1;panX=panY=0
      if(['plug','reg'].includes(selection.id))moveView(k==='solo'?[.38,.23]:[PI-.37,.16])
      redraw()},
    focus(v){focused=v;redraw()},
    gap(v){updateGap(v);cancel()},
    play(){if(playing){cancel();return}if(reduced){updateGap(1);api.stopped?.();return}playing=performance.now()-Math.acos(1-2*separate)/PI*1750;redraw()},
    reset(){updateGap(0);cancel();moveView(views.spin);redraw()},
    redraw
  }
  mountControls(stage,viewer);redraw()
  return viewer
}
animatePress()
window.Pit={studio}
