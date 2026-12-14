import * as T from 'three'
import pattern from '../vehicles/daytona-675r-2014/hugger.json'

// Seamless 2/2 twill. Colour differences come from the fibre direction,
// not a photograph. The repeat length and resin gloss are visual estimates.
export function huggerFinish(){
 const size=128,texels=new Uint8Array(size*size*4)
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const u=(i+.5)/16,v=(j+.5)/16
  const warp=(Math.floor(u)-Math.floor(v)+8)%4<2
  const across=warp?u:v,along=warp?v:u
  const strand=Math.sin(Math.PI*(across%1))
  const glint=Math.sin(Math.PI*across*10)*4+Math.sin(Math.PI*across*14)*3
  const tint=39+(warp?35:16)*strand+glint+5*Math.cos(Math.PI*along)
  texels.set([tint,tint+1,tint+3,255],(i+j*size)*4)
 }
 const map=new T.DataTexture(texels,size,size)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.colorSpace=T.SRGBColorSpace
 map.generateMipmaps=true
 map.magFilter=T.LinearFilter
 map.minFilter=T.LinearMipmapLinearFilter
 map.anisotropy=4
 map.needsUpdate=true
 return new T.MeshStandardMaterial({map,roughness:.34,metalness:.09,vertexColors:true,side:T.DoubleSide})
}

