// Build a restricted guide without changing the main build or the running capture server.
import assert from 'node:assert/strict'

import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {mkdir, readFile, copyFile, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {build} from 'esbuild'
import {writeOfflineWorker} from './offline.mjs'
import {guideMedia} from './guide-media.mjs'
import {checkStaticScenes} from './static-scenes.mjs'
import {generatePreviews} from './previews.mjs'

const out='.local/side-release'
const json=async file=>JSON.parse(await readFile(file,'utf8'))
const vehicle=await json('vehicles/daytona-675r-2014/vehicle.json')
const scope=vehicle.route+'side/'
const master=await json('vehicles/daytona-675r-2014/procedures.json')
const keys=await json('vehicles/daytona-675r-2014/guides.json')
const series=await json('vehicles/daytona-675r-2014/film-series.json')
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
const collection=Object.fromEntries(await Promise.all(keys.slice(1).filter(k=>!series[k]).map(async k=>[k,await guideMedia(k)])))
const clips=new Map()
// Keep the shared course in one MP4. Each side-specific addition must be
// a complete chapter at the beginning or end, with its own verified file.
for(const [key,{base,detail}] of Object.entries(series)){
  const course=courses.find(c=>c.key===key)
  const shared=courses.find(c=>c.key===base)
  for(const phase of ['off','on']){
    const ids=course[phase],index=phase==='off'?ids.length-1:0
    assert.deepEqual(ids.filter((_,i)=>i!==index),shared[phase])
    const step=steps.find(s=>s.id===ids[index])
    assert.ok(step.selectSide)
    for(const side of ['R','L']){
      const variant=steps.find(s=>s.id===step.sideSteps[side])
      assert.equal(variant.side,side)
      assert.ok(collection[detail].phases[phase].chapters.some(c=>c.id===variant.id))
      const dir=path.join('render/guides',key,'sides',side,'clips',phase,step.id)
      const meta=await json(path.join(dir,'chapters.json'))
      const part=meta.phases[phase]
      assert.deepEqual([meta.guide,meta.side,meta.width,meta.height,meta.fps],[key,side,1920,1080,30])
      assert.equal(part.file,phase+'.mp4')
      assert.equal(part.chapters.length,1)
      const c=part.chapters[0]
      assert.deepEqual([c.id,c.title,c.startFrame,c.endFrame,c.frameCount],[step.id,variant.title,0,part.frames,part.frames])
      assert.ok(part.frames>0)
      clips.set('media/guides/'+key+'/'+side+'-'+part.file,path.join(dir,part.file))
    }
  }
}
const shortcuts=await json('vehicles/daytona-675r-2014/film-focus.json')
const seen=new Set()
for(const course of courses)for(const phase of ['off','on']){
  const movie=course.key==='side'?mainMovie:collection[course.key]
  if(!series[course.key]){
    const chapters=movie.phases[phase].chapters
    assert.deepEqual(chapters.map(c=>c.id),course[phase])
    for(const c of chapters)assert.equal(c.title,steps.find(row=>row.id===c.id).title)
  }
  for(const [id,label] of shortcuts[course.key][phase]){
    assert.ok(course[phase].includes(id) && !seen.has(id) && label.trim(), 'Invalid film shortcut: '+id)
    seen.add(id)
  }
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
const packed=[],scenes=[]
for(const key of ['shell','panels','detail','frame']){
  const file=vehicle.assets[key]
  const input=await readFile('public/'+file)
  if(key==='panels'||key==='detail')scenes.push(input)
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
const base=['cad.html','bench.css','hero.webp','locator.webp','mark.svg','index.html',vehicle.assets.ranges,vehicle.assets.index]
const offline=[...base,...packed,'bench.js','media.js']
const media=['media/off.mp4','media/on.mp4','media/chapters.json','media/preview.webp']
const extras=Object.fromEntries(packed.map(file=>[file,'application/octet-stream']))
for(const file of clips.keys())extras[file]='video/mp4'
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
const staticGLB=await checkStaticScenes(scenes)
console.log('CAD reader',staticGLB?'static':'general')
const [bundle]=await Promise.all([
  build({entryPoints:['src/bench.ts'],outdir:out,bundle:true,format:'esm',target:'es2020',minify:true,legalComments:'inline',
    define:{FRAME_WORKER:JSON.stringify('./'+frameName),STATIC_GLB:String(staticGLB)},
    splitting:true,chunkNames:'[name]-[hash]',metafile:true,
    plugins:[{name:'only-approved-steps',setup(b){
      b.onLoad({filter:/[\\/]vehicle\.json$/},()=>({contents:JSON.stringify(vehicle),loader:'json'}))
      b.onLoad({filter:/[\\/]preparation\.json$/},()=>({contents:JSON.stringify(preparation),loader:'json'}))
      b.onLoad({filter:/[\\/]procedures\.json$/},()=>({contents:JSON.stringify({courses,steps}),loader:'json'}))
    }}]}),
  writeFile(path.join(out,frameName),script),
  ...base.map(f=>copyFile('public/'+f,path.join(out,f))),
  ...media.map(f=>copyFile('out/'+f,path.join(out,f))),
  ...Array.from(clips,async ([file,src])=>{
    const dest=path.join(out,file)
    await mkdir(path.dirname(dest),{recursive:true})
    await copyFile(src,dest)
  }),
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
// Keep the HTML digest and offline cache key identical on LF and CRLF checkouts.
const page=(await readFile(path.join(out,'index.html'),'utf8')).replaceAll('\r\n','\n')
assert.ok(page.includes('<script src="bench.js">'))
await writeFile(path.join(out,'index.html'),page.replace('</head>',preload.join('')+'</head>')
  .replace('<script src="bench.js">','<script type="module" src="bench.js">'))
const studio=offline.find(file=>/^studio-.*\.js$/.test(file))
assert.ok(studio)
const diagram=(await readFile(path.join(out,'cad.html'),'utf8')).replaceAll('\r\n','\n')
assert.ok(diagram.includes('<body class="diagram">') && diagram.includes('<script src="diagram.js">'))
await writeFile(path.join(out,'cad.html'),diagram.replace('<body class="diagram">','<body class="diagram" data-scoped>')
  .replace('</head>',preload.join('')+'</head>')
  .replace('<script src="diagram.js">','<script type="module" src="'+studio+'">'))
const css=path.join(out,'bench.css')
await writeFile(css,(await readFile(css,'utf8')).replaceAll('\r\n','\n'))
// Serve one row on the first visit: the opening chapter and its four
// shortcuts. Keep the original atlas online for tabs running the old UI.
const previews=[]
const remaining=new Set([...courses[0].off,...courses[0].on].map((_,i)=>i))
for(const phase of ['off','on']){
  const offset=phase==='off'?0:courses[0].off.length
  const tiles=[offset,...shortcuts[keys[0]][phase].map(([id])=>offset+courses[0][phase].indexOf(id))]
  for(const tile of tiles)assert.ok(remaining.delete(tile),'Duplicate preview chapter')
  previews.push({file:'open-'+phase+'.webp',tiles})
}
if(remaining.size)previews.push({file:'steps.webp',tiles:[...remaining]})
for(const {file,tiles} of previews){
  const name='media/'+file
  assert.ok(await generatePreviews({selection:tiles,output:path.join(out,name)}))
  offline.push(name)
  extras[name]='image/webp'
}
await writeOfflineWorker(false,{out,scope,assets:offline,collection,previews,cachePrefix:'pitguide-side-2014-'})
// Keep the public garage and the full build on a single, versioned template.
// The first course owns the garage shortcuts, even when courses share steps.
const garage=(await readFile('out/garage.html','utf8')).replaceAll('\r\n','\n')
const cta='<a class="action" href="'+vehicle.route+'">'
const side=courses[0]
const films=['off','on'].map(phase=>{
  const first=side[phase][0]
  assert.equal(mainMovie.phases[phase].chapters[0].id,first)
  const label=phase==='off'?'取り外し動画':'取り付け動画'
  return `<a href="${scope}?film=${encodeURIComponent(first)}"><svg aria-hidden="true" viewBox="0 0 18 18"><path fill="currentColor" d="M4 2.8v12.4L15 9Z"/></svg>${label}</a>`
})
assert.equal(garage.split(cta).length,2)
const home=garage.replace(cta,'<a class="action" href="'+scope+'?course='+side.key+'">').replace('整備手順\n','カウル脱着\n')
  .replace('class="photo" href="'+vehicle.route+'"','class="photo" href="'+scope+'"')
  .replace('href="'+vehicle.route+'cad.html"','href="'+scope+'cad.html"')
  .replaceAll(vehicle.route+'hero.webp',scope+'hero.webp')
  .replaceAll(vehicle.route+'mark.svg',scope+'mark.svg')
  .replace(/<p class="spec">.*?<\/p>/,`<p class="spec"><a href="${scope}?menu=courses">全外装メニュー</a><span></span>${courses.length}コース</p>`)
  .replace('    </div>\n    <span class="vin">',`      <nav class="films" aria-label="サイド・アンダーカウルの動画">${films.join('')}</nav>\n    </div>\n    <span class="vin">`)
assert.ok(home.includes('カウル脱着') && home.includes('全外装メニュー') && films.every(film=>home.includes(film)))
for(const [,href] of home.matchAll(/<a\b[^>]*href="([^"]+)"/g)){
  assert.ok(href.startsWith(scope),'Garage links must stay in the current guide: '+href)
}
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
  .replace("const openingGuide = ''","const openingGuide = "+JSON.stringify(keys[0]))
await writeFile(path.join(out,'side.mjs'),'const files = '+JSON.stringify(files)+'\n'+scoped)
console.log('Side release ready',scope,steps.length,'steps;',Object.keys(files).length,'files')
