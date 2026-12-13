// Use the full local model with the interactive renderer. The test hook is
// bundled in memory and never added to the browser application or uploads.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const root=fileURLToPath(new URL('..',import.meta.url))
const base=new URL(process.env.PITGUIDE_URL??'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname),'local preview only')
assert.ok(base.pathname.endsWith('/')&&!base.pathname.endsWith('/side/'),'use the regular model preview')
const source=await readFile(path.join(root,'src/bench.ts'),'utf8')
const hook=`
Object.assign(window,{
  readyForSeeks:()=>!!stage,
  chapterIds:()=>['off','on'].flatMap(phase=>guide[phase].map(({id},i)=>({phase,id,i}))),
  atPoint:({phase,i,t})=>{
    stage.reset()
    stage.draw(state(guide[phase],phase,i,t),true)
    return gl.toDataURL('image/png').split(',')[1]
  }
})
`

const browser=await chromium.launch({channel:'chrome',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']})
const hashes=new Map()
const bypass={name:'full-render',setup(b){
  b.onLoad({filter:/[\\/]workshop-view\.ts$/},()=>({
    loader:'ts',contents:'export const workshopView=(scene,camera)=>renderer=>renderer.render(scene,camera)',
  }))
}}
try{
  for(const full of [true,false]){
    const bundle=await build({stdin:{contents:source+hook,loader:'ts',resolveDir:path.join(root,'src')},
      define:{STATIC_GLB:String(!full)},bundle:true,minify:true,write:false,target:'es2020',plugins:full?[bypass]:[]})
    const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,
      hasTouch:true,serviceWorkers:'block'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/bench.js',route=>route.fulfill({body:bundle.outputFiles[0].text,contentType:'text/javascript'}))
    await page.goto(new URL('?guide=side',base).href)
    await page.waitForFunction(()=>window.readyForSeeks?.(),null,{timeout:60000})
    const chapters=await page.evaluate(()=>window.chapterIds())
    assert.equal(chapters.filter(c=>c.phase==='off').length,19)
    assert.equal(chapters.filter(c=>c.phase==='on').length,20)
    const samples=chapters.flatMap(c=>[.003,.5,.995].map(t=>({...c,t})))
    // Deliberately seek across direction and transparency changes.
    for(const point of full?samples:[...samples,...samples.slice().reverse()]){
      const key=[point.phase,point.id,point.t].join('/')
      const png=Buffer.from(await page.evaluate(p=>window.atPoint(p),point),'base64')
      assert.ok(png.length>1000,'empty canvas for '+key)
      const hash=createHash('sha256').update(png).digest('hex')
      if(full)hashes.set(key,hash)
      else assert.equal(hash,hashes.get(key),'render changed with culling or reverse seek at '+key)
    }
    assert.deepEqual(errors,[])
    await page.close()
  }
  assert.equal(hashes.size,117)
  console.log('PASS 39 chapters × 3 samples: full render matches optimized forward and reverse seeks')
}finally{await browser.close()}
