import * as T from 'three'
import trace from '../vehicles/daytona-675r-2014/front.json'
import {anchors,vehicle} from './catalog/vehicle'
import {skinBore} from './skin-bore'

// Pixel stations run outwards from the centreline of the frontal photograph.
// Projected h and longitudinal X are fitted to the separate right profile.
const S=vehicle.wheelbase/(vehicle.registration.front[0]-vehicle.registration.rear[0])
const H=(v:number)=>trace.datum[1]+(v-trace.datum[0])/trace.scale
const lerp=T.MathUtils.lerp
type Surface=(u:number,v:number)=>T.Vector3
function column(rows:number[][],k:number){
 const slope=(i:number)=>(rows[i+1][k]-rows[i][k])/(rows[i+1][0]-rows[i][0])
 const m=rows.map((_,i)=>{
  if(i===0)return slope(0)
  if(i===rows.length-1)return slope(i-1)
  const a=slope(i-1),b=slope(i)
  return a*b<=0?0:2*a*b/(a+b)
 })
 // Surface rows share the same station through the depth of a patch.
 let station=NaN,value=0
 return (u:number)=>{
  if(u===station)return value
  station=u
  const last=rows.length-1
  if(u>=rows[last][0])return value=rows[last][k]
  const i=Math.max(0,rows.findIndex(r=>r[0]>=u)-1)
  const a=rows[i],b=rows[i+1],d=b[0]-a[0],t=Math.max(0,(u-a[0])/d)
  return value=lerp(a[k],b[k],t*t*(3-2*t))+d*t*(1-t)*((1-t)*m[i]-t*m[i+1])
 }
}
const [brow,foot,trim,lip]=[1,2,3,4].map(k=>column(trace.face,k))
const [xBrow,xFoot,xLip]=[1,2,3].map(k=>column(trace.depthEstimate,k))
const [screenX,screenH]=[1,2].map(k=>column(trace.screen,k))
const [vTop,vBottom]=[1,2].map(k=>column(trace.intake,k))
const [pilotTop,pilotBottom]=[1,2].map(k=>column(trace.position,k))
function finish(name:string,color:number,roughness=.38,metalness=.1){
 const m=new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})
 m.name=name
 return m
}
export function mask(s:number,patterns?:Map<string,T.BufferGeometry>){
 const group=new T.Group()
 group.name='front mask '+(s>0?'right':'left')
 const at=(x:number,h:number,z:number)=>new T.Vector3(x-260,533-h,s*z).multiplyScalar(S)
 const sample=(u:number,y:number,x:number)=>at(x,H(y),u/trace.scale)
 const white=finish('pearl nose shell',0xf8f8f7,.26,.12)
 const rim=finish('lamp graphite gasket',0x191a1c,.32,.37)
 const dark=finish('lamp recess',0x0d0f11,.44,.22)
 const trimMat=finish('smoked lower lens bezel',0x393a3b,.32,.48)
 const intake=finish('ram air tunnel',0x070709,.86,.01)
 intake.envMapIntensity=.06
 const grille=finish('intake screen',0x141517,.62,.12)
 const silver=finish('silvered reflector',0xc8c7c1,.2,.82)
 const facets=finish('pressed reflector flutes',0x898b88,.18,.91)
 // Polished flutes and softer separator surfaces reflect the studio cards
 // independently of the position lamp.
 const reflectorSilver=finish('headlamp reflector | polished silver',0xb7b7b4,.135,.96)
 const reflectorFacet=finish('headlamp reflector | soft facet',0x696860,.16,.96)
 reflectorSilver.vertexColors=reflectorFacet.vertexColors=true
 const marker=finish('position lamp prism',0xcfd2d0,.24,.42)
 const glass=new T.MeshPhysicalMaterial({color:0xe4eeff,side:T.DoubleSide,roughness:.06,metalness:.03,transmission:.86,ior:1.48,transparent:true,opacity:.14,depthWrite:false})
 glass.name='clear cover'
 function patch(name:string,mat:T.Material,a:number,b:number,n:number,m:number,point:Surface,occlusion?:(u:number,t:number)=>number){
  // Preserve the independently sampled intake walls. Their signed
  // interpolation differs from a reflection after rounding to Float32.
  const independent=name==='ram-air outer tunnel wall'||name==='ram-air upper tunnel wall'
  const pattern=s<0&&!independent?patterns?.get(name):undefined
  if(pattern){
   const geo=pattern.clone()
   const p=geo.getAttribute('position'),ix=geo.getIndex()!
   for(let i=0;i<p.count;i++)p.setZ(i,-p.getZ(i))
   for(let i=0;i<ix.count;i+=3){
    const v=ix.getX(i+1);ix.setX(i+1,ix.getX(i+2));ix.setX(i+2,v)
   }
   geo.computeVertexNormals()
   const mesh=new T.Mesh(geo,mat);mesh.name=name;group.add(mesh)
   return
  }
  const count=(n+1)*(m+1),vertices=new Float32Array(count*3),faces:number[]=[],shade=occlusion?new Float32Array(count*3):null
  for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){
   const u=lerp(a,b,i/n),t=j/m,k=i*(m+1)+j,o=k*3,p=point(u,t)
   vertices[o]=p.x;vertices[o+1]=p.y;vertices[o+2]=p.z
   if(shade){const ao=occlusion!(u,t);shade[o]=ao;shade[o+1]=ao;shade[o+2]=ao}
   if(i&&j){
    if(s>0)faces.push(k-m-2,k-1,k,k-m-2,k,k-m-1)
    else faces.push(k-m-2,k,k-1,k-m-2,k-m-1,k)
   }
  }
  const geo=new T.BufferGeometry()
  if(shade)geo.setAttribute('color',new T.BufferAttribute(shade,3))
  geo.setAttribute('position',new T.BufferAttribute(vertices,3));geo.setIndex(faces);geo.computeVertexNormals()
  if(name==='nose side seam'){
   const anchor=anchors.find(a=>a.motion==='nose'&&a.side===(s>0?'R':'L'))!
   const [x,h,d]=anchor.position
   skinBore(geo,at(x,h,Math.abs(d)),3.35)
  }
  if(s>0&&!independent)patterns?.set(name,geo)
  const mesh=new T.Mesh(geo,mat);mesh.name=name;group.add(mesh)
 }
 function bead(name:string,material:T.Material,radius:number,a:number,b:number,n:number,point:(u:number)=>T.Vector3){
  const curve=new T.CatmullRomCurve3(Array.from({length:n+1},(_,i)=>point(lerp(a,b,i/n))))
  const mesh=new T.Mesh(new T.TubeGeometry(curve,n*2,radius*S,8,false),material)
  mesh.name=name;group.add(mesh)
 }
 // Split the continuous brow at both lips of the real intake. Its varying
 // cross-section leaves a solid painted tongue between the two reflectors.
 function outer(u:number,h:number){
  const z=u/trace.scale,top=screenH(z)
  const v=T.MathUtils.clamp((h-top)/Math.max(1,H(brow(u))-top),0,1)
  const noseBulge=(6+10*Math.exp(-((z-87)**2)/670))*(1-T.MathUtils.smoothstep(z,109,129))
  const ridge=4.6*Math.exp(-((u-(140+107*v))**2)/1100)*Math.sin(Math.PI*v)
  return at(lerp(screenX(z),xBrow(u),v)+noseBulge*Math.sin(Math.PI*v)+ridge,h,z)
 }
 patch('painted brow',white,124,372,124,30,(u,t)=>outer(u,lerp(screenH(u/trace.scale),H(brow(u)),t)))
 patch('upper inlet lip',white,0,124,62,8,(u,t)=>outer(u,lerp(screenH(u/trace.scale),H(vTop(u)),t)))
 patch('central painted nose',white,0,124,62,24,(u,t)=>outer(u,H(lerp(vBottom(u),brow(u),t))))
 function lens(u:number,t:number,offset=0){
  const crown=4.3*Math.min(1,(foot(u)-brow(u))/65)*Math.sin(Math.PI*t)
  return sample(u,lerp(brow(u),foot(u),t),lerp(xBrow(u),xFoot(u),t)+crown+offset)
 }
 const xTrim=(u:number)=>lerp(xFoot(u)-3,xLip(u)+3,T.MathUtils.smoothstep(u,332,358))
 const lipFace=(u:number,t:number)=>sample(u,lerp(foot(u),trim(u),t),lerp(xFoot(u),xTrim(u),t)+Math.sin(Math.PI*t))
 patch('continuous lamp chin',trimMat,0,358,179,7,lipFace)
 patch('outer return fillet',white,358,372,12,4,lipFace)
 patch('lower painted return',white,0,372,186,6,(u,t)=>sample(u,lerp(trim(u),lip(u),t),lerp(xTrim(u),xLip(u),t)))
 patch('outer painted rim',white,339,372,18,6,(u,t)=>lens(u,t))
 bead('smoked chin bevel',rim,1.3,0,346,64,u=>lipFace(u,.84))
 // Trace the mating edge in the side-panel profile. The final stations
 // follow its rapid inboard turn directly below the headlamp.
 const seam=new T.CatmullRomCurve3([
  at(824,252,144),at(845,248.8,143.8),at(902,254,143.6),at(952,261.4,141),
  at(1005,270.1,137.1),at(1057,278.9,130),at(1081,283,125.2),
  at(1103,286.7,119.1),at(1123,289.7,112.9),at(1127.5,290.4,110.7),
  at(1131.8,291,104.9),at(1135.7,291.6,93),at(1135,292.7,84)
 ])
 const shoulder=new T.CatmullRomCurve3([
  at(824,252,144),at(884,243,144),at(961,240,142),at(1032,234,134),
  at(1057,225,130),at(1075,208,129),sample(372,lip(372),xLip(372))
 ])
 // Fold behind the cheek and join the windscreen return at the outboard
 // station. The small fold is hidden from the direct front camera.
 patch('outer brow return',white,0,1,24,5,(v,t)=>{
  const outerEdge=outer(372,lerp(screenH(372/trace.scale),H(brow(372)),v))
  return outerEdge.lerp(shoulder.getPointAt(.93+.07*v),t)
 })
 patch('nose side seam',white,0,1,160,24,(v,t)=>{
  const u=372-156*Math.max(0,(v-.6)/.4)
  const top=v<.6?shoulder.getPointAt(v/.6):sample(u,lip(u),xLip(u))
  const p=top.lerp(seam.getPointAt(v<.6?v/.6*.74:.74+.26*(v-.6)/.4),t)
  p.z+=s*3.4*S*Math.sin(Math.PI*t)*Math.sin(Math.PI*v)
  return p
 })
 // Under-nose return closes the forward edge at the centre, ahead of the fork.
 patch('chin underside',trimMat,0,216,72,6,(u,t)=>sample(u,lip(u)-t*7,xLip(u)-t*44))
 // 2014 H7 reflector lamps. Preserve the source-traced opening and replace
 // the tiled optical plates with a continuous shallow bowl, subtle tapered
 // facets and narrow vertical partitions. Bowl depth/section is estimated;
 // only the front outline is anchored to the registered photograph.
 const envelope=(u:number,t:number)=>Math.pow(Math.max(0,Math.sin(Math.PI*t)*Math.sin(Math.PI*(u-22)/317)),.4)
 patch('headlight housing',dark,22,339,106,14,(u,t)=>lens(u,t,-50*envelope(u,t)))
 // Photograph coordinates follow the fluted band independently of the
 // clear cover. In particular its inner tip sits well above the chin.
 const stripTop=column(trace.optics.strip,1),stripBase=column(trace.optics.strip,2)
 const limits=trace.optics.reflectorBreaks
 const vFraction=(u:number,v:number)=>(v-brow(u))/(foot(u)-brow(u))
 const atDepth=(u:number,v:number,depth:number)=>{
  const t=vFraction(u,v)
  if(t<0||t>1||depth<.8)throw new Error('optical surface outside headlight cover at '+[u,v])
  return lens(u,t,-depth)
 }
 // Split the bowl into continuous sectors with independently rolled edges.
 // Each profile shares its end vertices with the next but has a distinct
 // set of normals. The image constrains their spacing, not the curvature.
 const sag=[2.1,-1.05,1.9,2.45,-.66,1.02,2.6,-1.33,1.9,-.74]
 function sector(i:number,q:number,t:number){
  const u=lerp(limits[i],limits[i+1],q), w=(u-57)/263
  const v=lerp(brow(u)+1.6,stripTop(u)+1,t)
  const arc=Math.sin(Math.PI*w)
  const depth=4.6+arc*(8.6+17.5*Math.sin(Math.PI*(.14+.82*t)))
  const fold=sag[i]*Math.sin(Math.PI*q)*(.58+.42*t)
  const lip=.8*Math.sin(q*Math.PI*2)*Math.sin(t*Math.PI)
  return atDepth(u,v,depth+fold+lip)
 }
 for(let i=0;i<limits.length-1;i++){
  // Soft falloff into the much deeper bulb recess and along the lips of
  // the partitions. Specular highlights still move with the viewer.
  patch('headlight silvered reflector sector '+i,i===4||i===5?reflectorFacet:reflectorSilver,0,1,16,24,
   (q,t)=>sector(i,q,t),(q,t)=>{
    const well=Math.sin(Math.PI*lerp(limits[i]-57,limits[i+1]-57,q)/263)
    const across=.14+.86*Math.pow(Math.sin(q*Math.PI),.36)
    return across*(1-.62*well)*(.20+.80*Math.sin(Math.PI*t)**.42)
   })
 }
 // The bright side walls catch a grazing reflection. Keep the narrow
 // returns inside the optical cavity at the two ends of the strip.
 for(const [j,index] of [1,4,6,7,9].entries()){
  const width=[.8,1.5,1.3,1.8,.8][j]
  patch('headlight reflector divider '+j,facets,0,1,16,6,(t,q)=>{
   const u=limits[index]+width*(q-.5),fraction=.04+.95*t
   const p=sector(index,0,fraction)
   p.z=s*u*S/trace.scale
   p.x+=S*(.36+(1.35+3.7*Math.sin(Math.PI*t))*Math.sin(Math.PI*q))
   return p
  })
 }
 // The lower band is ribbed *across* the strip. Roll its local surface
 // normals around short vertical flutes instead of drawing horizontal bars.
 const prism=finish('prismatic ledge',0xb6b7b3,.105,.93)
 prism.vertexColors=true
 patch('lower prismatic strip',prism,57,320,448,9,(u,t)=>{
  const v=lerp(stripTop(u),stripBase(u),t)
  const phase=(u-57)/263*Math.PI*112+2.2*t
  return atDepth(u,v,5.5-2.6*t+.49*Math.sin(phase))
 },(u,t)=>.28+.36*(1+Math.cos((u-57)/263*Math.PI*112+2.2*t)))
 bead('lower reflector rim',silver,.42,57,320,128,u=>atDepth(u,stripBase(u),2.36))
 // Small H7 shield and shadowed collar, partly occluded by the eyebrow.
 const [uBulb,vBulb]=trace.optics.bulb
 const bulb=atDepth(uBulb,vBulb,8.8)
 const socket=new T.Mesh(new T.CylinderGeometry(5.4*S,6.1*S,13*S,40),rim)
 socket.rotation.z=Math.PI/2;socket.position.copy(bulb);socket.position.x-=6.5*S
 socket.name='H7 shield sleeve';group.add(socket)
 const cap=new T.Mesh(new T.SphereGeometry(3.7*S,32,14),dark)
 cap.scale.x=.48;cap.position.copy(bulb);cap.name='H7 glare shield';group.add(cap)
 const band=new T.Mesh(new T.TorusGeometry(5.2*S,.61*S,10,48),silver)
 band.rotation.y=Math.PI/2;band.position.copy(bulb);band.name='H7 collar';group.add(band)
 if(bulb.x+5.9*S>lens(uBulb,vFraction(uBulb,vBulb)).x-.8*S)throw new Error('H7 optic protrudes through lens')
 bead('headlight seal',rim,1.05,22,339,70,u=>lens(u,.012,.15))
 bead('headlight sill',rim,1.2,22,339,70,u=>lens(u,.99,.08))
 patch('headlight outer clear lens',glass,22,339,106,14,(u,t)=>lens(u,t,.55))
 // The lamp sits over the intake. Its bottom edge is independent of the
 // cutout's top edge, so the black lip is visible on either side.
 function mouth(u:number,t:number){return outer(u,H(lerp(vTop(u),vBottom(u),t)))}
 function back(u:number,t:number){
  const p=mouth(u,t),c=mouth(u,.5)
  p.x-=22*S;p.z*=.82;p.y=lerp(c.y,p.y,.8)
  return p
 }
 const cavity=new T.MeshBasicMaterial({color:0x050507,side:T.DoubleSide})
 patch('ram-air recessed matte-black back',cavity,0,124,36,9,back)
 patch('ram-air outer tunnel wall',intake,0,124,62,8,(u,t)=>mouth(u,1).lerp(back(u,1),t))
 patch('ram-air upper tunnel wall',intake,0,124,62,8,(u,t)=>mouth(u,0).lerp(back(u,0),t))
 for(const u of [16,48,80,108])bead('ram-air inner grille bar',grille,.55,0,1,10,t=>{
  const p=back(u,t);p.x+=1.1*S;return p
 })
 for(const t of [.29,.53,.77])bead('ram-air grille cross vane',grille,.46,0,124,24,u=>{
  const p=back(u,t);p.x+=S;return p
 })
 const pilot=(u:number,t:number,raise:number)=>{
  const p=outer(u,H(lerp(pilotTop(u),pilotBottom(u),t)))
  p.x+=S*(raise+3*Math.sin(t*Math.PI))
  return p
 }
 patch('central position lamp gasket',rim,0,104,52,14,(u,t)=>pilot(u,t,1.2))
 patch('central position lamp silver reflector',marker,0,98,52,14,(u,t)=>pilot(u,.05+t*.87,2.1))
 // Separate, slightly irregular prism bars keep the T2701610 readable as a
 // distinct centre lamp without implying a measured internal mould pattern.
 for(const [j,t] of [.15,.31,.49,.68,.84].entries())bead('position lamp prism',silver,j===2?.48:.34,0,94,24,u=>{
  const slope=(u/94-.5)*.075
  const p=pilot(u,t+slope,2.65+(.22*Math.sin(Math.PI*u/94)))
  p.x+=.16*Math.sin(Math.PI*u/94)*S
  return p
 })
 const window=(q:number,t:number)=>{
  const u=lerp(31-6*t,82-18*t,q)
  return pilot(u,lerp(.29-.12*q,.77-.12*q,t),3.1+.48*Math.sin(q*Math.PI)*Math.sin(t*Math.PI))
 }
 patch('pilot reflector window',facets,0,1,26,10,window)
 for(const k of [0,1]){
  bead('position lamp window flange',marker,.52,0,1,14,t=>window(k,t))
  bead('position lamp window rim',silver,.45,0,1,20,q=>window(q,k))
 }
 patch('central position lamp clear cover',glass,0,102,48,12,(u,t)=>pilot(u,t,4))
 return group
}
