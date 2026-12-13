import * as T from 'three'

/**
 * Three.js toCreasedNormals-compatible normals for non-indexed Float32 xyz
 * triangles. Uses integer-coordinate maps and linked face lists to avoid the
 * per-corner string hashes and per-face Vector3/array allocations.
 */
export function crease(geometry:T.BufferGeometry,angle:number):T.BufferGeometry{
 const position=geometry.getAttribute('position')
 if(geometry.index)throw new TypeError('crease expects non-indexed geometry')
 if(!position||position.itemSize!==3||!(position.array instanceof Float32Array))throw new TypeError('crease expects a Float32 xyz position attribute')
 const count=position.count
 if(count%3)throw new RangeError('crease expects complete triangles')

 const src=position.array,faceCount=count/3,creaseDot=Math.cos(angle),hashMultiplier=(1+1e-10)*1e2
 const xMap=new Map<number,Map<number,Map<number,number>>>()
 const group=new Int32Array(count)
 const head=new Int32Array(count),tail=new Int32Array(count),next=new Int32Array(count)
 head.fill(-1);tail.fill(-1);next.fill(-1)
 const faceX=new Float64Array(faceCount),faceY=new Float64Array(faceCount),faceZ=new Float64Array(faceCount)
 let pointCount=0
 const point=(x:number,y:number,z:number)=>{
  const hx=~~(x*hashMultiplier),hy=~~(y*hashMultiplier),hz=~~(z*hashMultiplier)
  let ym=xMap.get(hx);if(!ym)xMap.set(hx,ym=new Map())
  let zm=ym.get(hy);if(!zm)ym.set(hy,zm=new Map())
  let id=zm.get(hz)
  if(id===undefined){id=pointCount++;zm.set(hz,id)}
  return id
 }
 for(let face=0,corner=0;face<faceCount;face++,corner+=3){
  const a=corner*3,b=a+3,c=a+6
  const ax=src[a],ay=src[a+1],az=src[a+2]
  const bx=src[b],by=src[b+1],bz=src[b+2]
  const cx=src[c],cy=src[c+1],cz=src[c+2]
  const v1x=cx-bx,v1y=cy-by,v1z=cz-bz,v2x=ax-bx,v2y=ay-by,v2z=az-bz
  let nx=v1y*v2z-v1z*v2y,ny=v1z*v2x-v1x*v2z,nz=v1x*v2y-v1y*v2x
  const length=Math.sqrt(nx*nx+ny*ny+nz*nz),inv=1/(length||1)
  nx*=inv;ny*=inv;nz*=inv
  faceX[face]=nx;faceY[face]=ny;faceZ[face]=nz
  for(let n=0;n<3;n++){
   const at=corner+n,offset=at*3,id=point(src[offset],src[offset+1],src[offset+2])
   group[at]=id
   if(head[id]===-1)head[id]=at
   else next[tail[id]]=at
   tail[id]=at
  }
 }

 const normals=new Float32Array(count*3)
 for(let face=0,corner=0;face<faceCount;face++,corner+=3){
  const nx=faceX[face],ny=faceY[face],nz=faceZ[face]
  for(let n=0;n<3;n++){
   const at=corner+n,id=group[at]
   let sx=0,sy=0,sz=0
   for(let link=head[id];link!==-1;link=next[link]){
    const other=(link/3)|0
    if(nx*faceX[other]+ny*faceY[other]+nz*faceZ[other]>creaseDot){
     sx+=faceX[other];sy+=faceY[other];sz+=faceZ[other]
    }
   }
   const sumLength=Math.sqrt(sx*sx+sy*sy+sz*sz),scale=1/(sumLength||1)
   sx*=scale;sy*=scale;sz*=scale
   normals[at*3]=sx;normals[at*3+1]=sy;normals[at*3+2]=sz
  }
 }
 geometry.setAttribute('normal',new T.BufferAttribute(normals,3,false))
 return geometry
}
