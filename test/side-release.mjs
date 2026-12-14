// Run after the limited build. Exercise the exact routing module and generated
// Worker against real local asset bytes, with a sentinel for legacy URLs.
import assert from 'node:assert/strict'
import {readFile, copyFile, writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

const out='.local/side-release/'
const files=JSON.parse(await readFile(out+'files.json','utf8'))
const {build}=await import('esbuild')
const compiled=await build({entryPoints:['src/cad-stream.ts'],format:'esm',write:false})
const {restoreCad}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
const vehicle=JSON.parse(await readFile('vehicles/daytona-675r-2014/vehicle.json','utf8'))
assert.throws(()=>restoreCad(new ArrayBuffer(4)),/transport/)
const blocks=new Map()
const expected=['bench.css','bench.js','cad.html','cad/chassis-groups.json','cad/index.json','garage.html','hero.webp','locator.webp','index.html',
  'mark.svg','media.js','media/chapters.json','media/off.mp4','media/on.mp4','media/preview.webp','sw.js']
const guides=JSON.parse(await readFile('vehicles/daytona-675r-2014/guides.json','utf8'))
const series=JSON.parse(await readFile('vehicles/daytona-675r-2014/film-series.json','utf8'))
const extras=guides.slice(1).filter(k=>!series[k]).map(k=>'media/guides/'+k+'/')
const variants=Object.keys(series).flatMap(k=>['R','L'].map(side=>'media/guides/'+k+'/'+side+'-'))
for(const prefix of variants)expected.push(prefix+'off.mp4',prefix+'on.mp4')
const offline=await readFile(out+'sw.js','utf8')
const mediaCode=await readFile(out+'media.js','utf8')
const movie=JSON.parse(mediaCode.split('\n')[0].slice('window.pitMovies='.length,-1))
const allTiles=movie.previews.flatMap(p=>p.tiles).sort((a,b)=>a-b)
assert.deepEqual(allTiles,Array.from({length:movie.phases.off.chapters.length+movie.phases.on.chapters.length},(_,i)=>i))
assert.ok(!offline.includes('"./media/preview.webp"'),'do not download the legacy sheet a second time')
const shortcuts=JSON.parse(await readFile('vehicles/daytona-675r-2014/film-focus.json','utf8'))[guides[0]]
for(const {file,tiles} of movie.previews){
  const name='media/'+file
  expected.push(name)
  assert.ok(offline.includes('"./'+name+'"'))
  if(file==='steps.webp')continue
  const phase=file==='open-off.webp'?'off':'on'
  const offset=phase==='off'?0:movie.phases.off.chapters.length
  const chapters=movie.phases[phase].chapters
  assert.deepEqual(tiles.map(i=>chapters[i-offset].id),[chapters[0].id,...shortcuts[phase].map(([id])=>id)])
  assert.ok(files[name].s<files['media/preview.webp'].s/4,'opening image budget')
}
const page=await readFile(out+'index.html','utf8')
const entry=await readFile(out+'bench.js','utf8')
assert.ok(page.includes('<script type="module" src="bench.js">'))
const modules=['chunk','studio'].map(label=>{
  const filenames=Object.keys(files).filter(name=>new RegExp('^'+label+'-[A-Z0-9]{8}\\.js$').test(name))
  assert.equal(filenames.length,1,label+' should have a single revision')
  const [file]=filenames
  assert.ok(offline.includes('"./'+file+'"'),file+' must be available offline')
  assert.equal(files[file].type,'text/javascript')
  assert.equal(page.includes('href="'+file+'"'),label==='chunk','only the shared menu data is preloaded')
  assert.ok(entry.includes('./'+file),'entry must reference '+file)
  return file
})
assert.ok(entry.includes('import("./'+modules[1]+'")'),'3D is loaded on demand')
expected.push(...modules)
const diagram=await readFile(out+'cad.html','utf8')
assert.ok(offline.includes('"./cad.html"'))
assert.ok(diagram.includes('<body class="diagram" data-scoped>'))
assert.ok(diagram.includes('<script type="module" src="'+modules[1]+'">'))
assert.ok(!diagram.includes('diagram.js'))
const workers=Object.keys(files).filter(f=>/^frame-[a-f0-9]{16}\.js$/.test(f))
assert.equal(workers.length,1)
const [frameWorker]=workers
const workerCode=await readFile(out+frameWorker)
assert.equal(frameWorker,'frame-'+createHash('sha256').update(workerCode).digest('hex').slice(0,16)+'.js')
assert.equal(files[frameWorker].type,'text/javascript')
assert.ok(offline.includes('"./'+frameWorker+'"'))
assert.ok((await readFile(out+modules[1],'utf8')).includes('./'+frameWorker))
assert.ok(!page.includes(frameWorker)&&!entry.includes(frameWorker),'direct films should not preload the worker')
expected.push(frameWorker)
for (const dir of extras){
  expected.push(dir+'off.mp4',dir+'on.mp4',dir+'preview.webp')
  assert.ok(offline.includes(dir+'preview.webp'))
}
assert.ok(!offline.includes('.mp4'))
const packedCad=Object.keys(files).filter(file=>/^cad\/(?:body\.bin|chassis\.bin|detail\.glb|fairing\.glb)\.[a-f0-9]{16}\.gz$/.test(file))
assert.equal(packedCad.length,4,'files.json must contain exactly four SHA256-named compressed CAD assets')
assert.deepEqual(packedCad.map(file=>file.split('/')[1].replace(/\.[a-f0-9]{16}\.gz$/,'')).sort(),
  ['body.bin','chassis.bin','detail.glb','fairing.glb'])
expected.push(...packedCad)
assert.deepEqual(Object.keys(files),expected.sort())
for(const [file,entry] of Object.entries(files)){
  const bytes=await readFile(out+file)
  assert.equal(entry.s,bytes.length)
  assert.equal(entry.sha,createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'))
  assert.equal(entry.prefix,'bench-'+entry.sha.slice(0,12)+'/')
  const cad=/^cad\/(body\.bin|chassis\.bin|detail\.glb|fairing\.glb)\.([a-f0-9]{16})\.gz$/.exec(file)
  if(cad){
    assert.equal(cad[2],createHash('sha256').update(bytes).digest('hex').slice(0,16),file+' filename SHA256')
    const publicBytes=await readFile('public/cad/'+cad[1])
    const raw=gunzipSync(bytes)
    const restored=Buffer.from(restoreCad(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)))
    if(cad[1]==='body.bin'){
      const parts=JSON.parse(await readFile('public/cad/index.json','utf8'))
      assert.equal(restored.length,publicBytes.length)
      let start=0
      const kept=new Set()
      for(const {id,n,t} of parts){
        const end=start+6*(n+t)
        if(vehicle.legacyShellMeshes.includes(id)){
          assert.ok(restored.subarray(start,end).equals(publicBytes.subarray(start,end)),id+' used mesh changed')
          kept.add(id)
        }else assert.ok(restored.subarray(start,end).every(b=>!b),id+' unused mesh transmitted')
        start=end
      }
      assert.equal(start,restored.length)
      assert.deepEqual([...kept].sort(),['trim'])
    }else{
      const original=cad[1]==='chassis.bin'?gunzipSync(publicBytes):publicBytes
      assert.ok(restored.equals(original),file+' restored bytes must equal authoring data')
    }
  }
  for(let start=0;start<bytes.length;start+=690000){
    blocks.set(entry.prefix+file+(bytes.length>690000?'~'+(start/690000):''),bytes.subarray(start,start+690000))
  }
}
const env={ASSETS:{async get(k){assert.ok(blocks.has(k),k);return blocks.get(k)}}}
await copyFile('cloudflare/side-entry.mjs',out+'test-entry.mjs')
await writeFile(out+'original.mjs','export default {fetch(r){return new Response(new URL(r.url).pathname,{status:202})}}')
const {default:worker}=await import(pathToFileURL(resolve(out,'test-entry.mjs')))
const request=(p,init)=>worker.fetch(new Request('https://pitguide.skjshr.com'+p,init),env)
const route='/triumph/daytona-675r/2014/'
const side=route+'side/'
for(const p of [route,route+'cad.html',route+'side-guide.mp4',route+'hero.webp',route+'mark.svg',route+'sideways/']){
  const r=await request(p)
  assert.equal(r.status,202)
  assert.equal(await r.text(),p)
}
assert.equal((await request(side.slice(0,-1))).status,308)
assert.ok((await (await request('/')).text()).includes('href="'+side+'"'))
for(const p of [side,side+'?guide=side',side+'cad.html?part=tail&side=R&piece=tailR',side+'bench.js',side+'sw.js'])assert.equal((await request(p)).status,200)
for(const p of ['worker.mjs','files.json','side.mjs','diagram.js','cad/Daytona675R-reference.zip','original.mjs','media/all.mp4','.local/'])assert.equal((await request(side+p)).status,404)
assert.equal((await request(side,{method:'POST'})).status,405)
const navigate={headers:{'Sec-Fetch-Mode':'navigate'}}
const meshPreloads=packedCad.filter(name=>name.includes('.bin.')).map(name=>
  '<'+side+name+'>; rel=preload; as=fetch; crossorigin=anonymous; fetchpriority=low')
assert.equal(meshPreloads.length,2)
const studioPreload=['<'+side+modules[1]+'>; rel=modulepreload; as=script; fetchpriority=low',...meshPreloads].join(', ')
const openingPreload='<'+side+'media/open-off.webp>; rel=preload; as=image; fetchpriority=high'
for(const path of [side,side+'index.html',side+'?guide=rad']){
  const response=await request(path,navigate)
  assert.equal(response.headers.get('vary'),'Sec-Fetch-Mode')
  assert.equal(response.headers.get('link'),studioPreload,
    path+': ordinary navigation preloads the viewer and the two base meshes')
}
for(const path of [side+'?guide=side',side+'index.html?guide=side',side+'?x=1&guide=side']){
  const response=await request(path,navigate)
  assert.equal(response.headers.get('vary'),'Sec-Fetch-Mode')
  assert.equal(response.headers.get('link'),openingPreload+', '+studioPreload,
    path+': exact guide=side navigation preloads the first preview before the studio module')
}
for(const path of ['/','/?guide=side',route,side+'?film=',side+'?film=fairing-hook-off-r',
  side+'?guide=side&film=fairing-hookin-l',side+'sw.js']){
  assert.equal((await request(path,navigate)).headers.get('link'),null)
}
for(const path of [side+'?guide=SIDE']){
  assert.equal((await request(path,navigate)).headers.get('link'),studioPreload,
    path+': other guide values must not preload the opening image')
}
for(const path of [side+'?guide=side',side+'index.html?guide=side']){
  assert.equal((await request(path)).headers.get('link'),null,path+': non-navigation request gets no preload')
}
assert.equal((await request(side+'?guide=side',{headers:{'Sec-Fetch-Mode':'cors'}})).headers.get('link'),null,
  'same-origin subresource request gets no preload')
assert.equal((await request(side)).headers.get('link'),null,'offline install must not save a preload for film links')
for(const file of packedCad){
  const response=await request(side+file)
  assert.equal(response.status,200,file+' GET')
  assert.equal(response.headers.get('cache-control'),'public, max-age=31536000, immutable',file+' immutable cache')
  assert.equal(Number(response.headers.get('content-length')),files[file].s,file+' content length')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(out+file),file+' GET bytes')
}
for(const file of ['index.html','cad.html','garage.html','bench.js','media.js',...modules]){
  const response=await request(side+file)
  assert.equal(response.status,200,file+' GET')
  assert.equal(response.headers.get('cache-control'),'public, max-age=0, must-revalidate',file+' revalidation cache')
  const etag=response.headers.get('etag')
  assert.ok(etag,file+' ETag')
  const revalidated=await request(side+file,{headers:{'If-None-Match':etag}})
  assert.equal(revalidated.status,304,file+' conditional revalidation')
  assert.equal(revalidated.headers.get('cache-control'),'public, max-age=0, must-revalidate',file+' 304 cache')
}
// Node lacks the Workers stream. Check the advertised byte count against what
// the worker actually writes, including the two-byte media probe.
const lengths=[]
globalThis.FixedLengthStream=class extends TransformStream {
  constructor(length){
    let written=0
    super({
      transform(chunk,controller){written+=chunk.byteLength;controller.enqueue(chunk)},
      flush(){assert.equal(written,length);lengths.push(length)}
    })
  }
}
const sources=['media/',...extras,...variants]
for(const dir of sources)for(const phase of ['off','on']){
  const path=dir+phase+'.mp4'
  const probe=await request(side+path,{headers:{Range:'bytes=0-1'}})
  assert.equal(probe.status,206)
  assert.equal((await probe.arrayBuffer()).byteLength,2)
  const r=await request(side+path,{headers:{Range:'bytes=689974-690113'}})
  assert.equal(r.status,206)
  assert.equal(r.headers.get('content-type'),'video/mp4')
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),(await readFile(out+path)).subarray(689974,690114))
}
assert.deepEqual(lengths,sources.flatMap(()=>[2,140,2,140]))
console.log('PASS side routing, movie ranges, legacy URLs, allowlist and hashes:',blocks.size,'KV blocks')
