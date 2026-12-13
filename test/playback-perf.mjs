import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const defaultUrl = 'https://pitguide.skjshr.com/triumph/daytona-675r/2014/side/'
const url = process.env.PITGUIDE_URL ?? process.argv[2] ?? defaultUrl
const cpuRate = Number(process.env.PITGUIDE_CPU_RATE ?? 1)
assert.ok(Number.isFinite(cpuRate) && cpuRate >= 1, 'PITGUIDE_CPU_RATE must be >= 1')
const viewports = (process.env.PITGUIDE_VIEWPORTS ?? '390x844@3,1366x768@1').split(',').map(value => {
  const match = /^(\d+)x(\d+)@([\d.]+)$/.exec(value.trim())
  assert.ok(match, `invalid viewport ${value}; use WIDTHxHEIGHT@DPR`)
  return { width: Number(match[1]), height: Number(match[2]), dpr: Number(match[3]) }
})
const scenarios = [
  { label: 'seat', title: 'ライダーシートを外す' },
  { label: 'join', title: '左右カウル下端の連結ねじを外す' },
  { label: 'right-hook', title: '右カウルのフックを後方へ抜く' },
  { label: 'left-regulator', title: '左レギュレーターのコネクター2個を外す' },
  { label: 'left-hook', title: '左カウルのフックを後方へ抜く' },
]

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
})

try {
  const results = []
  for (const viewport of viewports) for (const scenario of scenarios) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.dpr,
      isMobile: viewport.width < 610,
      hasTouch: viewport.width < 610,
      serviceWorkers: 'block',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(90_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(instrumentPlayback)

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90_000 })
      await page.locator('[data-action="start"]').click()
      if (scenario.label !== 'seat') {
        await page.locator('[data-action="steps"]').click()
        await page.locator('dialog [data-action="jump"]').filter({ hasText: scenario.title }).click()
      }
      assert.equal((await page.locator('.text h2').innerText()).trim(), scenario.title,
        `${scenario.label}: expected step must be opened directly from the step list`)
      assert.equal(await page.locator('#time').inputValue(), '0',
        `${scenario.label}: playback measurement starts at the beginning of the step`)

      const cdp = await context.newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })
      const before = await page.evaluate(() => ({
        canvas: window.__playBuffer(),
        renderer: (() => {
          const gl = document.querySelector('#gl').getContext('webgl2')
          const ext = gl?.getExtension('WEBGL_debug_renderer_info')
          return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable'
        })(),
      }))
      // Keep the controller silent between the two clicks. Polling via
      // waitForFunction injects a DevTools payload during the first frames.
      const during = await page.evaluate(async ms => {
        const button = document.querySelector('[data-action="play"]')
        window.__playPerfStart()
        button.click()
        await new Promise(resolve => setTimeout(resolve, ms))
        const buffer = window.__playBuffer()
        button.click()
        return buffer
      }, 2_000)
      const after = await page.evaluate(() => window.__playBuffer())
      await page.evaluate(() => window.__playPerfStop())
      const measured = await page.evaluate(() => window.__playPerfSummary())
      assert.ok(measured.firstAdvanceMs > 0, scenario.label + ': missing first moving frame')
      const restored = after.width === before.canvas.width && after.height === before.canvas.height
      assert.ok(measured.raf.count > 20, `${scenario.label}: insufficient RAF samples`)
      assert.ok(measured.draw.count > 10, `${scenario.label}: insufficient frames with WebGL draw calls`)
      assert.ok(restored, `${scenario.label}: drawing buffer should return to its pre-playback size`)
      assert.ok(Number(await page.locator('#time').inputValue()) > 0,
        `${scenario.label}: playback should advance before it is paused`)
      assert.deepEqual(errors, [], `${scenario.label}: uncaught page errors`)
      results.push({
        viewport,
        cpuThrottleRate: cpuRate,
        scenario: scenario.label,
        title: scenario.title,
        requestedPlaybackMs: 2_000,
        canvas: before.canvas,
        drawBuffer: { before: before.canvas, during, after, restored },
        renderer: before.renderer,
        ...measured,
      })
      await cdp.detach()
    } finally {
      await context.close()
    }
  }
  console.log(JSON.stringify({ url, method: 'fresh context per viewport and step; in-page clicks; no controller polling during playback', results }, null, 2))
} finally {
  await browser.close()
}

