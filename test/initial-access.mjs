import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const target = new URL(process.env.PITGUIDE_URL ??
  'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/')
target.pathname = target.pathname.replace(/\/+$/, '')
if (!target.pathname.endsWith('/side')) target.pathname += '/side'
target.pathname += '/'
target.search = ''
const url = target.href
assert.ok(['localhost', '127.0.0.1', '[::1]', 'pitguide.skjshr.com'].includes(target.hostname),
  `initial-access test must use the local preview or PITGUIDE_URL: ${url}`)

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: process.env.PITGUIDE_SOFTWARE === '1'
    ? ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader']
    : [],
})

async function waitFor(promise, timeoutMs, label) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), timeoutMs) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

try {
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    let releaseCad
    let released = false
    const cadGate = new Promise(resolve => { releaseCad = resolve })
    const heldCad = []
    const errors = []

    try {
      const page = await context.newPage()
      page.setDefaultTimeout(20_000)
      await page.addInitScript(() => {
        window.__pitguideDrawCalls = 0
        for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
          const type = window[name]
          if (!type) continue
          for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
            const original = type.prototype[method]
            if (typeof original !== 'function') continue
            type.prototype[method] = function (...args) {
              window.__pitguideDrawCalls++
              return original.apply(this, args)
            }
          }
        }
      })
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/cad/**', async route => {
        heldCad.push(route.request().url())
        if (heldCad.length === 1) signalFirstCad()
        if (!released) await cadGate
        await route.continue()
      })

      let signalFirstCad
      const sawCad = new Promise(resolve => { signalFirstCad = resolve })
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await page.locator('[data-action="start"]').waitFor({ state: 'visible' })
      await waitFor(sawCad, 30_000, 'initial CAD request')
      await page.locator('#loading').waitFor({ state: 'visible' })
      assert.ok(heldCad.some(file => /\/cad\//.test(new URL(file).pathname)),
        `${url}: CAD requests should remain held before the 3D model is assembled`)
      assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), false,
        'the test context must not be controlled by a service worker')

      const initialTitle = await page.title()
      await page.locator('[data-action="prepare"]').click()
      assert.equal(await page.locator('#sheet h2').innerText(), '作業前の準備',
        `${url}: preparation dialog should open while CAD is pending`)
      assert.ok((await page.locator('#sheet').innerText()).includes('サイド・アンダー'),
        `${url}: preparation should describe the selected side guide`)
      await page.locator('#sheet [data-action="close"]').click()
      assert.equal(await page.title(), initialTitle)

      await page.locator('[data-action="start"]').click()
      const firstStep = await page.locator('.text h2').innerText()
      await page.locator('[data-action="next"]').click()
      const selectedStep = await page.locator('.text h2').innerText()
      assert.notEqual(selectedStep, firstStep, `${url}: step navigation should work before model load`)

      const videoButton = page.locator('[data-action="movie"]')
      await videoButton.waitFor({ state: 'visible' })
      const mp4Response = page.waitForResponse(response =>
        new URL(response.url()).pathname.endsWith('/media/off.mp4'), { timeout: 30_000 })
      await videoButton.click()
      const mediaResponse = await mp4Response
      assert.ok([200, 206].includes(mediaResponse.status()),
        `${url}: MP4 should be accessible while CAD requests remain pending, got ${mediaResponse.status()}`)
      assert.equal(await page.locator('#sheet video').count(), 1)
      await page.locator('#sheet [data-action="close"]').click()
      assert.equal(await page.locator('#sheet').evaluate(dialog => dialog.open), false)
      assert.equal(await page.locator('.text h2').innerText(), selectedStep,
        `${url}: closing the MP4 dialog should preserve the selected step`)
      const drawsBeforeRelease = await page.evaluate(() => window.__pitguideDrawCalls)

      released = true
      releaseCad()
      await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90_000 })
      await page.waitForFunction(before => window.__pitguideDrawCalls > before, drawsBeforeRelease,
        { timeout: 30_000 })
      const canvas = await page.locator('#gl').evaluate(element => ({
        width: element.width,
        height: element.height,
        webgl: Boolean(element.getContext('webgl2') || element.getContext('webgl')),
      }))
      assert.ok(canvas.width > 0 && canvas.height > 0 && canvas.webgl,
        `${url}: the released model should leave a usable WebGL canvas`)
      assert.equal(await page.locator('.text h2').innerText(), selectedStep,
        `${url}: loading the model must not reset the user's selected step`)
      assert.deepEqual(errors, [], `${url}: browser page errors occurred`)
      console.log('PASS initial access:', url, `${heldCad.length} CAD request(s) held`, 'MP4 opened/closed, model rendered after release')
    } finally {
      if (!released) {
        released = true
        releaseCad()
      }
      await context.close()
    }
  }
} finally {
  await browser.close()
}
