import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/'
const browser = await chromium.launch({
  channel:'chromium',
  args:['--use-angle=swiftshader','--disable-gpu'],
})
try {
  const page = await browser.newPage({
    viewport:{width:390,height:844}, deviceScaleFactor:3,
    isMobile:true, hasTouch:true, serviceWorkers:'block',
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    const tracked=new WeakSet()
    for(const name of ['WebGL2RenderingContext','WebGLRenderingContext']){
      const proto=window[name]?.prototype
      if(!proto)continue
      const get=proto.getUniformLocation,upload=proto.uniformMatrix4fv
      proto.getUniformLocation=function(program,uniform){
        const location=get.call(this,program,uniform)
        if(uniform==='projectionMatrix'&&location)tracked.add(location)
        return location
      }
      proto.uniformMatrix4fv=function(location,transpose,value){
        if(location&&tracked.has(location)&&value?.length===16){
          window.__seatProjection={x:Number(value[0]),y:Number(value[5])}
        }
        return upload.call(this,location,transpose,value)
      }
    }
  })
  await page.goto(url, {waitUntil:'domcontentloaded'})
  await page.waitForFunction(() => document.querySelector('#loading')?.hidden, null, {timeout:90000})
  await page.locator('[data-action="start"]').click()
  await page.locator('.text h2').waitFor()
  assert.match(await page.locator('.text h2').innerText(), /ライダーシートを外す/)

  // Keep one monotonic virtual clock for all play, pause, seek and resume
  // actions. Perform them in one page task so wall-clock delay cannot change
  // the synthetic animation timestamps between phases.
  const result=await page.evaluate(()=>{
    const request=window.requestAnimationFrame, cancel=window.cancelAnimationFrame
    const savedNow=Object.getOwnPropertyDescriptor(performance,'now')
    let now=performance.now()
    Object.defineProperty(performance,'now',{configurable:true,value:()=>now})
    const pending=new Map()
    let serial=0
    window.requestAnimationFrame=callback=>{
      const id=++serial
      pending.set(id,callback)
      return id
    }
    window.cancelAnimationFrame=id=>pending.delete(id)
    const advance=milliseconds=>{
      const end=now+milliseconds
      let count=0
      while(now<end&&pending.size&&count++<100){
        now=Math.min(end,now+150)
        const callbacks=[...pending.values()]
        pending.clear()
        callbacks.forEach(callback=>callback(now))
      }
      return {frames:count,time:Number(document.querySelector('#time').value)/1000}
    }
    const projection=()=>window.__seatProjection?.x??NaN
    const play=document.querySelector('[data-action="play"]')
    const bar=document.querySelector('#time')
    const tapped=projection()
    play.click()
    advance(16)
    const first={time:Number(bar.value)/1000,x:projection()}

    advance(1034)
    const beforeFastener={time:Number(bar.value)/1000,x:projection()}
    advance(450)
    const moving={time:Number(bar.value)/1000,x:projection()}

    play.click()
    const paused=projection()
    bar.dispatchEvent(new Event('input',{bubbles:true}))
    advance(16)
    const sought=projection()

    play.click()
    advance(16)
    const resumed={time:Number(bar.value)/1000,x:projection()}
    play.click()

    window.requestAnimationFrame=request
    window.cancelAnimationFrame=cancel
    if(savedNow)Object.defineProperty(performance,'now',savedNow)
    else delete performance.now
    return {tapped,first,beforeFastener,moving,paused,sought,resumed}
  })
  const valid=value=>Number.isFinite(value)&&value>0
  assert.ok(valid(result.tapped),'WebGL projectionMatrix was not captured')
  assert.ok(valid(result.first.x)&&result.first.time>0&&result.first.time<.01)
  assert.ok(Math.abs(result.first.x/result.tapped-1)<.02,
    `first playback frame changed scale from the tapped view (${result.tapped} → ${result.first.x})`)
  assert.ok(result.beforeFastener.time>=.13&&result.beforeFastener.time<=.15)
  assert.ok(result.moving.time>=.19&&result.moving.time<=.22)
  assert.ok(result.moving.x>result.beforeFastener.x*1.2,
    `the view should approach the first fastener by t≈.2 (${result.beforeFastener.x} → ${result.moving.x})`)
  assert.ok(Math.abs(result.sought-result.paused)<result.paused*.2,
    `seeking to the same time changed the close-up (${result.paused} → ${result.sought})`)
  assert.ok(result.resumed.time>=.19&&result.resumed.time<=.22)
  assert.ok(Math.abs(result.resumed.x-result.sought)<result.sought*.2,
    `resuming from the seek changed the close-up (${result.sought} → ${result.resumed.x})`)
  assert.deepEqual(errors,[])
  console.log('PASS seat camera continuity',JSON.stringify(result))
} finally {
  await browser.close()
}
