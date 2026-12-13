// Local-only bridge. No GLB, private photos or Blender inputs are uploaded.
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
const base=resolve('render')
await mkdir(base,{recursive:true})
const viewer=await build({entryPoints:['tools/blender/bridge.ts'],bundle:true,format:'iife',write:false})
const browser=await chromium.launch({channel:'chromium'})
try{
 const p=await browser.newPage()
 p.on('pageerror',e=>console.error(e))
 await p.route('**/*',async r=>{
  const key=new URL(r.request().url()).pathname
  if(key==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Pit Guide / Blender</title>'})
  if(!/^\/cad\/[\w.-]+$/.test(key))return r.abort()
  const file=key==='/cad/fairing.glb'?'render/master.glb':'public'+key
  await r.fulfill({body:await readFile(file)})
 })
 await p.goto('http://127.0.0.1/')
 await p.addScriptTag({content:viewer.outputFiles[0].text})
 const bytes=await p.evaluate(async()=>{window.exported=await window.prepare();return window.exported.length})
 const buffers=[]
 for(let offset=0;offset<bytes;offset+=524288){
  const value=await p.evaluate(n=>window.exported.chunk(n),offset)
  buffers.push(Buffer.from(value,'base64'))
 }
 await writeFile(resolve(base,'bike.glb'),Buffer.concat(buffers))
 await writeFile(resolve(base,'tracks.json'),await p.evaluate(()=>JSON.stringify(window.exported.data)))
 console.log('Blender bridge',bytes,'bytes + 2 procedure tracks')
}finally{await browser.close()}
