import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// Cold browser profiles on the same GPU. This does not emulate a phone GPU.
const target = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/')
const rate = Number(process.env.PITGUIDE_CPU ?? 4)
assert.ok(Number.isFinite(rate) && rate >= 1)
const browser = await chromium.launch({
  channel: 'chrome', args: ['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'],
})
const runs = []
try {
  for (let i=0; i<3; i++){
    const context = await browser.newContext({
      viewport: { width:390, height:844 }, serviceWorkers:'block',
      isMobile:true, hasTouch:true, deviceScaleFactor:3,
    })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions',{
      offline:false, latency:80, downloadThroughput:1250000, uploadThroughput:250000,
    })
    await cdp.send('Emulation.setCPUThrottlingRate',{rate})
    await page.addInitScript(()=>{
      const marks = window.componentTimes = {long:[]}
      new PerformanceObserver(obs=>{
        for(const e of obs.getEntries()) marks.long.push([Math.round(e.startTime),Math.round(e.duration)])
      }).observe({type:'longtask',buffered:true})
      new MutationObserver(()=>{
        if(!marks.menu && document.querySelector('[data-action=start]')) marks.menu=Math.round(performance.now())
        if(!marks.ready && document.querySelector('#loading')?.hidden) marks.ready=Math.round(performance.now())
      }).observe(document,{attributes:true,childList:true,subtree:true})
    })
    await page.goto(target.href,{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.componentTimes.ready,null,{timeout:70000})
    await page.waitForTimeout(350)
    const result = await page.evaluate(()=>({
      ...window.componentTimes,
      paint:Math.round(performance.getEntriesByName('first-contentful-paint')[0].startTime),
      cad:performance.getEntriesByType('resource').filter(e=>e.name.endsWith('.gz'))
        .map(e=>[e.name.split('/').pop(),Math.round(e.startTime),Math.round(e.responseEnd),e.encodedBodySize]),
    }))
    assert.equal(result.cad.length,4,'expected all four compressed CAD assets')
    assert.ok(result.menu>0 && result.ready>=result.menu)
    runs.push(result)
    await context.close()
  }
} finally {
  await browser.close()
}
const median = key=>runs.map(r=>r[key]).sort((a,b)=>a-b)[1]
console.log(JSON.stringify({cpu:rate, kbps:10000, latencyMs:80, runs,
  medianMs:{paint:median('paint'),menu:median('menu'),ready:median('ready')}},null,2))
