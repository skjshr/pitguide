import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
const parsed = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname), 'preview test must target the local site')
assert.equal(parsed.pathname, '/triumph/daytona-675r/2014/')
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [
  '--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
] })
try {
  // Install the worker from a successful online WebGL visit first. The app
  // intentionally registers it only after the 3D studio has initialized.
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
    serviceWorkers: 'allow',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(90_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('#loading')?.hidden, null, { timeout: 90_000 })

  const mediaState = await page.evaluate(() => ({ present: 'pitMovies' in window, value: window.pitMovies ?? null }))
  assert.equal(mediaState.present, true, 'media.js must define window.pitMovies')
  const movies = mediaState.value
  if (movies === null) {
    process.stdout.write('SKIP test/previews.mjs: video set is absent in this build\n')
    await context.close()
  } else {
    assert.equal(movies.phases.off.chapters.length, 19)
    assert.equal(movies.phases.on.chapters.length, 20)

    await page.waitForFunction(() => document.body.dataset.offline === 'ready', null, { timeout: 90_000 })
    const registration = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker?.getRegistration()
      return reg ? { scope: reg.scope, state: reg.active?.state } : null
    })
    assert.equal(registration?.state, 'activated',
      `a successful WebGL visit registers the offline worker: ${JSON.stringify(registration)}`)

    // The first successful load installs the worker; a reload is then
    // controlled before going offline and blocking WebGL.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller) &&
      document.body.dataset.offline === 'ready', null, { timeout: 90_000 })
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (typeof type === 'string' && /^(webgl2?|experimental-webgl)$/i.test(type)) return null
        return getContext.call(this, type, ...args)
      }
    })
    await context.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller) &&
      document.body.classList.contains('text-only') && !document.querySelector('#loading')?.hidden,
    null, { timeout: 90_000 })
    assert.ok(await page.evaluate(async () => {
      const reply = await fetch('./hero.webp', {cache:'no-store'}).catch(() => null)
      if (!reply?.ok) return false
      const image = await createImageBitmap(await reply.blob())
      return image.width >= 320 && image.height > 0
    }), 'the vehicle image is available offline on the no-WebGL menu')

    const offlineAtlas = await page.evaluate(async () => {
      const response = await fetch('./media/preview.webp', { cache: 'no-store' })
      if (!response.ok) return { ok: false, status: response.status }
      const image = await createImageBitmap(await response.blob())
      return { ok: true, width: image.width, height: image.height }
    })
    assert.deepEqual(offlineAtlas, { ok: true, width: 3600, height: 2352 },
      'the legacy full atlas remains available offline')
    const previewSheets = movies.previews ?? []
    const sheetFiles = previewSheets.length ? previewSheets.map(sheet => sheet.file) : ['preview.webp']
    const sheets = await page.evaluate(async files => Promise.all(files.map(async file => {
      const response = await fetch('./media/' + file, { cache: 'no-store' })
      if (!response.ok) return { file, ok: false, status: response.status }
      const image = await createImageBitmap(await response.blob())
      return { file, ok: true, width: image.width, height: image.height }
    })), sheetFiles)
    assert.ok(sheets.length > 0, 'the movie manifest supplies preview sheets')
    assert.ok(sheets.every(sheet => sheet.ok && sheet.width === 3600),
      `all chapter preview sheets are available offline: ${JSON.stringify(sheets)}`)
    assert.equal(await page.evaluate(() => document.createElement('canvas').getContext('webgl')), null,
      'the test blocks WebGL contexts')

    // The first catalog course is the 19/20-step side-fairing sequence.
    await page.locator('[data-action="select"][data-value="0"]').click()
    await page.locator('[data-action="phase"][data-value="off"]').click()
    await page.locator('[data-action="start"]').click()
    await checkPhase(page, 'off', movies.phases.off.chapters, previewSheets)

    await page.locator('[data-action="home"]').click()
    await page.locator('[data-action="phase"][data-value="on"]').click()
    await page.locator('[data-action="start"]').click()
    await checkPhase(page, 'on', movies.phases.on.chapters, previewSheets)

    // Isolate the narrow, short-height fallback case: no WebGL, offline, and
    // only the final installation step completed. This combines conditions
    // that the viewport, WebKit, and offline-preview checks otherwise exercise
    // separately.
    await page.setViewportSize({ width: 320, height: 568 })
    const dimensions = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }))
    assert.ok(dimensions.scrollWidth <= dimensions.width + 1,
      `offline no-WebGL 320x568: horizontal overflow (${dimensions.scrollWidth}px > ${dimensions.width}px)`)

    const read = page.locator('[data-action="read"]')
    await read.click()
    await page.waitForFunction(() => document.body.classList.contains('reading'))
    for (const selector of ['.warning', '.check', '.tools span', '.estimate']) {
      const visible = await page.locator(`.text ${selector}`).evaluate(el => {
        el.scrollIntoView({block:'end'})
        const range = document.createRange()
        range.selectNodeContents(el)
        const last = Array.from(range.getClientRects()).filter(rect => rect.width && rect.height).at(-1)
        const body = el.closest('.text').getBoundingClientRect()
        const footer = document.querySelector('.bottom').getBoundingClientRect()
        return last && last.top >= body.top - 1 && last.bottom <= Math.min(body.bottom,footer.top) + 1
      })
      assert.ok(visible, `offline no-WebGL 320x568: ${selector} last line must be readable above the controls`)
    }
    await page.locator('[data-action="done"]').click()
    await page.waitForFunction(() => /完了\s*1/.test(document.querySelector('.readout')?.textContent ?? ''))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller) &&
      document.body.classList.contains('text-only'), null, { timeout: 90_000 })
    assert.equal(await page.evaluate(() => document.createElement('canvas').getContext('webgl')), null,
      'offline no-WebGL 320x568: WebGL remains unavailable after reload')
    await page.locator('[data-action="resume"]').click()
    await page.locator('.readout').waitFor({ state: 'visible' })
    assert.match(await page.locator('.readout').innerText(), /完了\s*1/,
      'offline no-WebGL 320x568: completed-step count is visible after reload and resume')

    assert.deepEqual(errors, [], 'no uncaught page errors while WebGL is unavailable')
    process.stdout.write('checked online worker installation, offline no-WebGL 39-step preview access, and 320x568 progress resume\n')
    await context.close()

    // A separate fresh context verifies the actual no-WebGL-first-visit
    // fallback: it must show the preview online without registering the SW
    // and issuing a second wave of CAD requests through its installer.
    const fallbackContext = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
      serviceWorkers: 'allow',
    })
    const fallbackPage = await fallbackContext.newPage()
    fallbackPage.setDefaultTimeout(90_000)
    const cadRequests = new Map()
    fallbackPage.on('request', request => {
      const pathname = new URL(request.url()).pathname
      if (pathname.includes('/cad/')) cadRequests.set(pathname, (cadRequests.get(pathname) ?? 0) + 1)
    })
    const previewResponsePromise = fallbackPage.waitForResponse(response =>
      /\/media\/(?:open-off|preview)\.webp$/.test(new URL(response.url()).pathname),
    { timeout: 90_000 })
    await fallbackPage.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (typeof type === 'string' && /^(webgl2?|experimental-webgl)$/i.test(type)) return null
        return getContext.call(this, type, ...args)
      }
    })
    const directStep = new URL(url)
    directStep.searchParams.set('guide', 'side')
    await fallbackPage.goto(directStep.href, { waitUntil: 'domcontentloaded' })
    await fallbackPage.locator('#step-preview').waitFor({ state: 'visible', timeout: 90_000 })
    await fallbackPage.waitForFunction(() => document.body.classList.contains('text-only'))
    const previewResponse = await previewResponsePromise
    assert.equal(previewResponse.status(), 200, 'the no-WebGL fallback preview loads directly online')
    const previewBytes = await previewResponse.body()
    assert.equal(previewBytes.toString('ascii', 0, 4), 'RIFF', 'fallback preview has a WebP RIFF header')
    assert.equal(previewBytes.toString('ascii', 8, 12), 'WEBP', 'fallback preview has a WebP signature')
    const fallbackImage = await fallbackPage.locator('#step-preview').evaluate(el => getComputedStyle(el).backgroundImage)
    assert.match(fallbackImage, /(?:open-off|preview)\.webp/, 'the opening chapter preview appears online without WebGL')
    assert.ok([...cadRequests.values()].every(count => count === 1),
      `each CAD request started before fallback is unique (zero is valid): ${JSON.stringify([...cadRequests])}`)
    const fallbackCacheState = await fallbackPage.evaluate(async () => ({
      registrations: (await navigator.serviceWorker?.getRegistrations() ?? []).length,
      controlled: Boolean(navigator.serviceWorker?.controller),
      caches: await caches.keys(),
    }))
    assert.deepEqual(fallbackCacheState, { registrations: 0, controlled: false, caches: [] },
      'a new no-WebGL-first visit shows its preview without installing an offline cache')
    await fallbackContext.close()
  }
} finally {
  await browser.close()
}

