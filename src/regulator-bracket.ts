import * as T from 'three'

type Position=(x:number,h:number,d:number)=>T.Vector3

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
 // Internal fit against the current GLB. The receiver and return initially
 // crossed the inner skin by up to ~0.7 mm. This correction is in scene
 // millimetres, not profile coordinates or a measured vehicle clearance.
 const returnInsetMm=1

 function plate(name:string,outline:[number,number][],depth:number,thickness:number,hole?:{x:number,h:number,r:number},inboard=0){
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
   const x=p.getX(i),h=p.getY(i)
   const slope=hole? .14*(h-336)+.085*(x-indicatorHoleX):0
   const v=pos(x,h,depth+slope+p.getZ(i)).add(new T.Vector3(0,0,inboard))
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
 ],-104.3,1.35)

 // The factory support turns back toward the shell alongside the lamp
 // fixing. A continuous bent strip leaves a free channel for the lead on
 // the other side of that fixing. These are profile coordinates, not mm.
 const path=new T.CurvePath<T.Vector2>()
 const at=(x:number,d:number)=>new T.Vector2(x,d)
 path.add(new T.CubicBezierCurve(at(951,-103.65),at(971,-103.65),at(985,-121),at(1008,-121)))
 path.add(new T.QuadraticBezierCurve(at(1008,-121),at(1011.3,-121),at(1011.3,-124.3)))
 path.add(new T.LineCurve(at(1011.3,-124.3),at(1011.3,-136.1)))
 path.add(new T.QuadraticBezierCurve(at(1011.3,-136.1),at(1011.3,-139.4),at(1009,-139.4)))
 const points=path.getPoints(18)
 const vertices:number[]=[],indices:number[]=[]
 for(const [i,p] of points.entries()){
  const tangent=points[Math.min(i+1,points.length-1)].clone().sub(points[Math.max(0,i-1)]).normalize()
  const width=Math.max(0,1008-p.x)
  const center=336+.45*width
  const half=5+.042*width
  const corner=(height:number,side:number)=>{
   const x=p.x-.65*side*tangent.y,d=p.y+.65*side*tangent.x
   const slope=.14*height*T.MathUtils.smoothstep(-p.y,133,139)
   return pos(x,center+height,d+slope).add(new T.Vector3(0,0,returnInsetMm))
  }
  const corners=[corner(-half,-1),corner(-half,1),corner(half,1),corner(half,-1)]
  // Independent edges preserve the hard perimeter and smooth bend radii.
  for(let j=0;j<4;j++){
   const k=vertices.length/3
   vertices.push(...corners[j].toArray(),...corners[(j+1)%4].toArray())
   if(i)indices.push(k-8,k-7,k, k,k-7,k+1)
  }
 }
 const last=vertices.length/3-8
 indices.push(0,4,2,0,6,4,last,last+2,last+4,last,last+4,last+6)
 const web=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 web.setIndex(indices)
 web.computeVertexNormals()
 const fold=new T.Mesh(web,aluminum)
 fold.name='bracket-folded-bridge'
 fold.castShadow=fold.receiveShadow=true
 root.add(fold)

 // Model fit only. Follow the existing inner-skin slope around this hole.
 // The virtual shank passes through, while the modeled head cannot.
 plate('bracket-indicator-receiver',[
  [1001,339],[1003,341],[1009.5,341],[1009.5,331],[1003,331],[1001,333],
 ],-140.25,1.3,{x:indicatorHoleX,h:336,r:1.65},returnInsetMm)
 return root
}
