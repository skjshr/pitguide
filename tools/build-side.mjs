// Build a restricted guide without changing the main build or the running capture server.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {mkdir, readFile, copyFile, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {build} from 'esbuild'
import {writeOfflineWorker} from './offline.mjs'
import {guideMedia} from './guide-media.mjs'
import {generatePreviews} from './previews.mjs'

const out='.local/side-release'
const json=async file=>JSON.parse(await readFile(file,'utf8'))
const vehicle=await json('vehicles/daytona-675r-2014/vehicle.json')
const scope=vehicle.route+'side/'
const master=await json('vehicles/daytona-675r-2014/procedures.json')
const keys=await json('vehicles/daytona-675r-2014/guides.json')
const notes=await json('vehicles/daytona-675r-2014/preparation.json')
const preparation=Object.fromEntries(keys.map(key=>{
  assert.ok(notes[key], 'Missing preparation for '+key)
  return [key,notes[key]]
}))
assert.equal(keys[0],'side')
assert.equal(new Set(keys).size,keys.length)
const courses=keys.map(k=>master.courses.find(g=>g.key===k))
const ids=new Set(courses.flatMap(g=>[...g.off,...g.on]))
const steps=master.steps.filter(row=>ids.has(row.id))
const delivered=await json('out/files.json')
const mainMovie=await json('out/media/chapters.json')
const collection=Object.fromEntries(await Promise.all(keys.slice(1).map(async k=>[k,await guideMedia(k)])))
const shortcuts=await json('vehicles/daytona-675r-2014/film-focus.json')
const seen=new Set()
for(const course of courses)for(const phase of ['off','on']){
  const movie=course.key==='side'?mainMovie:collection[course.key]
  const chapters=movie.phases[phase].chapters
  assert.deepEqual(chapters.map(c=>c.id),course[phase])
  for(const [id,label] of shortcuts[course.key][phase]){
    assert.ok(course[phase].includes(id) && !seen.has(id) && label.trim(), 'Invalid film shortcut: '+id)
    seen.add(id)
  }
  for(const c of chapters)assert.equal(c.title,steps.find(row=>row.id===c.id).title)
}
assert.equal(steps.length,ids.size)
// Delta-code corresponding bytes before gzip. The GLB JSON prefix remains
// verbatim and the browser restores the exact original before parsing.
function pack(input,stride,prefix=0){
  const out=Buffer.allocUnsafe(input.length+8)
  out.set([80,71,1,stride])
  out.writeUInt32LE(prefix,4)
  input.copy(out,8,0,prefix)
  let dest=8+prefix
  for(let lane=0;lane<stride;lane++){
    let prev=0
    for(let i=prefix+lane;i<input.length;i+=stride){
      out[dest++]=input[i]-prev
      prev=input[i]
    }
  }
  assert.equal(dest,out.length)
  return gzipSync(out,{level:9})
}
const shellParts=await json('public/'+vehicle.assets.index)
await Promise.all(['cad','media'].map(f=>mkdir(path.join(out,f),{recursive:true})))
const packed=[]
for(const key of ['shell','panels','detail','frame']){
  const file=vehicle.assets[key]
  const input=await readFile('public/'+file)
  // Keep the original catalog offsets but omit all legacy shell meshes
  // superseded by GLB or procedural geometry. Only the transfer copy changes.
  if(key==='shell'){
    let offset=0
    for(const {id,n,t} of shellParts){
      const end=offset+6*(n+t)
      if(!vehicle.legacyShellMeshes.includes(id))input.fill(0,offset,end)
      offset=end
    }
    assert.equal(offset,input.length)
  }
  const bytes=key==='frame'?pack(gunzipSync(input),18):
    key==='shell'?pack(input,6):pack(input,12,input.readUInt32LE(12)+28)
  const hash=createHash('sha256').update(bytes).digest('hex').slice(0,16)
  const name=file+'.'+hash+'.gz'
  await writeFile(path.join(out,name),bytes)
  packed.push(name)
  vehicle.assets[key]=name
}
const base=['bench.css','hero.webp','locator.webp','mark.svg','index.html',vehicle.assets.ranges,vehicle.assets.index]
const offline=[...base,...packed,'bench.js','media.js']
const media=['media/off.mp4','media/on.mp4','media/chapters.json','media/preview.webp']
const extras=Object.fromEntries(packed.map(file=>[file,'application/octet-stream']))
for(const k of Object.keys(collection)){
  const dir='media/guides/'+k+'/'
  offline.push(dir+'preview.webp')
  for(const file of ['off.mp4','on.mp4','preview.webp'])extras[dir+file]=file.endsWith('.mp4')?'video/mp4':'image/webp'
}
// This small classic worker runs geometry math without a WebGL context.
// Build in memory so the entry can reference its exact offline revision.
const frame=await build({entryPoints:['src/frame-worker.ts'],bundle:true,write:false,target:'es2020',minify:true})
const script=frame.outputFiles[0].contents
const frameName='frame-'+createHash('sha256').update(script).digest('hex').slice(0,16)+'.js'
offline.push(frameName)
extras[frameName]='text/javascript'
const [bundle]=await Promise.all([
  build({entryPoints:['src/bench.ts'],outdir:out,bundle:true,format:'esm',target:'es2020',minify:true,legalComments:'inline',
    define:{FRAME_WORKER:JSON.stringify('./'+frameName)},
    splitting:true,chunkNames:'[name]-[hash]',metafile:true,
    plugins:[{name:'only-approved-steps',setup(b){
      b.onLoad({filter:/[\\/]vehicle\.json$/},()=>({contents:JSON.stringify(vehicle),loader:'json'}))
      b.onLoad({filter:/[\\/]preparation\.json$/},()=>({contents:JSON.stringify(preparation),loader:'json'}))
      b.onLoad({filter:/[\\/]procedures\.json$/},()=>({contents:JSON.stringify({courses,steps}),loader:'json'}))
    }}]}),
  writeFile(path.join(out,frameName),script),
  ...base.map(f=>copyFile('public/'+f,path.join(out,f))),
  ...media.map(f=>copyFile('out/'+f,path.join(out,f))),
  ...Object.keys(collection).map(async k=>{
    const dir='render/guides/'+k
    const dest=path.join(out,'media/guides',k)
    await mkdir(dest,{recursive:true})
    await Promise.all(['off.mp4','on.mp4'].map(f=>copyFile(path.join(dir,f),path.join(dest,f))))
    assert.ok(await generatePreviews({dir,output:path.join(dest,'preview.webp')}))
  }),
])
// Preload only the data shared by the menu and the studio. A direct video
// link should not have to download the WebGL runtime at all.
const modules=Object.entries(bundle.metafile.outputs)
const preload=[]
for(const [file,meta] of modules){
  const name=path.relative(out,file)
  if(name==='bench.js')continue
  assert.match(name,/^(studio|chunk)-[A-Z0-9]{8}\.js$/)
  extras[name]='text/javascript'
  offline.push(name)
  if(!meta.entryPoint)preload.push('<link rel="modulepreload" href="'+name+'">')
}
const page=await readFile(path.join(out,'index.html'),'utf8')
assert.ok(page.includes('<script src="bench.js">'))
await writeFile(path.join(out,'index.html'),page.replace('</head>',preload.join('')+'</head>')
  .replace('<script src="bench.js">','<script type="module" src="bench.js">'))
