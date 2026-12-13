// Build a restricted guide without changing the main build or the running capture server.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir, readFile, copyFile, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {build} from 'esbuild'
import {writeOfflineWorker} from './offline.mjs'

const out='.local/side-release'
const json=async file=>JSON.parse(await readFile(file,'utf8'))
const vehicle=await json('vehicles/daytona-675r-2014/vehicle.json')
const scope=vehicle.route+'side/'
const master=await json('vehicles/daytona-675r-2014/procedures.json')
const course=master.courses.find(g=>g.key==='side')
const ids=new Set([...course.off,...course.on])
const steps=master.steps.filter(row=>ids.has(row.id))
const delivered=await json('out/files.json')
const movie=await json('out/media/chapters.json')
const shortcuts=await json('vehicles/daytona-675r-2014/film-focus.json')
const seen=new Set()
for(const phase of ['off','on']){
  const chapters=movie.phases[phase].chapters
  assert.deepEqual(chapters.map(c=>c.id),course[phase])
  for(const [id,label] of shortcuts[phase]){
    assert.ok(course[phase].includes(id) && !seen.has(id) && label.trim(), 'Invalid film shortcut: '+id)
    seen.add(id)
  }
  for(const c of chapters)assert.equal(c.title,steps.find(row=>row.id===c.id).title)
}
assert.equal(steps.length,39)
const base=['bench.css','hero.webp','mark.svg','index.html',...Object.values(vehicle.assets)]
const offline=[...base,'bench.js','media.js']
const media=['media/off.mp4','media/on.mp4','media/chapters.json','media/preview.webp']
await Promise.all(['cad','media'].map(f=>mkdir(path.join(out,f),{recursive:true})))
await Promise.all([
  ...base.map(f=>copyFile('public/'+f,path.join(out,f))),
  ...media.map(f=>copyFile('out/'+f,path.join(out,f))),
  build({entryPoints:['src/bench.ts'],outdir:out,bundle:true,format:'iife',target:'es2020',minify:true,legalComments:'inline',
    plugins:[{name:'only-approved-steps',setup(b){
      b.onLoad({filter:/[\\/]procedures\.json$/},()=>({contents:JSON.stringify({courses:[course],steps}),loader:'json'}))
    }}]})
])
await writeOfflineWorker(true,{out,scope,assets:offline,cachePrefix:'pitguide-side-2014-'})
// Retain the current garage and both legacy URLs. Change only the primary CTA.
const garage=execFileSync('git',['show','b547cdd:out/garage.html'],{encoding:'utf8'})
const cta='<a class="action" href="'+vehicle.route+'">'
assert.equal(garage.split(cta).length,2)
const home=garage.replace(cta,'<a class="action" href="'+scope+'">').replace('整備手順\n','カウル脱着\n')
  .replace('</style>',`@media (orientation: landscape) and (min-width: 831px) and (max-width: 1000px) and (max-height: 450px) {
  :root { --gutter: 20px; }
  .bar { height: 54px; }
  .headline { padding-block: 10px 8px; }
  .vehicle { padding-block: 12px; }
  .title, .details { padding-left: clamp(18px, 3vw, 28px); }
  .make { margin-bottom: 8px; }
  .spec { margin-top: 10px; font-size: .8rem; }
  .actions { gap: 8px; margin-top: 10px; }
  .action { min-height: 48px; gap: 5px; font-size: .86rem; }
  .photo { width: 103%; margin-left: -3%; }
  .photo img { height: 208px; object-fit: contain; }
  footer { padding-block: 10px 14px; }
}</style>`)
  .replaceAll(vehicle.route+'hero.webp',scope+'hero.webp')
  .replace('右側面','右前方')
  .replace('純正外装 10部位<span></span>整備動画 4本','カウル脱着 39工程<span></span><a href="'+vehicle.route+'" style="display:inline-flex;align-items:center;min-height:44px;color:inherit;text-decoration:underline;text-underline-offset:4px">全外装メニュー</a>')
assert.ok(home.includes('カウル脱着'))
await writeFile(path.join(out,'garage.html'),home)
const files={}
for(const file of [...offline,...media,'sw.js','garage.html'].sort()){
  const bytes=await readFile(path.join(out,file))
  assert.ok(bytes.length && delivered[file]?.type)
  const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
  if(media.includes(file))assert.equal(sha,delivered[file].sha)
  files[file]={s:bytes.length,type:delivered[file].type,sha,prefix:'bench-'+sha.slice(0,12)+'/'}
}
await writeFile(path.join(out,'files.json'),JSON.stringify(files,null,2)+'\n')
const worker=await readFile('cloudflare/worker.mjs','utf8')
assert.ok(worker.includes("const garage = '"+vehicle.route+"'"))
const scoped=worker.replace("const garage = '"+vehicle.route+"'","const garage = '"+scope+"'")
await writeFile(path.join(out,'side.mjs'),'const files = '+JSON.stringify(files)+'\n'+scoped)
console.log('Side release ready',scope,steps.length,'steps;',Object.keys(files).length,'files')
