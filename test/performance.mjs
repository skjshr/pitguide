import { chromium } from 'playwright'

// Repeatable local/browser performance probe. No screenshots, storage edits,
// server writes, or product state changes are made; progress remains in the
// disposable browser context.
const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/'
const kbps = Number(process.env.PITGUIDE_KBPS || 0)
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
})

try {
  const context = await browser.newContext({ serviceWorkers:'block', viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const cdp = await context.newCDPSession(page)
  if (kbps > 0) {
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 80, downloadThroughput: kbps * 125,
      uploadThroughput: Math.min(kbps * 62.5, 250_000), connectionType: 'cellular3g',
    })
  }

  await page.addInitScript(() => {
    const perf = window.__pitPerf = { active: '', frames: {}, longTasks: [], draws: 0, drawMs: 0 }
    const proto = window.WebGL2RenderingContext?.prototype
    if (proto) for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const original = proto[name]
      if (typeof original !== 'function') continue
      proto[name] = function (...args) {
        const start = performance.now()
        const result = original.apply(this, args)
        if (this.canvas?.id === 'gl') {
          perf.draws++
          perf.drawMs += performance.now() - start
        }
        return result
      }
    }
    try {
      new PerformanceObserver(entries => {
        for (const entry of entries.getEntries()) perf.longTasks.push({
          start: Math.round(entry.startTime), duration: Math.round(entry.duration),
        })
      }).observe({ type: 'longtask', buffered: true })
    } catch {}
    const last = { time: performance.now(), draws: 0, drawMs: 0 }
    const frame = now => {
      if (perf.active) {
        const row = perf.frames[perf.active] ??= []
        row.push({ dt: now - last.time, draws: perf.draws - last.draws, drawMs: perf.drawMs - last.drawMs })
      }
      last.time = now; last.draws = perf.draws; last.drawMs = perf.drawMs
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    window.__pitPerfStart = name => { perf.frames[name] = []; perf.active = name }
    window.__pitPerfStop = () => { perf.active = '' }
    perf.marks = { navigation: performance.now() }
    const mark = () => {
      if (!perf.marks.menu && document.querySelector('[data-action="start"]')) perf.marks.menu = performance.now()
      if (!perf.marks.sceneReady && document.querySelector('#loading')?.hidden) perf.marks.sceneReady = performance.now()
    }
    new MutationObserver(mark).observe(document, { attributes: true, childList: true, subtree: true })
    mark()
  })

  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-action="start"]').waitFor({ state: 'visible', timeout: 90_000 })
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90_000 })
  await page.locator('#gl').waitFor({ state: 'visible' })
  await page.waitForTimeout(250)

  const startup = await page.evaluate(() => {
    const canvas = document.querySelector('#gl')
    const gl = canvas?.getContext('webgl2')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    return {
      marks: window.__pitPerf.marks,
      paint: performance.getEntriesByType('paint').map(e => ({ name: e.name, ms: Math.round(e.startTime) })),
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable',
      context: gl ? gl.getParameter(gl.VERSION) : 'unavailable',
      canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
      resources: performance.getEntriesByType('resource')
        .filter(e => /\.(?:gz|glb|bin|mp4|webp)(?:\?|$)/i.test(e.name))
        .map(e => ({ file: e.name.split('/').pop().split('?')[0], start: Math.round(e.startTime), end: Math.round(e.responseEnd), bytes: e.transferSize })),
    }
  })

  const results = []
  for (const rate of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate })
    if (await page.locator('[data-action="home"]').count()) await page.locator('[data-action="home"]').click()
    const procedureStart = await page.evaluate(() => performance.now())
    await page.locator('[data-action="start"]').click()
    await page.locator('#gl').waitFor({ state: 'visible' })
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const startToTwoAnimationFramesMs = Math.round((await page.evaluate(() => performance.now())) - procedureStart)

    // Drag the assembled view with real pointer input.
    await page.evaluate(name => window.__pitPerfStart(name), `cpu${rate}-drag`)
    await dragCanvas(page, 650, 460, 1)
    await page.waitForTimeout(250)
    await page.evaluate(() => window.__pitPerfStop())

    // Play one procedure segment, then stop it explicitly.
    await page.evaluate(name => window.__pitPerfStart(name), `cpu${rate}-play`)
    await page.locator('[data-action="play"]').click()
    await page.waitForTimeout(2_000)
    if (await page.locator('[data-action="play"]').count()) await page.locator('[data-action="play"]').click()
    await page.evaluate(() => window.__pitPerfStop())

    // Seek through the actual step controls to the regulator and focus its
    // first connector; this exercises the close-up without private app APIs.
    let couplerFocused = false
    for (let i = 0; i < 22; i++) {
      const title = (await page.locator('.text h2').innerText().catch(() => '')).trim()
      if (/レギュレーター/.test(title)) {
        const target = page.locator('[data-action="focus"]').first()
        if (await target.count()) { await target.click(); couplerFocused = true }
        break
      }
      const next = page.locator('[data-action="next"]')
      if (!(await next.isEnabled().catch(() => false))) break
      await next.click()
    }
    if (couplerFocused) {
      await page.evaluate(name => window.__pitPerfStart(name), `cpu${rate}-coupler-close`)
      await dragCanvas(page, 650, 460, .7)
      await page.waitForTimeout(250)
      await page.evaluate(() => window.__pitPerfStop())
    }

    // Return to the full menu and rotate the displayed bike.
    await page.locator('[data-action="home"]').click()
    await page.waitForTimeout(100)
    await page.evaluate(name => window.__pitPerfStart(name), `cpu${rate}-menu-spin`)
    await dragCanvas(page, 650, 460, .7)
    await page.waitForTimeout(250)
    await page.evaluate(() => window.__pitPerfStop())

    const snapshot = await page.evaluate(prefix => ({
      frames: Object.fromEntries(Object.entries(window.__pitPerf.frames).filter(([name]) => name.startsWith(prefix))),
      longTasks: window.__pitPerf.longTasks,
    }), `cpu${rate}-`)
    results.push({ cpuThrottleRate: rate, startToTwoAnimationFramesMs, couplerFocused, segments: summarize(snapshot.frames), longTasks: snapshot.longTasks })
  }

  console.log(JSON.stringify({ url, networkLimitKbps: kbps || null, startup, runs: results }, null, 2))
  await context.close()
} finally {
  await browser.close()
}