function instrumentPlayback() {
  window.__playBuffer = () => {
    const gl = document.querySelector('#gl').getContext('webgl2')
    return { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight }
  }
  const perf = window.__playPerf = { active: false, draws: 0, drawMs: 0, rows: [] }
  let clicked = 0, firstAdvance = 0
  document.addEventListener('click', event => {
    if (!perf.active || !event.target.closest('[data-action="play"]')) return
    if (clicked) perf.active = false
    else clicked = performance.now()
  }, true)
  const proto = window.WebGL2RenderingContext?.prototype
  if (proto) for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const original = proto[name]
    if (typeof original !== 'function') continue
    proto[name] = function (...args) {
      const enabled = perf.active && clicked > 0 && this.canvas?.id === 'gl'
      const start = enabled ? performance.now() : 0
      const result = original.apply(this, args)
      if (enabled) {
        perf.draws++
        perf.drawMs += performance.now() - start
      }
      return result
    }
  }

  let previous = performance.now()
  let previousDraws = 0
  const frame = now => {
    // Include time spent preparing the first moving frame even if there was
    // no extra paused render against which to measure an inter-frame gap.
    if (perf.active && clicked && !firstAdvance && perf.draws > previousDraws &&
        Number(document.querySelector('#time').value) > 0) firstAdvance = performance.now() - clicked
    if (perf.active && firstAdvance) perf.rows.push({ now, dt: now - previous, draws: perf.draws - previousDraws })
    previous = now
    previousDraws = perf.draws
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  window.__playPerfStart = () => {
    perf.rows = []
    previous = performance.now()
    previousDraws = perf.draws
    perf.active = true
  }
  window.__playPerfStop = () => { perf.active = false }
  window.__playPerfSummary = () => {
    const summarize = rows => {
      const values = rows.map(row => row.dt).filter(Number.isFinite).sort((a, b) => a - b)
      const at = p => values.length
        ? Math.round(values[Math.min(values.length - 1, Math.ceil(values.length * p) - 1)] * 10) / 10
        : null
      return {
        count: values.length,
        medianMs: at(.5),
        p95Ms: at(.95),
        maxMs: values.length ? Math.round(values.at(-1) * 10) / 10 : null,
        over50ms: values.filter(ms => ms > 50).length,
      }
    }
    // Include skipped callbacks in the gap between two actual draw submissions.
    const drawn = []
    let previousDraw = null
    let callsSinceDraw = 0
    for (const row of perf.rows) {
      callsSinceDraw += row.draws
      if (!row.draws) continue
      if (previousDraw) drawn.push({
        fromMs: previousDraw.now - clicked,
        toMs: row.now - clicked,
        dt: row.now - previousDraw.now,
        drawCalls: callsSinceDraw,
      })
      previousDraw = row
      callsSinceDraw = 0
    }
    const rounded = value => Math.round(value * 10) / 10
    return {
      firstAdvanceMs: rounded(firstAdvance),
      raf: summarize(perf.rows.slice(1)),
      draw: summarize(drawn),
      drawnIntervalCount: drawn.length,
      longDrawThresholdMs: 50,
      longDrawIntervals: drawn.filter(row => row.dt > 50).map(row => ({
        fromMs: rounded(row.fromMs),
        toMs: rounded(row.toMs),
        durationMs: rounded(row.dt),
        drawCalls: row.drawCalls,
      })),
      webglDrawCalls: perf.draws,
      wrappedDrawCallCpuMs: Math.round(perf.drawMs * 100) / 100,
      note: 'firstAdvanceMs measures click to the first RAF observing time > 0 and a WebGL draw. RAF and draw timing do not measure GPU completion or presentation.',
    }
  }
}
