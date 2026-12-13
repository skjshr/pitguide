import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/'
const browser = await chromium.launch({ channel:'chromium' })
try {
  const page = await browser.newPage({
    viewport:{width:390,height:844}, deviceScaleFactor:3,
    isMobile:true, hasTouch:true, serviceWorkers:'block',
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(url, {waitUntil:'domcontentloaded'})
  await page.waitForFunction(() => document.querySelector('#loading')?.hidden, null, {timeout:90000})
  await page.locator('[data-action="start"]').click()
  await page.locator('.text h2').waitFor()
  // Control just the display ticks during this synchronous interaction.
  // The actual renderer clears its annotation canvas once per presentation.
  const result = await page.evaluate(() => {
    const gl = document.querySelector('#gl')
    const overlay = document.querySelector('#overlay').getContext('2d')
    const time = document.querySelector('#time')
    const play = document.querySelector('[data-action="play"]')
    const still = gl.width
    const frames = [], pending = new Map()
    const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame
    const clear = overlay.clearRect
    let serial = 0
    window.requestAnimationFrame = cb => { pending.set(++serial, cb); return serial }
    window.cancelAnimationFrame = id => pending.delete(id)
    overlay.clearRect = function(...args) {
      frames.push(gl.width)
      return clear.apply(this, args)
    }
    const tick = now => {
      const callbacks = [...pending.values()]
      pending.clear()
      frames.length = 0
      callbacks.forEach(cb => cb(now))
      return { widths:[...frames], value:Number(time.value) }
    }
    try {
      time.value = '980'
      time.dispatchEvent(new Event('input'))
      tick(performance.now())
      const before = performance.now()
      play.click()
      const start = performance.now()
      const stale = tick(before - 1)
      const moving = tick(start + 30)
      const end = tick(start + 185)
      return { still, stale, moving, end, playing:play.getAttribute('aria-label') }
    } finally {
      window.requestAnimationFrame = request
      window.cancelAnimationFrame = cancel
      overlay.clearRect = clear
    }
  })
  assert.deepEqual(result.stale, {widths:[],value:980}, 'a pre-click timestamp must not redraw or advance')
  assert.ok(result.moving.value > 980 && result.moving.value < 1000)
  assert.equal(result.moving.widths.length, 1)
  assert.ok(result.moving.widths[0] < result.still)
  assert.deepEqual(result.end, {widths:[result.still],value:1000}, 'draw the last pose once at still resolution')
  assert.equal(result.playing, '再生')
  await page.locator('[data-action="home"]').click()
  await page.locator('[data-action="phase"][data-value="on"]').click()
  await page.locator('[data-action="start"]').click()
  await page.locator('[data-action="steps"]').click()
  await page.locator('dialog [data-action="jump"]').last().click()
  assert.match(await page.locator('.text h2').innerText(),/灯火/)
  const lights=await page.evaluate(()=>{
    const play=document.querySelector('[data-action="play"]')
    const overlay=document.querySelector('#overlay').getContext('2d')
    const time=document.querySelector('#time')
    const original=window.requestAnimationFrame,clear=overlay.clearRect
    const clock=performance.now,epoch=performance.now()
    let next,count=0
    window.requestAnimationFrame=cb=>{next=cb;return 1}
    overlay.clearRect=function(...args){count++;return clear.apply(this,args)}
    try{
      // A click and the first timestamp can be on the same timer quantum.
      // Reproduce that boundary deterministically, even on a busy machine.
      performance.now=()=>epoch
      play.click()
      const start=epoch
      performance.now=clock
      const changes=[]
      for(let i=1;i<=120;i++){
        const was=count
        next(start+50*i)
        if(count!==was)changes.push(i)
      }
      return {changes,time:time.value,stopped:play.getAttribute('aria-label')}
    }finally{
      performance.now=clock
      window.requestAnimationFrame=original
      overlay.clearRect=clear
    }
  })
  // Six flashes, each with an on and an off edge, then restore still size.
  assert.equal(lights.changes.length,13,JSON.stringify(lights))
  assert.equal(lights.time,'1000')
  assert.equal(lights.stopped,'再生')
  console.log('PASS indicator inspection', JSON.stringify(lights))
  assert.deepEqual(errors, [])
  console.log('PASS playback boundaries', JSON.stringify(result))
} finally {
  await browser.close()
}