async function dragCanvas(page, x, y, seconds) {
  const canvas = page.locator('#gl')
  const box = await canvas.boundingBox()
  if (!box) return
  const cx = box.x + Math.min(x, box.width * .65), cy = box.y + Math.min(y, box.height * .58)
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  const count = Math.max(5, Math.round(seconds * 30))
  for (let i = 1; i <= count; i++) {
    await page.mouse.move(cx + Math.sin(i / count * Math.PI * 2) * 70, cy + Math.sin(i / count * Math.PI) * 22)
    await page.waitForTimeout(seconds * 1000 / count)
  }
  await page.mouse.up()
}

function summarize(frames) {
  return Object.fromEntries(Object.entries(frames).map(([name, rows]) => {
    const intervals = rows.slice(1).map(row => row.dt).filter(Number.isFinite).sort((a, b) => a - b)
    const at = p => intervals.length ? Math.round(intervals[Math.min(intervals.length - 1, Math.floor(p * intervals.length))] * 10) / 10 : null
    const sum = key => rows.reduce((n, row) => n + row[key], 0)
    return [name, {
      frames: rows.length,
      drawnFrames: rows.filter(row=>row.draws>0).length,
      rafHz: intervals.length ? Math.round(intervals.length * 1000 / intervals.reduce((a, b) => a + b, 0) * 10) / 10 : 0,
      frameMs: { median: at(.5), p95: at(.95), max: intervals.length ? Math.round(intervals.at(-1) * 10) / 10 : null },
      stallsOver50ms: intervals.filter(ms => ms > 50).length,
      // An idle animation frame reports no GL draw. Count those callbacks
      // in the RAF sampling above but not in the render-cost denominator.
      drawsPerActiveFrame: Math.round(sum('draws') / Math.max(1,rows.filter(row=>row.draws>0).length) * 10) / 10,
      drawCallCpuMsPerFrame: rows.length ? Math.round(sum('drawMs') / rows.length * 100) / 100 : 0,
    }]
  }))
}
