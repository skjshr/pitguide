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
  { label: 'right-hook', title: '右カウルのフックを後方へ抜く' },
  { label: 'left-regulator', title: '左レギュレーターのコネクター2個を外す' },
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
        canvas: { width: document.querySelector('#gl').width, height: document.querySelector('#gl').height },
        renderer: (() => {
          const gl = document.querySelector('#gl').getContext('webgl2')
          const ext = gl?.getExtension('WEBGL_debug_renderer_info')
          return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable'
        })(),
      }))
      await page.evaluate(() => window.__playPerfStart())
      await page.locator('[data-action="play"]').click()
      await page.waitForFunction(() => Number(document.querySelector('#time')?.value) > 0)
      await page.waitForTimeout(2_000)
      await page.locator('[data-action="play"]').click()
      await page.evaluate(() => window.__playPerfStop())
      const measured = await page.evaluate(() => window.__playPerfSummary())
      assert.ok(measured.raf.count > 20, `${scenario.label}: insufficient RAF samples`)
      assert.ok(measured.draw.count > 10, `${scenario.label}: insufficient frames with WebGL draw calls`)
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
        renderer: before.renderer,
        ...measured,
      })
      await cdp.detach()
    } finally {
      await context.close()
    }
  }
  console.log(JSON.stringify({ url, method: 'fresh context per viewport and step; no drag before playback', results }, null, 2))
} finally {
  await browser.close()
}

function instrumentPlayback() {
  const perf = window.__playPerf = { active: false, draws: 0, drawMs: 0, rows: [] }
  const proto = window.WebGL2RenderingContext?.prototype
  if (proto) for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const original = proto[name]
    if (typeof original !== 'function') continue
    proto[name] = function (...args) {
      const enabled = perf.active && this.canvas?.id === 'gl'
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
    if (perf.active) perf.rows.push({ now, dt: now - previous, draws: perf.draws - previousDraws })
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
    const active = perf.rows.filter(row => row.draws > 0)
    const drawn = active.slice(1).map((row,i) => ({dt:row.now-active[i].now}))
    return {
      raf: summarize(perf.rows.slice(1)),
      draw: summarize(drawn),
      drawnIntervalCount: drawn.length,
      webglDrawCalls: perf.draws,
      wrappedDrawCallCpuMs: Math.round(perf.drawMs * 100) / 100,
      note: 'RAF timing is not proof of presentation; draw-call CPU time is not GPU completion time.',
    }
  }
}