async function checkPhase(page, phase, chapters, previewSheets = []) {
  for (let index = 0; index < chapters.length; index++) {
    const chapter = chapters[index]
    const preview = page.locator('#step-preview')
    await preview.waitFor({ state: 'visible' })
    assert.equal(await page.locator('body').evaluate(element => element.classList.contains('working')), true,
      `${phase} chapter ${index}: preview is in the active work view`)
    assert.equal((await page.locator('.text h2').innerText()).trim(), chapter.title,
      `${phase} chapter ${index}: the displayed procedure matches the atlas order`)
    const actual = await preview.evaluate(element => {
      const style = getComputedStyle(element)
      return { image: style.backgroundImage, position: style.backgroundPosition }
    })
    const globalIndex = (phase === 'off' ? 0 : 19) + index
    const sheet = previewSheets.find(item => item.tiles.includes(globalIndex))
    const atlasIndex = sheet ? sheet.tiles.indexOf(globalIndex) : globalIndex
    const rows = sheet ? Math.ceil(sheet.tiles.length / 5) : 8
    const column = atlasIndex % 5
    const row = Math.floor(atlasIndex / 5)
    const expectedX = column * 25
    const expectedY = row * 100 / Math.max(1, rows - 1)
    const positions = actual.position.split(/\s+/).map(value => Number.parseFloat(value))
    const expectedFile = sheet?.file ?? 'preview.webp'
    assert.match(actual.image, new RegExp(expectedFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `${phase} chapter ${index}: expected ${expectedFile} preview sheet`)
    assert.equal(positions.length, 2, `${phase} chapter ${index}: background position has x and y values`)
    assert.ok(Math.abs(positions[0] - expectedX) < 0.01,
      `${phase} chapter ${index}: expected column ${expectedX}%, got ${positions[0]}%`)
    assert.ok(Math.abs(positions[1] - expectedY) < 0.02,
      `${phase} chapter ${index}: expected atlas row ${expectedY}%, got ${positions[1]}%`)
    if (index + 1 < chapters.length) {
      await page.locator('[data-action="next"]').click()
    }
  }
}
