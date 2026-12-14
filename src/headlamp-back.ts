import * as T from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import back from '../vehicles/daytona-675r-2014/headlamp-back.json'
import face from '../vehicles/daytona-675r-2014/front.json'
import type {Point} from './types'
import {mirrorMount} from './exterior'

// X increases toward the nose, H down, D to rider right. These stations
// are profile coordinates. Only the final projection is in scene mm.
type Project = (...p:Point)=>T.Vector3
const {photo,fit}=back
const bulbD=face.optics.bulb[0]/face.scale
const bulbH=face.datum[1]+(face.optics.bulb[1]-face.datum[0])/face.scale
const ratio=bulbD/(photo.cap[0]-photo.axis)
function registered([x,y]:number[]){
 return {d:(x-photo.axis)*ratio,h:bulbH+(y-photo.cap[1])*ratio}
}
export const lampSeats=[1,-1].flatMap(sign=>photo.centers.map((p,index)=>{
 const {d,h}=registered(p)
 return {sign,index,x:fit.seatPlane,h,d:sign*d}
}))
type M=T.MeshStandardMaterial
const finish=(color:number,roughness:number,metalness=.1)=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})

/** Batch rigid faces by finish so that the ribs, seals and fasteners
 * cost one draw per finish, independent of the number of stations. */
