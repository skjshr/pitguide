import worker from '../worker.mjs'
import { readFileSync as read } from 'node:fs'

import assert from 'node:assert/strict'
const files=JSON.parse(read('files.json'))
const env={ASSETS:{async get(key){
 const [file,index]=key.slice(key.indexOf('/')+1).split('~')
 assert.ok(key.startsWith(files[file].prefix))
 if(file.startsWith('fig/'))assert.ok(key.startsWith('studio-v2/'))
 const raw=read('out/'+file)
 const start=Number(index||0)*690000
 return raw.buffer.slice(raw.byteOffset+start,raw.byteOffset+Math.min(raw.length,start+690000))
}}}
const get=(path,headers={},method='GET')=>worker.fetch(new Request('https://pitguide.skjshr.com'+path,{method,headers}),env)
const prefix='/triumph/daytona-675r/2014/'
assert.equal((await get('/unknown')).status,404)
assert.equal((await get('/',{}, 'POST')).status,405)
assert.equal((await get(prefix.slice(0,-1))).status,308)
for(const file in files){
 const path=file==='garage.html'?'/':prefix+(file==='index.html'?'':file)
 const r=await get(path)
 assert.equal(r.status,200)
 assert.equal(r.headers.get('etag'), '"'+files[file].sha+'"')
 assert.ok(read('out/'+file).equals(Buffer.from(await r.arrayBuffer())),file)
}
const r=await get(prefix+'side-guide.mp4',{range:'bytes=689970-690100'})
assert.equal(r.status,206)
assert.ok(read('out/side-guide.mp4').subarray(689970,690101).equals(Buffer.from(await r.arrayBuffer())))
assert.equal((await get(prefix+'side-guide.mp4',{range:'bytes=9000000-'})).status,416)
console.log('PASS',Object.keys(files).length,'full files, redirects, range requests')

for(const path of ['/v1/fig/three.png', prefix+'v1/app.js',prefix+'../fig/three.png',prefix+'__proto__'])assert.equal((await get(path)).status,404)