type Position=(x:number,h:number,z:number)=>T.Vector3
// Vehicle registration coordinates, +h down and +z to rider right. The
// loose part gives the outline and topology. Section depths and hole
// centres are estimates, not a drilling template or an access direction.
export function rearHugger(pos:Position){
 const vertices:number[]=[],uv:number[]=[],indices:number[]=[],colors:number[]=[]
 const {mounts}=pattern
 const [start,finish,width,step]=pattern.grid
 const length=(finish-start)/step,half=width/step,row=2*half+1
 const index=(i:number,j:number)=>i*row+j+half
 const smooth=T.MathUtils.smoothstep
 const profile=new T.CatmullRomCurve3(pattern.profile.map(([x,h])=>new T.Vector3(x,h,0)))
 const crownLine=profile.getPoints(150)
 function add(x:number,h:number,z:number){
  const point=pos(x,h,z)
  vertices.push(point.x,point.y,point.z)
  uv.push((point.x-point.y*.38)/24,point.z/24)
  const shade=(1-smooth(Math.abs(z),railWidth(x)-2.3,railWidth(x)))*(1-smooth(x,tip-7,tip))
  const light=1-.19*shade
  colors.push(light,light,light)
  return vertices.length/3-1
 }
 const [[,rearWidth],[taperStart],[taperEnd,frontWidth],[tip]]=pattern.crest
 const railWidth=(x:number)=>T.MathUtils.lerp(rearWidth,frontWidth,smooth(x,taperStart,taperEnd))
 function curve(x:number,z:number){
  const side=Math.abs(z)
  const taper=smooth(x,start,440)
  // The visible crown in the registered right profile is much flatter
  // than the tyre. Continue the hidden end as an estimate over the arms.
  const i=crownLine.findIndex(p=>p.x>=x)
  const a=crownLine[Math.max(0,i-1)],b=crownLine[i<0?150:i]
  const crown=i<=0?b.y:T.MathUtils.lerp(a.y,b.y,(x-a.x)/(b.x-a.x))

  const rail=railWidth(x)
  const crest=(.26+.74*smooth(x,start,370))*(1-smooth(x,tip-9,tip-1+Math.min(side,rail)*.29))
  const edge=Math.abs(side-rail)
  const crease=(1-smooth(edge,.25,2.7))*1.22
  const shoulderFold=1-smooth(side,rail+.5,rail+3.4)
  const hollow=(1-smooth(side,rail-3,rail-.2))*(1.15+1.25*taper)
  const spine=shoulderFold*(2.15+2.55*taper)-hollow
  // The main rib blends into a shallow gutter. The cheeks fall away more steeply
  // near the flared nose. A small rolled shoulder leads into the third ear.
  const shoulder=1-smooth(x,451,481)
  const fold=smooth(x,445,467)*(1-smooth(side,17,39))
  const tab=z<0?8*smooth(x,460,480)*smooth(-z,23,37):10*smooth(x,465,496)
  return crown+4+(4+5*taper)*(side/width)**2-crest*(crease+spine)
   -2*taper*shoulder*smooth(side,17,31)+tab+12*fold+
   (z<0?3.1*smooth(x,452,465)*(1-smooth(Math.abs(z+24),.7,3.9)):0)
 }
 // Widths from the free-end silhouette. Use a cubic spline only on the
 // taper. A constant-width band preserves the round seats near the nose.
 const sections=new T.CatmullRomCurve3(pattern.stations.map(([x,r,l])=>new T.Vector3(x,r,l))).getPoints(250)
 function span(x:number,v:number){
  const k=sections.findIndex(p=>p.x>=x)
  if(k<0||x>=pattern.stations.at(-2)![0])return width
  const a=sections[Math.max(0,k-1)],b=sections[k]
  const t=k===0?0:(x-a.x)/(b.x-a.x)
  return Math.min(width,T.MathUtils.lerp(v>0?a.y:a.z,v>0?b.y:b.z,t))
 }
 const edgeLine=new T.SplineCurve(pattern.frontEdge.map(([z,x])=>new T.Vector2(z,x))).getPoints(512)
 function edgeX(z:number){
  const k=edgeLine.findIndex(p=>p.x>=z)
  if(k<=0)return edgeLine[k===0?0:edgeLine.length-1].y
  const a=edgeLine[k-1],b=edgeLine[k]
  return T.MathUtils.lerp(a.y,b.y,(z-a.x)/(b.x-a.x))
 }
 const quad=(a:number,b:number,c:number,d:number)=>indices.push(a,b,c,a,c,d)
 const seats=mounts.map(({center:[x,h,z],recess})=>({x,z,h,recess,i:(x-start)/step,j:z/step,r:recess?5:4}))
 function perimeter(i:number,j:number,r:number){
  const ring:number[]=[]
  for(let t=-r;t<r;t++)ring.push(index(i+t,j-r))
  for(let t=-r;t<r;t++)ring.push(index(i+r,j+t))
  for(let t=-r;t<r;t++)ring.push(index(i-t,j+r))
  for(let t=-r;t<r;t++)ring.push(index(i-r,j-t))
  return ring
 }
 for(let i=0;i<=length;i++)for(let j=-half;j<=half;j++){
  const u=i/length,v=j/half,edge=Math.abs(v)
  const s=start+i*step
  const halfWidth=span(s,v)
  // Remap only the last stations. The centres and annular seats must
  // remain circular where they meet the grid under the front cutout.
  const trim=Math.max(0,finish-edgeX(j*step))
  const x=s+(7*edge**3)*(1-smooth(u,0,.27))-
   trim*smooth(s,finish-1.8*trim-4,finish)
  // Keep whole rows on both beads through the taper. Sampling only
  // at constant fractions of the panel width made their highlights ripple.
  const a=Math.abs(j)*step,b=railWidth(x),limit=Math.min(30,halfWidth-5)
  const w=a<=12?a*b/12:a<=18?b+(a-12)*.62:a<=30?
   T.MathUtils.lerp(b+3.72,limit,(a-18)/12):T.MathUtils.lerp(limit,halfWidth,(a-30)/(width-30))
  const z=Math.sign(v)*w
  add(x,curve(x,z),z)
  if(i===length||j===half||seats.some(s=>i>=s.i-s.r&&i<s.i+s.r&&j>=s.j-s.r&&j<s.j+s.r))continue
  const startCell=index(i,j)
  quad(startCell,startCell+1,startCell+1+row,startCell+row)
 }
 const holes:number[][]=[]
 for(const s of seats){
  let outer=perimeter(s.i,s.j,s.r)
  const angles=outer.map(k=>{
   const a=Math.floor(k/row)-s.i,b=k%row-half-s.j
   return Math.atan2(b,a)
  })
  for(const [radius,depth] of (s.recess?[[9,0],[8.4,.03],[7.55,.2],[7,.72],[6.4,.94],[5.7,1],[2.1,1]]:
    [[6.8,0],[5.5,.5],[4.7,1],[2.1,1]])){
   const inner=angles.map(angle=>{
    const x=s.x+radius*Math.cos(angle),z=s.z+radius*Math.sin(angle)
    return add(x,T.MathUtils.lerp(curve(x,z),s.h,depth),z)
   })
   for(let k=0;k<outer.length;k++){
    const next=(k+1)%outer.length
    quad(outer[k],inner[k],inner[next],outer[next])
   }
   outer=inner
  }
  holes.push(outer)
 }
 // Duplicate the formed surface at the estimated skin thickness and
 // close its free edges, including the bores, with continuous side walls.
 const count=vertices.length/3
 for(let k=0;k<count;k++){
  vertices.push(vertices[3*k],vertices[3*k+1]-pattern.thicknessMm,vertices[3*k+2])
  uv.push(uv[2*k],uv[2*k+1])
  colors.push(.94,.94,.94)
 }
 for(let i=0,end=indices.length;i<end;i+=3)indices.push(indices[i]+count,indices[i+2]+count,indices[i+1]+count)
 const rim:number[]=[]
 for(let i=0;i<length;i++)rim.push(index(i,-half))
 for(let j=-half;j<half;j++)rim.push(index(length,j))
 for(let i=length;i>0;i--)rim.push(index(i,half))
 for(let j=half;j>-half;j--)rim.push(index(0,j))
 for(const loop of [rim,...holes.map(h=>h.reverse())])for(let k=0;k<loop.length;k++){
  const a=loop[k],b=loop[(k+1)%loop.length]
  quad(a,b,b+count,a+count)
 }
 // Grid vertices underneath removed mount cells are never referenced. Compact
 // after all shell and bore faces are emitted so the generated buffers contain
 // only live vertices; keep the existing indices and formed surfaces intact.
 const used=new Uint8Array(vertices.length/3)
 for(const vertex of indices)used[vertex]=1
 const remap=new Uint32Array(used.length),compactVertices:number[]=[],compactUv:number[]=[],compactColors:number[]=[]
 for(let i=0;i<used.length;i++)if(used[i]){
  remap[i]=compactVertices.length/3
  compactVertices.push(vertices[3*i],vertices[3*i+1],vertices[3*i+2])
  compactUv.push(uv[2*i],uv[2*i+1])
  compactColors.push(colors[3*i],colors[3*i+1],colors[3*i+2])
 }
 for(let i=0;i<indices.length;i++)indices[i]=remap[indices[i]]
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(compactVertices,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(compactUv,2))
 g.setAttribute('color',new T.Float32BufferAttribute(compactColors,3))
 g.setIndex(indices)
 g.computeVertexNormals()
 return g
}

