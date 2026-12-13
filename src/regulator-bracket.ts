import * as T from 'three'

type Position=(x:number,h:number,d:number)=>T.Vector3
type ProfilePoint=[number,number,number]

/**
 * Schematic T1300048 left regulator support.
 *
 * A 2013-2017 left-side signal fitting sheet shows the factory signal's
 * retaining clip and regulator carried by the same aluminum bracket. The
 * sheet does not identify the part number; the VIN-specific EPC identifies
 * T1300048 as the single regulator bracket. The shared-support relationship
 * is therefore strong cross-evidence, while all bends and coordinates here
 * remain projected estimates. Only the signal-stud receiver opening is
 * included; unverified fasteners and extra holes are deliberately omitted.
 */
export function regulatorBracket(pos:Position):T.Group{
 const root=new T.Group()
 root.name='regulator-bracket-T1300048'
 const aluminum=new T.MeshStandardMaterial({
  color:0xb7b8b5,roughness:.4,metalness:.72,side:T.DoubleSide,
 })
 const scale=pos(1,0,0).distanceTo(pos(0,0,0))
 // The current indicator module places its fixing head at local x=-10 mm
 // from profile anchor [1013,336]. Convert that modeled offset to profile
 // coordinates so the estimated receiver follows the actual assembly datum.
 const indicatorHoleX=1013-10/scale

 function plate(name:string,outline:[number,number][],depth:number,thickness:number,hole?:{x:number,h:number,r:number}){
  const shape=new T.Shape()
  shape.moveTo(outline[0][0],outline[0][1])
  for(let i=1;i<outline.length;i++)shape.lineTo(outline[i][0],outline[i][1])
  shape.closePath()
  if(hole){
   const path=new T.Path()
   path.absarc(hole.x,hole.h,hole.r,0,Math.PI*2,true)
   shape.holes.push(path)
  }
  const geometry=new T.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false,curveSegments:24})
  const p=geometry.attributes.position
  for(let i=0;i<p.count;i++){
   const v=pos(p.getX(i),p.getY(i),depth+p.getZ(i))
   p.setXYZ(i,v.x,v.y,v.z)
  }
  p.needsUpdate=true
  geometry.computeVertexNormals()
  const mesh=new T.Mesh(geometry,aluminum)
  mesh.name=name
  mesh.castShadow=true
  mesh.receiveShadow=true
  root.add(mesh)
  return mesh
 }

 // Broad stepped carrier nestles against the rear face of the regulator
 // casting (housing outer depth is approximately -103 in the current model).
 // The outline is traced only as an overall stepped support silhouette.
 plate('bracket-carrier-plate',[
  [891,389],[951,389],[959,383],[963,376],[958,372],[955,365],
  [960,355],[958,346],[951,339],[940,334],[917,333],[904,337],
  [896,347],[892,359],
 ],-105,2.2)

 // Formed bridge from the regulator carrier toward the shared signal mount.
 // Three shallow overlapping sheet sections express the visible step without
 // claiming the exact bend angles or the original manufacturing seam.
 const bridge:[ProfilePoint,ProfilePoint,number,number][]=[
  [[954,366,-102.8],[969,356,-111],12,2.2],
  [[969,356,-111],[985,344,-125],12,2.2],
  [[985,344,-125],[1002,336,-138.5],13,2.2],
 ]
 for(let i=0;i<bridge.length;i++){
  const [a,b,width,thick]=bridge[i]
  const p0=pos(a[0],a[1],a[2]),p1=pos(b[0],b[1],b[2])
  const tangent=p1.clone().sub(p0).normalize()
  let across=new T.Vector3().crossVectors(tangent,new T.Vector3(0,0,1))
  if(across.lengthSq()<1e-8)across.set(0,1,0)
  across.normalize()
  const normal=new T.Vector3().crossVectors(tangent,across).normalize()
  const hw=width*scale/2,ht=thick*scale/2
  const corners=[
   p0.clone().addScaledVector(across,hw).addScaledVector(normal,ht),
   p0.clone().addScaledVector(across,hw).addScaledVector(normal,-ht),
   p0.clone().addScaledVector(across,-hw).addScaledVector(normal,ht),
   p0.clone().addScaledVector(across,-hw).addScaledVector(normal,-ht),
   p1.clone().addScaledVector(across,hw).addScaledVector(normal,ht),
   p1.clone().addScaledVector(across,hw).addScaledVector(normal,-ht),
   p1.clone().addScaledVector(across,-hw).addScaledVector(normal,ht),
   p1.clone().addScaledVector(across,-hw).addScaledVector(normal,-ht),
  ]
  const indices=[0,4,2,2,4,6, 1,3,5,3,7,5, 0,1,4,1,5,4,
   2,6,3,3,6,7, 0,2,1,1,2,3, 4,5,6,5,7,6]
  const vertices:number[]=[]
  for(const index of indices)vertices.push(corners[index].x,corners[index].y,corners[index].z)
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.computeVertexNormals()
  const mesh=new T.Mesh(geometry,aluminum)
  mesh.name=`bracket-folded-bridge-${i+1}`
  mesh.castShadow=true
  mesh.receiveShadow=true
  root.add(mesh)
 }

 // Align the estimated bore to the current indicator shank datum. Its radius
 // remains a clearance estimate based on the modeled stud, not an OEM measure.
 plate('bracket-indicator-receiver',[
  [994,346],[1008,346],[1014,341],[1014,332],[1010,328],
  [998,328],[993,332],[992,341],
 ],-141,2.2,{x:indicatorHoleX,h:336,r:4.8})

 // Short return along the edge of the receiver tab, matching the folded lip
 // visible in the under-edge fitting photo. Its length/depth are estimates.
 const lip=new T.Mesh(new T.BoxGeometry(8*scale,2.2*scale,8*scale),aluminum)
 lip.name='bracket-indicator-return-lip'
 // Start the return at the outer tab edge, beyond the shank clearance zone.
 lip.position.copy(pos(1018,337,-136.5))
 lip.castShadow=true
 lip.receiveShadow=true
 root.add(lip)

 return root
}
