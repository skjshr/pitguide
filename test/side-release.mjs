// Run after the limited build. Exercise the exact routing module and generated
// Worker against real local asset bytes, with a sentinel for legacy URLs.
import assert from 'node:assert/strict'
import {readFile, copyFile, writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

const out='.local/side-release/'
const files=JSON.parse(await readFile(out+'files.json','utf8'))
const blocks=new Map()
const expected=['bench.css','bench.js','cad/body.bin','cad/chassis-groups.json','cad/chassis.bin',
  'cad/detail.glb','cad/fairing.glb','cad/index.json','garage.html','hero.webp','index.html',
  'mark.svg','media.js','media/chapters.json','media/off.mp4','media/on.mp4','media/preview.webp','sw.js']
const guides=JSON.parse(await readFile('vehicles/daytona-675r-2014/guides.json','utf8'))
const extras=guides.slice(1).map(k=>'media/guides/'+k+'/')
const offline=await readFile(out+'sw.js','utf8')
for (const dir of extras){
  expected.push(dir+'off.mp4',dir+'on.mp4',dir+'preview.webp')
  assert.ok(offline.includes(dir+'preview.webp'))
}
assert.ok(!offline.includes('.mp4'))
assert.deepEqual(Object.keys(files),expected.sort())
for(const [file,entry] of Object.entries(files)){
  const bytes=await readFile(out+file)
  assert.equal(entry.s,bytes.length)
  assert.equal(entry.sha,createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'))
  assert.equal(entry.prefix,'bench-'+entry.sha.slice(0,12)+'/')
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
for(const p of [side,side+'?guide=side',side+'bench.js',side+'sw.js'])assert.equal((await request(p)).status,200)
for(const p of ['worker.mjs','files.json','side.mjs','cad.html','original.mjs','media/all.mp4','.local/'])assert.equal((await request(side+p)).status,404)
assert.equal((await request(side,{method:'POST'})).status,405)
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
for(const dir of ['media/',...extras])for(const phase of ['off','on']){
  const path=dir+phase+'.mp4'
  const probe=await request(side+path,{headers:{Range:'bytes=0-1'}})
  assert.equal(probe.status,206)
  assert.equal((await probe.arrayBuffer()).byteLength,2)
  const r=await request(side+path,{headers:{Range:'bytes=689974-690113'}})
  assert.equal(r.status,206)
  assert.equal(r.headers.get('content-type'),'video/mp4')
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),(await readFile(out+path)).subarray(689974,690114))
}
assert.deepEqual(lengths,guides.flatMap(()=>[2,140,2,140]))
console.log('PASS side routing, movie ranges, legacy URLs, allowlist and hashes:',blocks.size,'KV blocks')