// Blend the old GLB's upper right rail into the new crown. The GLB
// vertices are metres; the profile samples and offsets here are mm.
// Apply the same shift across each shoulder to preserve the rolled edge.
export function fitCastingRail(geometry:T.BufferGeometry){
 const p=geometry.getAttribute('position')
 for(let i=0;i<p.count;i++){
  const x=1000*p.getX(i), y=1000*p.getY(i)
  const weight=T.MathUtils.smoothstep(x,265,333)*(1-T.MathUtils.smoothstep(x,376,436))
  const drop=14.5*weight*T.MathUtils.smoothstep(y,109,173)
  if(drop>0)p.setY(i,(y-drop)/1000)
 }
 p.needsUpdate=true
 geometry.computeVertexNormals()
 geometry.computeBoundingBox()
 geometry.computeBoundingSphere()
}

// In the used swingarm photos a continuous crown spans both arms, with
// three machined faces behind the shock opening. Its hidden depth, slope,
// thread axes and junctions to the existing chassis are all estimates.
export function huggerSeats(pos:Position){
 const body=new T.Group()
 const paint=new T.MeshStandardMaterial({color:0x31353a,metalness:.43,roughness:.53,side:T.DoubleSide})
 const machined=new T.MeshStandardMaterial({color:0x929699,roughness:.42,metalness:.65,side:T.DoubleSide})
 const {bridgeOutline,bridgePlane,bridgeDepthMm,padRadiusMm:r,boreRadiusMm:b}=pattern.casting
 const unit=pos(1,0,0).distanceTo(pos(0,0,0))
 const [datum,rake,twist]=bridgePlane
 const surface=(x:number,z:number)=>datum+(x-452)*rake+(z+42)*twist

 // A closed rounded lip turns inwards towards the shock cutout. Keep a
 // through-hole in the casting below each annular seat, even at the bevel.
 const rim=new T.CatmullRomCurve3(bridgeOutline.map(([x,z])=>new T.Vector3(x,0,z)),true)
 const shape=new T.Shape(rim.getPoints(156).slice(0,-1).map(v=>new T.Vector2(v.x,v.z)))
 for(const {center:[x,h,z]} of pattern.mounts){
  const path=new T.Path()
  path.absarc(x,z,(b+1.65)/unit,0,Math.PI*2,false)
  shape.holes.push(path)
  const top=pos(x,h,z)
  top.y-=pattern.thicknessMm
  const depth=(surface(x,z)-h)*unit-pattern.thicknessMm+bridgeDepthMm
  const profile=[[b,-.45],[b+.45,0],[r-.6,0],[r-.24,-.12],[r,-.4],[r+.02,-1.45],
   [r+.35,-3],[r+.45,-depth+2],[r+.27,-depth],[b,-depth],[b,-.45]]
  const boss=new T.Mesh(new T.LatheGeometry(profile.map(([a,y])=>new T.Vector2(a,y)),48),machined)
  boss.name='swingarm-seat-estimate'
  boss.position.copy(top)
  body.add(boss)
  // Follow the sloping bridge at the wide base of the machined land;
  // preserve the smaller flat contact ring against the carbon skin.
  const radius=pattern.casting.landRadiusMm
  const landProfile=[[r-.5,1.7],[r+.3,1.5],[r+1,.72],[radius-.48,.72],[radius,.41],[radius,-.8],[r-.5,-.8],[r-.5,1.7]]
  const geo=new T.LatheGeometry(landProfile.map(([a,y])=>new T.Vector2(a,y)),48)
  const q=geo.getAttribute('position')
  for(let i=0;i<q.count;i++)q.setY(i,q.getY(i)-q.getX(i)*rake-q.getZ(i)*twist)
  geo.computeVertexNormals()
  const land=new T.Mesh(geo,machined)
  land.name='swingarm-land-estimate'
  land.position.copy(pos(x,surface(x,z),z))
  body.add(land)
 }
 const geo=new T.ExtrudeGeometry(shape,{depth:(bridgeDepthMm-2)/unit,curveSegments:24,
  bevelEnabled:true,bevelSegments:4,bevelThickness:1/unit,bevelSize:1.05/unit})
 const p=geo.getAttribute('position')
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),z=p.getY(i)
  const v=pos(x,surface(x,z)+p.getZ(i)+1/unit,z)
  p.setXYZ(i,v.x,v.y,v.z)
 }
 geo.computeVertexNormals()
 const bridge=new T.Mesh(geo,paint)
 bridge.name='swingarm-bridge-estimate'
 body.add(bridge)
 return body
}
