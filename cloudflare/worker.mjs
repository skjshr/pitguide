const host = 'pitguide.skjshr.com'
const garage = '/triumph/daytona-675r/2014/'
const openingGuide = ''
const chunk = 690000
const staticWindow = 3
function reject(status, extra = {}) {
  return new Response(null,{status,headers:{'Cache-Control':'no-store', ...extra}})
}
export default {
 async fetch(req, env) {
  const url = new URL(req.url)
  if (url.hostname !== host) return reject(404)
  if (!['GET','HEAD'].includes(req.method)) return reject(405,{Allow:'GET, HEAD'})

  const path = url.pathname
  if (path === garage.slice(0,-1)) return Response.redirect('https://'+host+garage+url.search,308)
  const file = path==='/' || path==='/index.html' ? 'garage.html' :
    path.startsWith(garage) ? path.slice(garage.length)||'index.html' : ''
  if (!Object.hasOwn(files,file)) return reject(404)
  const {s:size,sha,type} = files[file]
  const headers = new Headers({
    'Content-Type':type + (/^text\//.test(type)?'; charset=utf-8':''),
    'Cache-Control':/^cad\/[^/]+\.[a-f0-9]{16}\.gz$/.test(file)?
      'public, max-age=31536000, immutable':'public, max-age=0, must-revalidate',
    'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:",
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'X-Robots-Tag':'noindex, nofollow','Accept-Ranges':'bytes','ETag':'"'+sha+'"'
  })
  // Start the viewer alongside the menu. Keep the hint out of chapter
  // links and the shared HTML saved by the offline installer.
  if (file==='index.html')headers.append('Vary','Sec-Fetch-Mode')
  if (file==='index.html' && req.headers.get('Sec-Fetch-Mode')==='navigate' &&
      !url.searchParams.has('film') && !req.headers.has('Range')) {
    const studio=Object.keys(files).find(name=>/^studio-[A-Z0-9]{8}\.js$/.test(name))
    // Only the explicit first course starts at removal step one. The menu
    // may resume a different course or installation saved on this device.
    const opening='media/open-off.webp'
    if(openingGuide && url.searchParams.get('guide')===openingGuide && Object.hasOwn(files,opening))
      headers.append('Link','<'+garage+opening+'>; rel=preload; as=image; fetchpriority=high')
    if(studio)headers.append('Link','<'+garage+studio+'>; rel=modulepreload; as=script; fetchpriority=low')
    // Fetch only the small base meshes alongside the viewer. Leave the
    // two large skins behind the first illustration and the step text.
    if(studio)for(const name of Object.keys(files)){
      if(/^cad\/(body|chassis)\.bin\.[a-f0-9]{16}\.gz$/.test(name))
        headers.append('Link','<'+garage+name+'>; rel=preload; as=fetch; crossorigin=anonymous; fetchpriority=low')
    }
  }
  if (req.headers.get('If-None-Match')===headers.get('ETag')) return new Response(null,{status:304,headers})
  let lo=0,hi=size-1,status=200
  const range=req.headers.get('Range')
  if (range && req.method==='GET' && (!req.headers.has('If-Range')||req.headers.get('If-Range')===headers.get('ETag'))) {
    const m=/^bytes=(\d*)-(\d*)$/.exec(range)
    const invalid=()=>reject(416,{'Content-Range':'bytes */'+size})
    if (!m || (!m[1]&&!m[2])) return invalid()
    if (!m[1]) lo=Math.max(0,size-Number(m[2]))
    else {lo=Number(m[1]);if(m[2])hi=Math.min(hi,Number(m[2]))}
    if(lo>hi)return invalid()
    headers.set('Content-Range','bytes '+lo+'-'+hi+'/'+size)
    status=206
  }
  headers.set('Content-Length',String(hi-lo+1))
  if(req.method==='HEAD')return new Response(null,{status,headers})
  const firstIndex=Math.floor(lo/chunk),lastIndex=Math.floor(hi/chunk)
  const readPart=async i=>{
    const key=files[file].prefix+file+(size>chunk?'~'+i:'')
    const value=await env.ASSETS.get(key,'arrayBuffer')
    if(!value)return null
    const block=new Uint8Array(value)
    const from=i===firstIndex?lo%chunk:0
    const to=i===lastIndex?hi-i*chunk+1:chunk
    if(to<=from||block.byteLength<to)return null
    return block.subarray(from,to)
  }

  if(type!=='video/mp4'){
    const readWindow=async start=>{
      const end=Math.min(lastIndex,start+staticWindow-1)
      const parts=await Promise.all(Array.from({length:end-start+1},(_,offset)=>readPart(start+offset)))
      if(parts.some(part=>!part))throw new Error('Asset chunk is missing or incomplete')
      return parts
    }
    const windowResult=async start=>{
      try{return {parts:await readWindow(start)}}
      catch(error){return {error}}
    }

    let current
    try{current=await readWindow(firstIndex)}catch{return reject(503)}
    let cursor=0
    let nextIndex=firstIndex+current.length
    let pending=null
    const prefetch=()=>{
      if(!pending&&nextIndex<=lastIndex){
        const start=nextIndex
        nextIndex=Math.min(lastIndex+1,start+staticWindow)
        pending=windowResult(start)
      }
    }
    const body=new ReadableStream({
      start(controller){
        controller.enqueue(current[cursor])
        current[cursor++]=null
        if(cursor===current.length)prefetch()
      },
      async pull(controller){
        if(cursor>=current.length){
          if(!pending){controller.close();return}
          const result=await pending
          pending=null
          if(result.error){controller.error(result.error);return}
          current=result.parts
          cursor=0
        }
        controller.enqueue(current[cursor])
        current[cursor++]=null
        if(cursor===current.length){
          if(nextIndex<=lastIndex)prefetch()
          else if(!pending)controller.close()
        }
      }
    })
    return new Response(body,{status,headers})
  }

  // Load only the first requested chunk before committing the HTTP status.
  // Remaining chunks are fetched one at a time as the consumer reads.
  let first
  try{first=await readPart(firstIndex)}catch{return reject(503)}
  if(!first)return reject(503)
  let next=firstIndex+1
  const body=new ReadableStream({
    start(controller){
      controller.enqueue(first)
      if(next>lastIndex)controller.close()
    },
    async pull(controller){
      if(next>lastIndex)return
      const index=next++
      try{
        const part=await readPart(index)
        // The response status is already committed after the first chunk; a
        // later miss therefore terminates the body instead of emitting corrupt data.
        if(!part){controller.error(new Error('Asset chunk is missing or incomplete'));return}
        controller.enqueue(part)
        if(next>lastIndex)controller.close()
      }catch(error){controller.error(error)}
    }
  })
  // Workers ignores a manually set Content-Length for arbitrary streams.
  // Give media players the exact length of both the MP4 and each byte range.
  if(headers.get('Content-Type')==='video/mp4' && typeof FixedLengthStream!=='undefined'){
    return new Response(body.pipeThrough(new FixedLengthStream(hi-lo+1)),{status,headers})
  }
  return new Response(body,{status,headers})
 }
}
