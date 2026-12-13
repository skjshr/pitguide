import * as T from 'three'

/**
 * Three.js toCreasedNormals-compatible normals for non-indexed Float32 xyz
 * triangles. Uses a table of first corners and linked face lists to avoid the
 * per-corner string hashes and per-face Vector3/array allocations.
 */
export function crease(geometry:T.BufferGeometry,angle:number):T.BufferGeometry{
 const position=geometry.getAttribute('position')
 if(geometry.index)throw new TypeError('crease expects non-indexed geometry')
 if(!position||position.itemSize!==3||!(position.array instanceof Float32Array))throw new TypeError('crease expects a Float32 xyz position attribute')
 const count=position.count
 if(count%3)throw new RangeError('crease expects complete triangles')

 geometry.setAttribute('normal',new T.BufferAttribute(creaseNormals(position.array,angle),3,false))
 return geometry
}

export function creaseNormals(src:Float32Array,angle:number){
 const count=src.length/3,faceCount=count/3,creaseDot=Math.cos(angle),hashMultiplier=(1+1e-10)*1e2
 // A positive table entry stores one plus the first matching corner. Keep
 // face order stable even when distinct coordinates hash to the same slot.
 let capacity=1
 while(capacity<count*1.5)capacity*=2
 const table=new Int32Array(capacity),mask=capacity-1
 const group=new Int32Array(count),tail=new Int32Array(count),next=new Int32Array(count)
 next.fill(-1)
 const faceX=new Float64Array(faceCount),faceY=new Float64Array(faceCount),faceZ=new Float64Array(faceCount)
 for(let at=0;at<count;at++){
  const k=at*3,hx=~~(src[k]*hashMultiplier),hy=~~(src[k+1]*hashMultiplier),hz=~~(src[k+2]*hashMultiplier)
  let slot=(Math.imul(hx,73856093)^Math.imul(hy,19349663)^Math.imul(hz,83492791))&mask
  while(table[slot]){
   const other=(table[slot]-1)*3
   if(~~(src[other]*hashMultiplier)===hx&&~~(src[other+1]*hashMultiplier)===hy&&~~(src[other+2]*hashMultiplier)===hz)break
   slot=(slot+1)&mask
  }
  if(table[slot]===0)table[slot]=at+1
  const first=table[slot]-1
  if(first!==at)next[tail[first]]=at
  group[at]=first
  tail[first]=at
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
 }

 const normals=new Float32Array(count*3)
 for(let face=0,corner=0;face<faceCount;face++,corner+=3){
  const nx=faceX[face],ny=faceY[face],nz=faceZ[face]
  for(let n=0;n<3;n++){
   const at=corner+n,id=group[at]
   let sx=0,sy=0,sz=0
   for(let link=id;link!==-1;link=next[link]){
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
 return normals
}
