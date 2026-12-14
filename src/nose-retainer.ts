import * as T from 'three'

// Positions are illustrative. In particular the red strap is a highlight,
// not an indication of where to cut. Neither a blade nor a cut line is shown.
export function noseRetainer(at:T.Vector3,along:T.Vector3,side:number){
 const root=new T.Group()
 root.name='nose-loom-estimated-retainer'
 const z=along.clone().normalize()
 const y=new T.Vector3(0,1,0)
 const inward=new T.Vector3().crossVectors(z,y).normalize().multiplyScalar(-side)
 const normal=new T.Vector3().crossVectors(z,inward)
 root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(inward,normal,z))
 root.position.copy(at)
 const pad=new T.MeshStandardMaterial({color:0x373b42,metalness:.09,roughness:.52})
 const band=new T.MeshStandardMaterial({color:0xee732b,metalness:.02,roughness:.53,side:T.DoubleSide})
 // A concave saddle leaves the release side open to the loom. The tie
 // passes through the slot under the plastic support and over the cable.
 for(const x of [-1,1]){
  const cradle=new T.Mesh(new T.CylinderGeometry(3.25,3.25,3.4,24,1,true,Math.PI,Math.PI),pad)
  cradle.rotation.x=Math.PI/2
  cradle.position.z=4*x;cradle.name='nose-loom-saddle'
  pad.side=T.DoubleSide
  root.add(cradle)
 }
 const foot=new T.Mesh(new T.BoxGeometry(2,7,12),pad)
 foot.position.x=-5.9;foot.name='nose-loom-bracket'
 root.add(foot)
 const buckle=new T.Mesh(new T.BoxGeometry(3.3,3.6,4.1),band)
 buckle.name='nose-loom-strap-latch'
 root.add(buckle)
 const count=32,buffer=new T.BufferAttribute(new Float32Array((count+1)*6),3)
 buffer.setUsage(T.DynamicDrawUsage)
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',buffer)
 const indices:number[]=[]
 for(let i=0;i<count;i++){
  const j=i*2
  indices.push(j,j+1,j+2,j+2,j+1,j+3)
 }
 geometry.setIndex(indices)
 const strap=new T.Mesh(geometry,band)
 strap.frustumCulled=false;strap.name='nose-loom-strap'
 root.add(strap)
 let last=-1
 function pose(open:number){
  if(last===open)return
  last=open
  const free=T.MathUtils.smoothstep(open,.59,1)
  const bend=T.MathUtils.smoothstep(open,0,.74)
  const arc=2*Math.PI*(1-.83*bend)
  // Unwrap the band at a constant illustrated length. Only after it is
  // clear does the free strip move out of the working area.
  const rad=2*Math.PI*3.87/arc
  const reach=3.87+free*27
  for(let i=0;i<=count;i++){
   const a=(i/count-.5)*arc
   const x=reach+rad*(Math.cos(a)-1)
   const y=rad*Math.sin(a)
   buffer.setXYZ(2*i,x,y,-1.63)
   buffer.setXYZ(2*i+1,x,y,1.63)
  }
  buffer.needsUpdate=true
  geometry.computeVertexNormals()
  buckle.position.set(buffer.getX(0),buffer.getY(0),0)
  buckle.rotation.z=-arc*.5
  for(const mesh of [strap,buckle]){
   mesh.visible=open<1
   mesh.userData.tieVisibility=1-T.MathUtils.smoothstep(open,.84,1)
  }
 }
 pose(0)
 return {root,pose}
}

export function tieState(step:string,on:boolean,t:number,side:number){
 const ramp=(a:number,b:number)=>T.MathUtils.smoothstep(t,a,b)
 if(step==='loomr')return {
  open:side>0?ramp(.42,.69):ramp(.085,.31),
  release:side>0?ramp(.73,.945):0,
 }
 if(step==='looml'&&on)return {
  open:1-(side>0?ramp(.76,.94):ramp(.54,.72)),
  release:1-(side>0?ramp(.30,.49):ramp(.055,.23)),
 }
 if(step==='looml')return {open:1,release:side>0?1:ramp(.21,.8)}
 return {open:0,release:0}
}
