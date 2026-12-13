const host = 'pitguide.skjshr.com'
const garage = '/triumph/daytona-675r/2014/'
const chunk = 690000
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
    'Cache-Control':'public, max-age=0, must-revalidate',
    'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:",
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'X-Robots-Tag':'noindex, nofollow','Accept-Ranges':'bytes','ETag':'"'+sha+'"'
  })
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
  const blocks=[]
  for(let i=Math.floor(lo/chunk);i<=Math.floor(hi/chunk);i++){
    const key=files[file].prefix+file+(size>chunk?'~'+i:'')
    blocks.push(env.ASSETS.get(key,'arrayBuffer'))
  }
  const values=await Promise.all(blocks)
  if(values.some(x=>!x))return reject(503)
  if(values.length===1 && status===200 && values[0].byteLength===size)return new Response(values[0],{headers})
  const result=new Uint8Array(hi-lo+1)
  let at=0
  for(let i=0;i<values.length;i++){
    const offset=i===0?lo%chunk:0
    const bytes=new Uint8Array(values[i]).subarray(offset,offset+result.length-at)
    result.set(bytes,at);at+=bytes.length
  }
  return at===result.length?new Response(result,{status,headers}):reject(503)
 }
}
