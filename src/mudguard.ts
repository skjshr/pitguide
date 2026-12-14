import * as T from 'three'

// Axle-registered profile (x, centre h, half width, edge h). The lateral
// crown, return thickness and ear depth are inferred, not tooling data.
const profile=[
 [979,386,26,398],[998,371,42,400],[1028,355,48,392],
 [1057,346,51,397],[1080,342,53,405],[1099,342,54,399],
 [1109,342,53,395],[1113,342,52,389],[1126,343,50,382],
 [1142,347,45,377],[1162,353,37,372],[1177,359,27,370],[1186,363.4,17,368],
]
const edge=new T.CatmullRomCurve3(profile.map(([x,h,w])=>new T.Vector3(x,h,w)),false,'catmullrom')
const lip=new T.CatmullRomCurve3(profile.map(([x,,,h])=>new T.Vector3(x,h,0)),false,'catmullrom')
type Position=(x:number,h:number,d:number)=>T.Vector3

export function frontGuard(pos:Position){
 const vertices:number[]=[],indices:number[]=[],uv:number[]=[]
 const across=48,along=80,row=across+1,layer=row*(along+1)
 const face=(a:number,b:number,c:number,d:number)=>indices.push(a,b,c,a,c,d)
 for(let side=0;side<=1;side++){
  for(let i=0;i<=along;i++){
   const {x,y:h,z:width}=edge.getPoint(i/along)
   // Between the fork legs the skirt turns in towards the tyre. Preserve
   // the crown heights and the front mounting area. Width is estimated.
   const relief=T.MathUtils.smoothstep(x,975,999)*(1-T.MathUtils.smoothstep(x,1058,1073))
   const w=T.MathUtils.lerp(width,Math.min(width,39.5),relief)
   const drop=lip.getPoint(i/along).y-h
   for(let j=0;j<=across;j++){
    const u=2*j/across-1,a=u*Math.PI*.42
    const z=w*Math.sin(a)/Math.sin(Math.PI*.42)
    // The highlight crosses the skirt well above the diagonal lower edge.
    // Keep the crown clear of the tyre, then roll down outside its shoulder.
    const t=Math.abs(z)/w
    const shoulder=1.9*Math.exp(-(((t-.906)/.057)**2))*Math.min(1,drop/25)
    const fall=(1-Math.cos(a))/(1-Math.cos(Math.PI*.42))
    const y=h+drop*fall*(.42+.58*fall)-shoulder
    const v=pos(x,y+side*1.18,z)
    vertices.push(...v.toArray())
    uv.push(v.x/34,(w*a*1.63)/34)
    const q=side*layer+i*row+j
    if(i&&j){
     if(side)face(q-row-1,q-1,q,q-row)
     else face(q-row-1,q-row,q,q-1)
    }
   }
  }
 }
 for(let j=0;j<across;j++){
  const k=along*row+j
  face(j,j+layer,j+layer+1,j+1)
  face(k,k+1,k+layer+1,k+layer)
 }
 for(let i=0;i<along;i++){
  const j=i*row,k=j+across
  face(j,j+row,j+row+layer,j+layer)
  face(k,k+layer,k+row+layer,k+row)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geo.setIndex(indices)
 geo.computeVertexNormals()
 return geo
}
