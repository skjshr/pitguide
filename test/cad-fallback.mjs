import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const target = new URL(process.env.PITGUIDE_URL ??
  'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/')
target.search = ''
target.hash = ''
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname),
  `cad-fallback test must use a local preview: ${target.href}`)
assert.ok(target.pathname.replace(/\/+$/, '').endsWith('/side'),
  `cad-fallback test must target the side guide: ${target.href}`)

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
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const cadRequests = []
  const cadFailures = []
  const pageErrors = []

  try {
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    await page.addInitScript(() => {
      window.__webglAttempts = 0
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (this.id === 'gl' && /^webgl2?$|^experimental-webgl$/.test(String(type))) {
          window.__webglAttempts++
          return null
        }
        return original.call(this, type, ...args)
      }
    })
    page.on('pageerror', error => pageErrors.push(error.message))
    let signalCadFailure
    const sawCadFailure = new Promise(resolve => { signalCadFailure = resolve })
    page.on('requestfailed', request => {
      if (/\/cad\//.test(new URL(request.url()).pathname)) {
        cadFailures.push({ url: request.url(), error: request.failure()?.errorText ?? '' })
        signalCadFailure()
      }
    })

    // Hold CAD responses briefly so the synchronous WebGL failure has time to
    // abort the in-flight fetches. Fulfilled bytes are only a fallback for a
    // broken abort path; the assertions below require cancellation first.
    await page.route('**/cad/**', async route => {
      cadRequests.push(route.request().url())
      await new Promise(resolve => setTimeout(resolve, 1_500))
      try {
        await route.fulfill({
          status: 200,
          contentType: 'application/octet-stream',
          body: Buffer.alloc(16),
        })
      } catch {
        // An aborted page request can invalidate its outstanding route.
      }
    })

    await page.goto(target.href, { waitUntil: 'domcontentloaded' })
    await waitFor(page.waitForFunction(() =>
      document.body.classList.contains('text-only') &&
      document.querySelector('#loading')?.textContent.includes('3Dを読み込めません'),
    null, { timeout: 25_000 }), 30_000, 'text-only fallback')

    assert.ok(await page.evaluate(() => window.__webglAttempts > 0),
      'the test must force WebGL context creation to fail')
    assert.ok(cadRequests.length > 0, 'the scene must start at least one CAD request')
    await waitFor(sawCadFailure, 8_000, 'an in-flight CAD request cancellation')
    assert.ok(cadFailures.length > 0,
      'WebGL failure should cancel at least one in-flight CAD request')
    assert.ok(cadFailures.some(item => /ERR_ABORTED|abort|cancel/i.test(item.error)),
      `CAD request should fail as cancelled: ${JSON.stringify(cadFailures)}`)

    assert.equal(await page.evaluate(() => document.body.classList.contains('text-only')), true,
      'the app should switch to its text-only fallback')
    assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), false,
      'the test must not be controlled by a service worker')
    await page.locator('[data-action="start"]').click()
    await page.locator('.text h2').waitFor({ state: 'visible' })
    assert.ok((await page.locator('.text h2').innerText()).length > 0,
      'the procedure should remain usable in text-only mode')
    assert.deepEqual(pageErrors, [], 'browser page errors occurred')

    console.log('PASS CAD fallback:', target.href,
      `${cadRequests.length} CAD request(s) observed, ${cadFailures.length} cancelled, text procedure usable`)
  } finally {
    await context.close()
  }

  // Control run: ordinary CAD responses must complete successfully and must
  // not be counted as cancellations by the failure-path assertion above.
  const controlContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  try {
    const page = await controlContext.newPage()
    await page.addInitScript(() => {
      const NativeWorker = window.Worker
      window.__frameSections = 0
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          super(url, options)
          if (/frame-[a-f0-9]{16}\.js$/.test(String(url))) {
            this.addEventListener('message', ({data}) => {
              if (data.every(({positions, normals, rgb}) =>
                positions instanceof Float32Array && positions.length > 0 &&
                normals instanceof Float32Array && normals.length === positions.length &&
                rgb instanceof Float32Array && rgb.length === positions.length))
                window.__frameSections = data.length
            }, {once:true})
          }
        }
      }
    })
    page.setDefaultTimeout(20_000)
    const cadRequests = []
    const cadFailures = []
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('request', request => {
      if (/\/cad\//.test(new URL(request.url()).pathname)) cadRequests.push(request.url())
    })
    page.on('requestfailed', request => {
      if (/\/cad\//.test(new URL(request.url()).pathname)) cadFailures.push(request.url())
    })

    await page.goto(target.href, { waitUntil: 'domcontentloaded' })
    const ready = () => page.waitForFunction(() => {
      const loading = document.querySelector('#loading')
      return loading?.hidden === true && !document.body.classList.contains('text-only')
    }, null, { timeout: 90_000 })
    await ready()
    assert.ok(await page.evaluate(() => window.__frameSections > 0), 'worker should return valid typed geometry')
    assert.ok(cadRequests.length > 0, 'the normal control run should request CAD assets')
    assert.deepEqual(cadFailures, [],
      `successful CAD responses must not be mistaken for cancellations: ${JSON.stringify(cadFailures)}`)
    const canvas = await page.locator('#gl').evaluate(element => ({
      width: element.width,
      height: element.height,
      webgl: Boolean(element.getContext('webgl2') || element.getContext('webgl')),
    }))
    assert.ok(canvas.width > 0 && canvas.height > 0 && canvas.webgl,
      'the normal control run should retain a usable WebGL canvas')
    assert.deepEqual(pageErrors, [], 'browser page errors occurred during the normal control run')
    console.log('PASS CAD control:', target.href,
      `${cadRequests.length} CAD request(s) completed without cancellation`)
    const picture = () => page.locator('#gl').screenshot({ animations:'disabled' })
    const expected = await picture()
    let blocked = 0
    await page.route('**/frame-*.js', route => { blocked++; return route.abort() })
    await page.reload({ waitUntil:'domcontentloaded' })
    await ready()
    assert.equal(blocked, 1)
    assert.equal(await page.evaluate(() => window.__frameSections), 0)
    assert.deepEqual(cadFailures, [])
    assert.deepEqual(pageErrors, [])
    assert.ok(expected.equals(await picture()), 'worker and synchronous fallback must render the same motorcycle')
    console.log('PASS blocked worker renders the same 3D canvas')
  } finally {
    await controlContext.close()
  }
} finally {
  await browser.close()
}
