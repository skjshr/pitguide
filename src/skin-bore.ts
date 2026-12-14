import * as T from 'three'

// Remove the convex bore from an indexed, curved skin. Clip each nearby
// triangle once per half-plane, emitting its outside pieces and carrying
// the inside on to the next plane. All untouched vertex normals survive.
export function skinBore(geometry:T.BufferGeometry,centre:T.Vector3,radius:number) {
 const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal')
 const faces=geometry.getIndex()!
 const points=Array.from(p.array),normals=Array.from(n.array),out:number[]=[]
 const planes=Array.from({length:32},(_,i)=>{
  const a=i*Math.PI/16
  return [Math.cos(a),Math.sin(a)]
 })
 for(let k=0;k<faces.count;k+=3){
  const a=faces.getX(k),b=faces.getX(k+1),c=faces.getX(k+2)
  if(Math.min(p.getX(a),p.getX(b),p.getX(c))>centre.x+radius*1.01||
   Math.max(p.getX(a),p.getX(b),p.getX(c))<centre.x-radius*1.01||
   Math.min(p.getY(a),p.getY(b),p.getY(c))>centre.y+radius*1.01||
   Math.max(p.getY(a),p.getY(b),p.getY(c))<centre.y-radius*1.01){
   out.push(a,b,c);continue
  }
  let poly=[a,b,c]
  for(const [dx,dy] of planes){
   const inside:number[]=[],outside:number[]=[]
   const distance=(i:number)=>dx*(points[3*i]-centre.x)+dy*(points[3*i+1]-centre.y)-radius
   let prev=poly.at(-1)!,u=distance(prev)
   for(const i of poly){
    const v=distance(i)
    if((u>0)!==(v>0)){
     const t=u/(u-v),j=points.length/3
     for(const attribute of [points,normals])for(let q=0;q<3;q++)
      attribute.push(T.MathUtils.lerp(attribute[3*prev+q],attribute[3*i+q],t))
     inside.push(j);outside.push(j)
    }
    if(v>0)outside.push(i)
    else inside.push(i)
    u=v;prev=i
   }
   for(let j=2;j<outside.length;j++)out.push(outside[0],outside[j-1],outside[j])
   if(inside.length<3)break
   poly=inside
  }
 }
 geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
 geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
 geometry.normalizeNormals()
 geometry.setIndex(out)
}
