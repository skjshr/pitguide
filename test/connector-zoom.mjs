import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'

const url=process.env.PITGUIDE_URL ?? process.argv[2]
assert.ok(url,'Set PITGUIDE_URL to the side guide menu')
const {courses,steps}=JSON.parse(await readFile(new URL('../vehicles/daytona-675r-2014/procedures.json',import.meta.url),'utf8'))
const guide=courses.find(c=>c.key==='side')
const browser=await chromium.launch({channel:'chrome'})
try {
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'})
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.addInitScript(()=>{
  const proto=CanvasRenderingContext2D.prototype,clear=proto.clearRect
  window.draws=0
  proto.clearRect=function(...args){
   if(this.canvas.id==='overlay')window.draws++
   return clear.apply(this,args)
  }
 })
 await page.goto(url,{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>document.querySelector('#loading')?.hidden)
 const button=name=>page.locator('[data-action="'+name+'"]')
 const time=page.locator('#time'),target=button('focus')
 const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(window.draws)))))
 for(const phase of ['off','on'])for(const side of ['r','l']){
  const id='indicator-'+phase+'-'+side
  const index=guide[phase].indexOf(id)
  assert.ok(index>=0)
  await button('phase').and(page.locator('[data-value="'+phase+'"]')).tap()
  await button('start').tap()
  await button('steps').tap()
  await button('jump').and(page.locator('[data-value="'+index+'"]')).tap()
  assert.equal(await page.locator('.text h2').innerText(),steps.find(s=>s.id===id).title)
  assert.match(await target.innerText(),/接続部を拡大/)
  const initial=await frame()
  await target.tap()
  assert.equal(await frame()-initial,1,id+' should draw the focused pose once')
  assert.match(await target.innerText(),/拡大を解除/)
  assert.equal(await target.getAttribute('aria-pressed'),'true')
  assert.ok(Number(await time.inputValue())>0)
  await target.tap()
  assert.equal(await time.inputValue(),'0',id+' restores the view behind the panel')
  assert.equal(await target.getAttribute('aria-pressed'),'false')
  await target.tap()
  const sought=phase==='off'?'400':'500'
  await time.evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input'))},sought)
  await frame()
  if(phase==='off')assert.equal(await page.locator('#joint-action').innerText(),'プラグを抜く例')
  await target.tap()
  assert.equal(await time.inputValue(),sought,id+' keeps the manual seek')
  await button('home').tap()
 }
 assert.deepEqual(errors,[])
 console.log('PASS left and right indicator removal and installation, single draw, zoom return and manual seek')
}finally{await browser.close()}
