// Only the side release uses this transport filter. The uncompressed master
// GLBs, the capture build and their typed attributes retain their native layout.
export function restoreCad(input:ArrayBuffer):ArrayBuffer {
 const bytes=new Uint8Array(input)
 if(bytes.length<8||bytes[0]!==80||bytes[1]!==71||bytes[2]!==1)throw Error('Invalid CAD transport')
 const stride=bytes[3],prefix=new DataView(input).getUint32(4,true)
 const size=bytes.length-8
 if(!stride||stride>32||prefix>=size)throw Error('Invalid CAD layout')
 const out=new Uint8Array(size)
 out.set(bytes.subarray(8,8+prefix))
 let src=8+prefix
 for(let lane=0;lane<stride;lane++){
  let value=0
  for(let i=prefix+lane;i<size;i+=stride){
   value=(value+bytes[src++])&255
   out[i]=value
  }
 }
 return out.buffer
}
