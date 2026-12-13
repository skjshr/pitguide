import * as T from 'three'
import type {Model} from './model'

/** Large reflection cards and narrow suspended strips. These are convolved
 * once into the environment, never submitted with the bike on each frame. */
export function reflectionCards(room:T.Scene){
 const screen=new T.PlaneGeometry()
 function card(x:number,y:number,z:number,w:number,h:number,color:number,power:number,roll=0){
  const material=new T.MeshBasicMaterial({color,side:T.DoubleSide,toneMapped:false})
  material.color.multiplyScalar(power)
  const panel=new T.Mesh(screen,material)
  panel.position.set(x,y,z)
  panel.lookAt(0,0,0)
  panel.rotateZ(roll)
  panel.scale.set(w,h,1)
  room.add(panel)
 }
 card(-.65,3.55,.8,5.8,1.05,0xfff9e8,3.2,.28)
 for(const s of [1,-1]){
  card(.22,1.82,3.72*s,6.8,.35,0xf5faff,4.2,.09*s)
  card(1,.04,3.49*s,6.2,.19,0x0d1013,.08,.09*s)
  card(-2.4,.66,1.7*s,.26,2.1,0xe7f2ff,3.5)
  for(let j=0;j<4;j++){
   card(3.35,1.1,(.7+.61*j)*s,.38,1.94,0xfff6eb,j===0?2.8:1.6,.04*s)
  }
 }
}

/** Size the actual WebGL drawing buffer, including the cost of multisampling.
 * Keep explicit capture resolutions independent from the interactive budget. */
export function drawingScale(width:number,height:number,samples:number,moving=false){
 const mobile=matchMedia('(pointer: coarse)').matches || width<610
 const native=window.devicePixelRatio||1
 // At rest, downsample diagonal lettering and highlights as well as polygon
 // silhouettes. Limit fill rate in motion and restore the still once settled.
 const pixels=moving?(mobile?680_000:1_800_000):(mobile?2_250_000:5_500_000)
 const desired=moving?Math.min(mobile?2.25:1.5,Math.max(1.25,native)):Math.max(native*4/3,samples>1?2:2.4)
 return Math.min(desired,Math.sqrt(pixels/(width*height)),4096/Math.max(width,height))
}

/** A single tight key-light frustum. Only the assembled machine casts
 * shadows. Transparent cutaways must not leave silhouettes on the target. */
export function studioLight(renderer:T.WebGLRenderer,scene:T.Scene,model:Model){
 renderer.toneMapping=T.NeutralToneMapping
 renderer.toneMappingExposure=.95
 const key=new T.DirectionalLight(0xfff4e6,1.68)
 key.target.position.set(685,110,0)
 key.position.set(1690,2550,1300)
 const rim=new T.DirectionalLight(0xdbe9ff,1.02)
 rim.position.set(-4,2,-5)
 scene.add(key,key.target,rim,new T.HemisphereLight(0xf6fcff,0xddd1c6,1.06))
 const small=matchMedia('(pointer: coarse)').matches
 const size=Math.min(renderer.capabilities.maxTextureSize,small?1024:2048)
 key.castShadow=false
 key.shadow.mapSize.set(size,size)
 const c=key.shadow.camera
 Object.assign(c,{left:-1240,right:1240,top:1190,bottom:-1190,near:1400,far:4500})
 c.updateProjectionMatrix()
 key.shadow.normalBias=1.15
 key.shadow.bias=-.00022
 key.shadow.radius=2
 renderer.shadowMap.type=T.PCFSoftShadowMap
 renderer.shadowMap.autoUpdate=false
 for(const {mesh,group} of model.pieces){
  mesh.traverse(o=>{
   if(!(o instanceof T.Mesh)||o.material.transparent)return
   o.castShadow=group!=='hole'&&group!=='fastener'
   o.receiveShadow=true
  })
 }
 let lit=false
 return (active:boolean)=>{
  if(active===lit)return
  renderer.shadowMap.enabled=lit=active
  renderer.shadowMap.needsUpdate=active
  key.castShadow=active
 }
}
