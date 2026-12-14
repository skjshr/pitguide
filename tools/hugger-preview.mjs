import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'
import {readFile,writeFile} from 'node:fs/promises'

// Pair with test/hugger-projection.py --save-cameras .local/qa/hugger/cameras.json.
// This renders only our own mesh. It never embeds or reads a reference photograph.
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const base='.local/qa/hugger/'
const {results}=JSON.parse(await readFile(base+'cameras.json','utf8'))
const cam=results.map(({rotation_matrix:r,scale_px_per_normalized_unit:scale,translation_px:origin,focal_px:f})=>({f,right:r[0],
 down:r[1],dir:r[2].map(a=>-a),scale,origin,
}))
const {outputFiles:[compiled]}=await build({stdin:{contents:`import * as T from 'three'
import {rearHugger,huggerSeats} from './src/hugger'
import {huggerFinish} from './src/hugger'
const ratio=1375/845
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
const pos=(x,h,z)=>new T.Vector3(x-420,369-h,z).multiplyScalar(ratio)
const g=rearHugger(pos)
const scene=new T.Scene()
scene.background=new T.Color(0xffffff)
const mat=huggerFinish(),weave=mat.map
const fill=new T.DirectionalLight(0xffffff,2.1)
scene.add(fill)
const cover=new T.Mesh(g,mat),receiver=huggerSeats(pos)
scene.add(cover,receiver)
scene.add(new T.HemisphereLight(0xffffff,0x9696a2,1.6))
for (const [x,y,z,p] of [[4,5,5,2.35],[-6,3,-1,2],[2,1,-4,.50]]){
 const l=new T.DirectionalLight(0xffffff,p);l.position.set(x,y,z);scene.add(l)
}
window.draw=(cam,w,h,mode)=>{
 const clay=mode===1
 cover.visible=mode!==2
 receiver.visible=!cover.visible
 const v=ratio/cam.scale
 const [u,b]=cam.origin
 const c=cam.f?new T.PerspectiveCamera(2*Math.atan(h/(2*cam.f))*180/Math.PI,w/h,1,1e4):new T.OrthographicCamera(-u*v,(w-u)*v,b*v,(b-h)*v,1,1e4)
 c.up.set(...cam.down).negate()
 const aim=new T.Vector3()
 if(cam.f)aim.addScaledVector(new T.Vector3(...cam.right),(w/2-u)*v).addScaledVector(new T.Vector3(...cam.down),(h/2-b)*v)
 c.position.set(...cam.dir).multiplyScalar(cam.f?cam.f*v:2000).add(aim);c.lookAt(aim)
 fill.position.set(...cam.dir)
 mat.color.setHex(clay?0x929399:0xffffff)
 mat.map=clay?null:weave;mat.needsUpdate=true
 renderer.setSize(w*2,h*2);renderer.render(scene,c)
 const gl=renderer.getContext()
 return [renderer.domElement.toDataURL('image/png'),gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)]
}
`,resolveDir:process.cwd(),loader:'ts'},format:'iife',bundle:true,write:false})
const b=await chromium.launch(process.env.PITGUIDE_RENDER_CHROME==='1'?{channel:'chrome'}:{})
try{
const p=await b.newPage()
await p.addScriptTag({content:compiled.text})
// Approximate front-above inspection angle of the bare support. The
// 550px square is for visual comparison only, not an additional fit.
cam.push({down:[.74,-.673,0],dir:[.673,.74,0],scale:1.51,origin:[259,96]})
const shots=[['part',470,470],['drawing',650,425],...results.slice(2).map(r=>[r.name,604,604]),['support',550,550]]
for(const [i,[name,w,h]] of shots.entries()){
 const [data,gpu]=await p.evaluate(([c,i,w,h])=>window.draw(c,w,h,i),[cam[i],name==='support'?2:name==='drawing'?1:0,w,h])
 if(!i)console.log(gpu)
 await writeFile(base+name+'.png',Buffer.from(data.split(',')[1],'base64'))
}
}finally{await b.close()}