function surface(name:string){
 const group=new T.Group()
 group.name=name
 const sets=new Map<M,T.BufferGeometry[]>()
 function add(g:T.BufferGeometry,m:M){
  const clean=g.index?g.toNonIndexed():g
  for(const attr of Object.keys(clean.attributes))if(attr!=='position'&&attr!=='normal')clean.deleteAttribute(attr)
  if(!sets.has(m))sets.set(m,[])
  sets.get(m)!.push(clean)
 }
 function finish(){
  for(const [m,items] of sets){
   const merged=mergeGeometries(items)
   const mesh=new T.Mesh(merged,m)
   mesh.name=name+' '+m.name
   group.add(mesh)
  }
  return group
 }
 return {add,finish}
}
type Batch=ReturnType<typeof surface>
const section=(rows:T.Vector3[][],close=false)=>{
 const v:number[]=[],ix:number[]=[]
 const n=rows[0].length
 for(let j=0;j<rows.length;j++)for(let i=0;i<n;i++){
  const p=rows[j][i]
  v.push(p.x,p.y,p.z)
  if(!close&&j===rows.length-1)continue
  const a=j*n+i,b=j*n+(i+1)%n
  const c=(b+n)%(n*rows.length),d=(a+n)%(n*rows.length)
  ix.push(a,b,c,a,c,d)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(v,3))
 g.setIndex(ix);g.computeVertexNormals()
 return g
}
const tau=Math.PI*2
export function headlampBack(pos:Project){
 const housing=surface('lamp rear casing'), posts=surface('lamp locating projections')
 const frame=surface('front intake stay'), seats=surface('subframe holes'),rubbers=surface('mirror supports')
 const plastic=finish(0x292c31,.49),seal=finish(0x12161b,.78,.01),cap=finish(0x383d44,.44)
 const bright=finish(0xb8bec6,.27,.77),cast=finish(0x414750,.42,.5)
 const lug=finish(0x33363b,.34),bush=finish(0x17181a,.46)
 plastic.name='moulding';seal.name='gasket';cap.name='lamp service cover'
 bright.name='hardware';cast.name='casting';lug.name='pin';bush.name='receiver'
 const unit=pos(1,0,0).distanceTo(pos(0,0,0))
 function turn(group:Batch,m:M,h:number,d:number,profile:number[][],div=28){
  const g=new T.LatheGeometry(profile.map(([x,r])=>new T.Vector2(r*unit,x*unit)),div)
  g.rotateZ(-Math.PI/2)
  group.add(g.translate(...pos(0,h,d).toArray()),m)
 }
 function tube(group:Batch,m:M,r:number,points:Point[],closed=false){
  const path=new T.CatmullRomCurve3(points.map(p=>pos(...p)),closed)
  group.add(new T.TubeGeometry(path,Math.max(10,points.length*2),r*unit,8,closed),m)
 }
 // A closed moulded return. Fit the lamp backs independently of the
 // central duct. The photographed flange is shallower than the front lens.
 for(const s of [1,-1]){
  const contour=new T.CatmullRomCurve3(photo.outline.map(p=>{
   const {d,h}=registered(p)
   return new T.Vector3(0,Math.max(h,201-12*T.MathUtils.smoothstep(d,47,61)),d)
  }),true)
  const ring=contour.getSpacedPoints(48).slice(0,48)
  const rows=[[1062.9,.01],[1062.9,.81],[1063,.91],[1064,.955],[1066,.986],[1071,1],
    [1086,1.02],[1104,1.027],[1118,.976],[1124,.86],[1129,.5],[1130,.01]]
  housing.add(section(rows.map(([x,f])=>ring.map(({y,z})=>
   pos(x-9*T.MathUtils.smoothstep(z,84,118)*T.MathUtils.smoothstep(x,1104,1129),
    bulbH+(y-bulbH)*f,s*(bulbD+(z-bulbD)*f))))),plastic)
  const d=s*bulbD
  turn(housing,seal,bulbH,d,[[1065,22],[1061,22],[1060,21.3],[1060,20],[1063,20]],44)
  turn(housing,cap,bulbH,d,[[1064,19.9],[1059,19.9],[1054,18.6],[1051,16],[1050,13],[1050,0]],44)
  turn(housing,plastic,bulbH,d,[[1050,8],[1049.4,7.1],[1049.4,6.3],[1050,5.9]],36)
  for(let j=0;j<9;j++){
   const a=j*tau/9
   const path:Point[]=[[1060,19.7],[1055,19.1],[1051,16],[1050,12]].map(([x,r])=>[x,bulbH+r*Math.cos(a),d+s*r*Math.sin(a)] as Point)
   tube(housing,cap,.96,path)
  }
  for(const p of [photo.outerAdjuster,photo.innerAdjuster]){
   const {d,h}=registered(p)
   turn(housing,plastic,h,s*d,[[1069,7],[1060,7],[1058,5.8],[1058,0]])
   turn(housing,bright,h,s*d,[[1059,3.7],[1056.7,3.5],[1056,2.8],[1056,0]],12)
   turn(housing,seal,h,s*d,[[1056.1,1.5],[1055.8,1.4],[1055.8,0]],6)
  }
  // Separate pierced upper ears from the four locating pins. The outboard
  // ear on the damaged side is inferred by reflection, not another fixing
  // to undo. No electrical lead is guessed from the dangling cut ends.
  for(const [i,p] of [photo.upperTab,photo.outerTab].entries()){
   const {h,d}=registered(p)
   const tab=new T.Shape()
   const foot=i?24:30
   tab.moveTo(-10,-foot);tab.lineTo(-6.5,3)
   tab.quadraticCurveTo(-6,5,-4,5)
   tab.lineTo(3,5);tab.quadraticCurveTo(5,5,5.8,2)
   tab.lineTo(6,-foot+4);tab.lineTo(2,-foot);tab.closePath()
   const hole=new T.Path()
   hole.absarc(0,0,i?2.7:2.25,0,tau,true)
   tab.holes.push(hole)
   const web=new T.ExtrudeGeometry(tab,{depth:2.8,bevelSize:.41,bevelThickness:.39,bevelSegments:3,curveSegments:9})
   web.scale(unit,unit,unit).rotateY(-s*Math.PI/2)
   const x=i?1088:1083
   housing.add(web.translate(...pos(x+s*1.4,h,s*d).toArray()),plastic)
   tube(housing,plastic,1.15,[[x,h+2,s*(d-5.6)],[x-2,h+9,s*(d-6.2)],[x-9,h+foot,s*(d-8)]])
  }
  // Recessed rectangular slots and the three small silver heads beside
  // the black adjusting bosses are visible independently of the caps.
  for(const p of photo.slots){
   const {h,d}=registered(p)
   const corners:Point[]=[[-4,-1.9],[0,-2.2],[4,-1.9],[4.6,0],[4,1.9],[0,2.2],[-4,1.9],[-4.6,0]]
    .map(([dz,dh])=>[1060,h+dh,s*(d+dz)])
   tube(housing,plastic,1.07,corners,true)
   const pocket=new T.BoxGeometry(12*unit,4*unit,8.6*unit)
   housing.add(pocket.translate(...pos(1066,h,s*d).toArray()),seal)
  }
  for(const p of photo.screws){
   const {h,d}=registered(p)
   if(p===photo.screws[2]){
    // The outboard head sits beyond the rounded case. Carry the boss
    // back into the shoulder with a web, closing its forward-facing end.
    const rows=[[1065,1],[1066,2.7],[1076,3.55],[1083,2.5],[1085,.6]]
    housing.add(section(rows.map(([x,r])=>Array.from({length:16},(_,i)=>{
     const a=tau*i/16
     return pos(x,h-3+Math.sin(a)*r,s*(d-7+Math.cos(a)*9.4))
    }))),plastic)
   }
   turn(housing,plastic,h,s*d,[[1086,0],[1086,3.8],[1062,3.8],[1061,3.3],[1061,0]],18)
   turn(housing,bright,h,s*d,[[1061,2.9],[1060,3.25],[1058.9,2.14],[1058.8,0]],18)
   turn(housing,seal,h,s*d,[[1059,1.12],[1058.65,1.1],[1058.65,0]],6)
  }
 }
 // The two halves meet at a recessed lower bridge under the intake.
 for(const h of [232,236,240])tube(housing,plastic,3.85,[[1079,h,23],[1085,h,10],[1087,h,0],[1085,h,-10],[1079,h,-23]])
 // The duct tapers into the steering head, with a through passage and a
 // rolled front lip. Keep this support separate from the moving intake skin.
 const stations=[[912,205,17,14],[943,206,19,15],[971,208,21,14],[989,210,24,14],[997,216,26,17],
  [1008,220,28,21],[1023,221,32,23],[1034,221,35,24],[1037,221,36,24]]
 function passage([x,h,w,r]:number[],inset:number){
  const shape=(t:number)=>Math.sign(t)*Math.abs(t)**.59
  return Array.from({length:36},(_,i)=>{
   const a=tau*i/36
   return pos(x,h+(r-inset)*shape(Math.cos(a)),(w-inset)*shape(Math.sin(a)))
  })
 }
 frame.add(section([...stations.map(p=>passage(p,0)),...stations.slice().reverse().map(p=>passage(p,3))],true),cast)
 for(const {x,h,d,index,sign} of lampSeats){
  const {radius:r,tip,aperture:b,seatRadius:w}=fit
  turn(housing,plastic,h,d,[[1069,6.7],[1059,6.7],[1057,5.8],[1057,0]])
  // The color is a service cue. The photograph cannot resolve the actual
  // length, retention detail or fit tolerance of a locating projection.
  turn(posts,lug,h,d,[[tip,0],[tip,r*.55],[tip+1,r*.82],[tip+3,r],[1054,r],[1056,4.3],[1057,4.3],[1057,0]])
  turn(seats,bush,h,d,[[x-4,b+.8],[x-3,b],[x+3,b],[x+4,b+.8],[x+4,w-.8],[x+3,w],[x-3,w],[x-4,w-.8],[x-4,b+.8]])
  turn(frame,cast,h,d,[[x-2.5,w],[x+2.5,w],[x+2.5,w+1.65],[x-2.5,w+1.65],[x-2.5,w]])
  // Struts join the outer rim, leaving an open bore.
  tube(frame,cast,2.85,index?
    [[x-1,h+6,d-5*sign],[1035,247,sign*24],[1023,243,sign*17]]:
    [[x,h-7,d-5*sign],[1036,198,sign*34],[1022,201,sign*25]])
  if(index)continue
  tube(frame,cast,3.7,[[1039,216,d-4*sign],[1036,225,sign*39],[1038,234,sign*37]])
  tube(frame,cast,3.8,[[1036,201,d],[1033,184,sign*55],[1040,171,sign*65],[1055,154,sign*72],[1070,140,sign*77]])
  tube(frame,cast,2.7,[[1022,200,sign*27],[1020,188,sign*46],[1033,184,sign*55]])
  tube(frame,cast,2.7,[[1028,201,sign*38],[1036,196.5,sign*41],[1046,199.5,sign*41]])
  // Seat the mirror support on the stay. Use the mirror's existing stud
  // axes, not an assumed part-number-specific thickness or stacking order.
  const mount=mirrorMount(sign)
  const axis=new T.Vector3(...mount.axis)
  const line=pos(...mount.front).sub(pos(...mount.rear))
  const half=line.length()*.5
  const basis=new T.Matrix4().makeBasis(line.normalize(),new T.Vector3().crossVectors(axis,line).normalize(),axis)
  const profile=new T.Shape()
  profile.absarc(half,0,6.4,-Math.PI/2,Math.PI/2,false)
  profile.absarc(-half,0,6.4,Math.PI/2,Math.PI*1.5,false)
  profile.closePath()
  for(const x of [-half,half]){
   const hole=new T.Path()
   hole.absarc(x,0,2.55,0,tau,true)
   profile.holes.push(hole)
  }
  const g=new T.ExtrudeGeometry(profile,{depth:4,bevelEnabled:true,bevelThickness:.45,bevelSize:.36,bevelSegments:2,curveSegments:14})
  g.applyMatrix4(basis)
  rubbers.add(g.translate(...pos(...mount.center).addScaledVector(axis,1).toArray()),seal)
 }
 return {housing:housing.finish(),posts:posts.finish(),frame:frame.finish(),seats:seats.finish(),rubbers:rubbers.finish()}
}
