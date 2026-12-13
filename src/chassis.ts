import {creaseNormals} from './crease'

export type Section={id:string,start:number,end:number}
type FrameMesh={id:string,positions:Float32Array,rgb:Float32Array,normals:Float32Array}
export type ChassisInput={
 frame:ArrayBuffer,rows:Section[],rearX:number,rearH:number,mm:number,srgb:Float32Array
}

// Frame positions are stored in twentieths of a registration unit. Convert
// each face without temporary vector objects. The colour ramp comes from
// the same Three.js colour space as the rest of the motorcycle.
export function* chassisSections({frame,rows,rearX,rearH,mm,srgb}:ChassisInput):Generator<FrameMesh>{
 const n=new DataView(frame).getUint32(0,true)
 const raw=new Int16Array(frame,4,n*9),cols=new Uint8Array(frame,4+18*n,n*3)
 for(const {id,start,end} of rows){
  if(start<0||end<start||end>n)throw Error('Invalid chassis range '+id)
  const positions=new Float32Array((end-start)*9),rgb=new Float32Array(positions.length)
  for(let i=start;i<end;i++){
   const r=srgb[cols[3*i]],g=srgb[cols[3*i+1]],b=srgb[cols[3*i+2]]
   for(let j=0;j<9;j+=3){
    const k=i*9+j,offset=k-start*9
    positions[offset]=(raw[k]/20-rearX)*mm
    positions[offset+1]=-(raw[k+1]/20-rearH)*mm
    positions[offset+2]=raw[k+2]/20*mm
    rgb[offset]=r;rgb[offset+1]=g;rgb[offset+2]=b
   }
  }
  yield {id,positions,rgb,normals:creaseNormals(positions,.66)}
 }
}

declare const FRAME_WORKER:string|undefined

// The side build supplies one same-origin, content-hashed worker. Retain
// the source buffer for the main-thread fallback if loading it fails.
export function prepareChassis(input:ChassisInput,signal?:AbortSignal):Promise<FrameMesh[]|null>|null{
 if(typeof FRAME_WORKER!=='string'||typeof Worker==='undefined'||signal?.aborted)return null
 let worker:Worker
 try{worker=new Worker(FRAME_WORKER)}catch{return null}
 return new Promise(resolve=>{
  const fallback=()=>finish(null)
  const timeout=setTimeout(fallback,5000)
  function finish(result:FrameMesh[]|null){
   clearTimeout(timeout)
   signal?.removeEventListener('abort',fallback)
   worker.terminate()
   resolve(result)
  }
  signal?.addEventListener('abort',fallback,{once:true})
  worker.onmessage=e=>finish(e.data)
  worker.onerror=e=>{e.preventDefault();fallback()}
  worker.onmessageerror=fallback
  try{worker.postMessage(input)}catch{fallback()}
 })
}
