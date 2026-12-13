import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const route=process.env.PITGUIDE_URL??'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/'
const browser=await chromium.launch({channel:'chromium'})
try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  const page=await context.newPage()
  const requested=new Set()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',req=>{
    const path=new URL(req.url()).pathname
    if(path.includes('/media/')&&path.endsWith('.webp')&&!req.serviceWorker())requested.add(path.split('/').pop())
  })
  // This is a fresh visit. Check the real network before the offline installer starts.
  await page.goto(route+'?guide=side',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('/open-off.webp')))
  assert.deepEqual([...requested],['open-off.webp'])
  await page.waitForFunction(()=>document.body.dataset.offline==='ready'&&navigator.serviceWorker.controller,null,{timeout:90000})
  const movie=await page.evaluate(()=>window.pitMovies)
  await context.setOffline(true)
  await page.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      return kind.includes('webgl')?null:original.call(this,kind,...args)
    }
  })
  await page.goto(route,{waitUntil:'domcontentloaded'})
  await page.locator('body.text-only').waitFor()
  for(const {file,tiles} of movie.previews){
    const dimensions=await page.evaluate(async name=>{
      const image=new Image()
      image.src='./media/'+name
      await image.decode()
      return [image.naturalWidth,image.naturalHeight]
    },file)
    assert.deepEqual(dimensions,[3600,294*Math.ceil(tiles.length/5)])
  }
  let chapter=0
  for(const phase of ['off','on']){
    await page.locator('[data-action=phase][data-value='+phase+']').click()
    await page.locator('[data-action=start]').click()
    const steps=movie.phases[phase].chapters
    for(const [i,step] of steps.entries()){
      if(i)await page.locator('[data-action=next]').click()
      assert.equal((await page.locator('.text h2').innerText()).trim(),step.title)
      const preview=page.locator('#step-preview')
      await preview.waitFor({state:'visible'})
      const actual=await preview.evaluate(el=>{
        const css=getComputedStyle(el)
        return [css.backgroundImage,...css.backgroundPosition.split(' ').map(parseFloat)]
      })
      const {file,tiles}=movie.previews.find(p=>p.tiles.includes(chapter))
      const n=tiles.indexOf(chapter++)
      assert.ok(actual[0].endsWith('/'+file+'")'),step.id)
      assert.equal(actual[1],(n%5)*25)
      assert.ok(Math.abs(actual[2]-Math.floor(n/5)*100/Math.max(1,Math.ceil(tiles.length/5)-1))<.01,step.id)
    }
    await page.locator('[data-action=home]').click()
  }
  assert.deepEqual(errors,[])
  console.log('PASS opening sheet only, offline WebP decode and no-WebGL placement for '+chapter+' chapters')
}finally{
  await browser.close()
}
