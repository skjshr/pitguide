import {vehicle} from './catalog/vehicle'
import {restoreCad} from './cad-stream'

async function read(path:string,signal?:AbortSignal){
 // Let the small body pattern, frame and 3D runtime lead the larger skins.
 const r=await fetch(path,{signal,priority:path.includes('.glb')?'low':'auto'})
 if(!r.ok)throw new Error(path+' '+r.status)
 return r
}
type Section={id:string,start:number,end:number}
type Body={id:string,side:string,g:string,n:number,t:number}
async function binary(path:string,signal?:AbortSignal,gzip=path.endsWith('.gz')){
 const response=await read(path,signal)
 if(!gzip)return response.arrayBuffer()
 const bytes=await new Response(response.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
 return path.endsWith('.gz')?restoreCad(bytes):bytes
}

// Start the streams while the 3D code is still in flight. Observe rejections
// here as a failed download may settle before the renderer imports.
export function loadCad(signal?:AbortSignal,includeDetail=true,whenVisible?:()=>Promise<void>){
 const a=vehicle.assets
 const shell=Promise.all([binary(a.shell,signal),read(a.index,signal).then(r=>r.json() as Promise<Body[]>)])
 const chassis=Promise.all([binary(a.frame,signal,true),read(a.ranges,signal).then(r=>r.json() as Promise<{sections:Record<string,Section[]>}>)])
 const panels=binary(a.panels,signal)
 const detail=includeDetail?binary(a.detail,signal):null
 for(const p of [shell,chassis,panels,detail])void p?.catch(()=>{})
 return {shell,chassis,panels,detail,whenVisible}
}
export type CadInput=ReturnType<typeof loadCad>
