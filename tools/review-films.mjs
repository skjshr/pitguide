import {build} from 'esbuild'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {guideMedia} from './guide-media.mjs'

// This opt-in preview does not add the exterior draft films to out/files.json
// or to the service worker cache. It is safe to refresh while capturing a
// different guide in the regular local player.
const out='.local/film-review'
const {courses}=JSON.parse(await readFile('vehicles/daytona-675r-2014/procedures.json','utf8'))
const requested=process.argv.slice(2)
const keys=requested.length?requested:courses.map(c=>c.key).filter(k=>k!=='side')
const entries=await Promise.all(keys.map(async k=>[k,await guideMedia(k)]))
const films=Object.fromEntries(entries)
await mkdir(out,{recursive:true})
await build({entryPoints:['src/bench.ts'],outdir:out,bundle:true,format:'iife',target:'es2020',minify:true,legalComments:'inline'})
const media=await readFile('out/media.js','utf8')
await writeFile(out+'/media.js',media+'\nwindow.pitGuideFilms='+JSON.stringify(films)+';\n')
await writeFile(out+'/keys.json',JSON.stringify(Object.keys(films)))
console.log('Validated '+entries.length+' supplemental movie pairs. Run python tools/preview.py --films')
