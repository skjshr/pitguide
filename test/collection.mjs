// Exercise the released selection, not the development catalog.
import assert from 'node:assert/strict'
import {readFile, mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'

const json = async file => JSON.parse(await readFile(new URL('../vehicles/daytona-675r-2014/'+file+'.json',import.meta.url)))
const [vehicle, keys, procedures, links] = await Promise.all(['vehicle','guides','procedures','film-focus'].map(json))
const base = new URL(vehicle.route+'side/',process.env.PITGUIDE_URL||'http://127.0.0.1:8033/')
const dir='.local/qa/collection/'+Date.now()
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({args:['--disable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(base.href)
  const button=a=>page.locator('[data-action="'+a+'"]')
  const saved=()=>page.evaluate(()=>localStorage.getItem('pitguide.progress.v1'))
  await page.locator('#loading').waitFor({state:'hidden',timeout:90000})
  const step=id=>procedures.steps.find(s=>s.id===id)
  const selected=id=>step(step(id).sideSteps?.R||id)
  for(const key of keys){
    const guide=procedures.courses.find(c=>c.key===key)
    await button('courses').click()
    const list=page.locator('dialog .menurow')
    assert.equal(await list.count(),keys.length)
    await list.filter({hasText:guide.name}).click()
    assert.equal(await button('courses').innerText(),guide.name)
    const before=await saved()
    await button('prepare').click()
    const values=guide.on.map(id=>step(id).torque).filter(Boolean)
    assert.deepEqual(await page.locator('dialog .torque-row strong').allTextContents(),values)
    await page.screenshot({path:dir+'/'+key+'-prep.png'})
    await button('close').click()
    assert.equal(await saved(),before)
    for(const phase of ['off','on']){
      await page.locator(`[data-action="phase"][data-value="${phase}"]`).click()
      const entry=await saved()
      const shots=button('film-at')
      assert.equal(await shots.count(),links[key][phase].length)
      for(const [id] of links[key][phase]){
        const nth=guide[phase].indexOf(id)
        const variant=!!step(id).sideSteps
        const chapter=variant?{id,time:0}:await page.evaluate(([key,phase,i])=>{
          const film=key==='side'?window.pitMovies:window.pitCollection[key]
          const c=film.phases[phase].chapters[i]
          return {id:c.id,time:c.startFrame/film.fps}
        },[key,phase,nth])
        assert.equal(chapter.id,id)
        await page.locator(`[data-action="film-at"][data-value="${id}"]`).click()
        const film=page.locator('dialog video')
        await page.waitForFunction(t=>{
          const v=document.querySelector('dialog video')
          return v?.error||v?.readyState>=2&&!v.seeking&&Math.abs(v.currentTime-t)<2
        },chapter.time)
        const path=await film.evaluate(v=>{v.pause();return v.currentSrc})
        assert.equal(path,base+'media/'+(key==='side'?'':'guides/'+key+'/')+(variant?'R-':'')+phase+'.mp4')
        assert.equal(await film.evaluate(v=>v.error?.code||0),0)
        assert.equal(await page.locator('dialog .film select').inputValue(),String(nth))
        assert.equal(await page.locator('dialog .film-action').textContent(),selected(id).body)
        assert.equal(await page.locator('dialog .film-note').textContent(),selected(id).note)
        await button('close').click()
      }
      assert.equal(await saved(),entry)
      await button('start').click()
      assert.equal(await page.locator('.text h2').innerText(),selected(guide[phase][0]).title)
      assert.equal(await page.locator('.segments i').count(),guide[phase].length)
      assert.equal(await page.locator('.segments .ok').count(),0)
      await button('play').click()
      await page.waitForFunction(()=>Number(document.querySelector('#time').value)>12)
      await button('play').click()
      await page.screenshot({path:dir+'/'+key+'-'+phase+'.png'})
      await button('home').click()
      console.log('PASS',key,phase,'3D, chapter timings, clips, instructions, no false completion')
    }
  }
  const lastGuide=procedures.courses.find(c=>c.key===keys.at(-1))
  const savedBeforeReload=await saved()
  await page.reload({waitUntil:'domcontentloaded'})
  await button('resume').waitFor({state:'visible'})
  assert.equal(await button('courses').innerText(),lastGuide.name)
  assert.equal(await page.locator('[data-action="phase"][aria-pressed=true]').getAttribute('data-value'),'on')
  assert.equal(await saved(),savedBeforeReload)
  await button('resume').click()
  assert.equal(await page.locator('.text h2').innerText(),step(lastGuide.on[0]).title)
  assert.deepEqual(errors,[])
  console.log('PASS collection',dir)
} finally {
  await browser.close()
}
