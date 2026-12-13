import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
const parsed = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname), 'preview test must target the local site')
assert.equal(parsed.pathname, '/triumph/daytona-675r/2014/')
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--disable-gpu'] })
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null
      return getContext.call(this, type, ...args)
    }
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.offline === 'ready', null, { timeout: 20_000 })

  const mediaState = await page.evaluate(() => ({ present: 'pitMovies' in window, value: window.pitMovies ?? null }))
  assert.equal(mediaState.present, true, 'media.js must define window.pitMovies')
  const movies = mediaState.value
  if (movies === null) {
    process.stdout.write('SKIP test/previews.mjs: video set is absent in this build\n')
    await context.close()
  } else {
    assert.equal(movies.phases.off.chapters.length, 19)
    assert.equal(movies.phases.on.chapters.length, 20)

    // First online load installs the worker; the next load becomes controlled.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller))
    await context.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller))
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
      'the atlas is available from the service worker while offline')
    assert.equal(await page.evaluate(() => document.createElement('canvas').getContext('webgl')), null,
      'the test blocks WebGL contexts')

    // The first catalog course is the 19/20-step side-fairing sequence.
    await page.locator('[data-action="select"][data-value="0"]').click()
    await page.locator('[data-action="phase"][data-value="off"]').click()
    await page.locator('[data-action="start"]').click()
    await checkPhase(page, 'off', movies.phases.off.chapters)

    await page.locator('[data-action="home"]').click()
    await page.locator('[data-action="phase"][data-value="on"]').click()
    await page.locator('[data-action="start"]').click()
    await checkPhase(page, 'on', movies.phases.on.chapters)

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
    await page.waitForFunction(() => document.body.dataset.offline === 'ready' && Boolean(navigator.serviceWorker?.controller))
    assert.equal(await page.evaluate(() => document.createElement('canvas').getContext('webgl')), null,
      'offline no-WebGL 320x568: WebGL remains unavailable after reload')
    await page.locator('[data-action="resume"]').click()
    await page.locator('.readout').waitFor({ state: 'visible' })
    assert.match(await page.locator('.readout').innerText(), /完了\s*1/,
      'offline no-WebGL 320x568: completed-step count is visible after reload and resume')

    assert.deepEqual(errors, [], 'no uncaught page errors while WebGL is unavailable')
    process.stdout.write('checked preview atlas offline access and 320x568 no-WebGL read/complete/reload path\n')
    await context.close()
  }
} finally {
  await browser.close()
}

async function checkPhase(page, phase, chapters) {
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
    const atlasIndex = (phase === 'off' ? 0 : 19) + index
    const column = atlasIndex % 5
    const row = Math.floor(atlasIndex / 5)
    const expectedX = column * 25
    const expectedY = row * 100 / 7
    const positions = actual.position.split(/\s+/).map(value => Number.parseFloat(value))
    assert.match(actual.image, /preview\.webp/, `${phase} chapter ${index}: preview atlas is the background`)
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