await writeOfflineWorker(true,{out,scope,assets:offline,collection,cachePrefix:'pitguide-side-2014-'})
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
  .replace('class="photo" href="'+vehicle.route+'"','class="photo" href="'+scope+'"')
  .replaceAll(vehicle.route+'hero.webp',scope+'hero.webp')
  .replace('右側面','右前方')
  .replace('純正外装 10部位<span></span>整備動画 4本','カウル脱着 39工程<span></span><a href="'+vehicle.route+'" style="display:inline-flex;align-items:center;min-height:44px;color:inherit;text-decoration:underline;text-underline-offset:4px">全外装メニュー</a>')
assert.ok(home.includes('カウル脱着'))
await writeFile(path.join(out,'garage.html'),home)
const files={}
for(const file of [...new Set([...offline,...media,...Object.keys(extras),'sw.js','garage.html'])].sort()){
  const bytes=await readFile(path.join(out,file))
  const type=extras[file]??delivered[file]?.type
  assert.ok(bytes.length && type)
  const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
  if(media.includes(file))assert.equal(sha,delivered[file].sha)
  files[file]={s:bytes.length,type,sha,prefix:'bench-'+sha.slice(0,12)+'/'}
}
await writeFile(path.join(out,'files.json'),JSON.stringify(files,null,2)+'\n')
const worker=await readFile('cloudflare/worker.mjs','utf8')
assert.ok(worker.includes("const garage = '"+vehicle.route+"'"))
const scoped=worker.replace("const garage = '"+vehicle.route+"'","const garage = '"+scope+"'")
await writeFile(path.join(out,'side.mjs'),'const files = '+JSON.stringify(files)+'\n'+scoped)
console.log('Side release ready',scope,steps.length,'steps;',Object.keys(files).length,'files')
