import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// Isolated offline/recovery smoke test. Progress is stored only in this fresh
// Playwright context; no user's browser profile or external data is touched.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configured = new URL(process.env.PITGUIDE_URL ?? 'https://pitguide.skjshr.com/')
const guideUrl = new URL('/triumph/daytona-675r/2014/side/', configured.origin).href
const evidence = path.join(project, '.local', 'qa', 'side-offline', `run-${Date.now()}`)
await mkdir(evidence, { recursive: true })

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu'],
})
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  serviceWorkers: 'allow',
})
const page = await context.newPage()
page.setDefaultTimeout(30_000)
const pageErrors = []
page.on('pageerror', error => pageErrors.push(error.message))
const result = { url: guideUrl, checks: {}, screenshots: [] }

try {
  const response = await page.goto(guideUrl, { waitUntil: 'domcontentloaded' })
  assert.ok(response && response.status() < 400, `guide HTTP ${response?.status()}`)
  await page.locator('#loading').waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.body.dataset.offline === 'ready')
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller)

  // Save one completion through the UI, then reload while network is disabled.
  await page.locator('[data-action="start"]').click()
  await page.locator('[data-action="done"]').click()
  await page.waitForFunction(() => /完了\s*1/.test(document.querySelector('.readout')?.innerText ?? ''))
  await shot('progress-online.png')
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('#loading').waitFor({ state: 'hidden' })
  await page.locator('[data-action="resume"]').waitFor({ state: 'visible' })
  await page.locator('[data-action="resume"]').click()
  const progress = await page.locator('.readout').innerText()
  assert.match(progress, /完了\s*1/, `offline reload preserves progress: ${progress}`)
  const canvas = page.locator('canvas').first()
  const offline3d = await canvas.evaluate(el => ({ width: el.width, height: el.height }))
  assert.ok(offline3d.width > 0 && offline3d.height > 0, 'cached 3D remains available offline')
  await shot('progress-restored-offline.png')
  result.checks.offlineProgress = progress
  result.checks.offline3d = offline3d

  // The movie notice should explain that video needs network access.
  await page.locator('[data-action="home"]').click()
  await page.locator('[data-action="film-start"]').click()
  const still = page.locator('dialog .film-still')
  await still.waitFor({ state: 'visible' })
  const position = () => still.evaluate(el => {
    const css = getComputedStyle(el)
    return [css.backgroundImage,css.backgroundPosition].join(' ')
  })
  const startPosition = await position()
  const chapter = page.locator('dialog .film select')
  await chapter.selectOption('1')
  assert.notEqual(await position(), startPosition)
  assert.ok((await still.getAttribute('aria-label')).includes((await chapter.locator('option:checked').innerText()).slice(2).trim()))
  assert.ok(await page.locator('dialog .film-alert').innerText())
  assert.match(await page.locator('dialog .film [role=status]').innerText(), /参考画像/)
  const notice = await page.locator('dialog').innerText()
  assert.match(notice, /動画は通信が必要|動画を読み込めません.*通信/s,
    'offline movie sheet explains the connectivity requirement')
  result.checks.offlineMovieNotice = notice.match(/[^\n]*動画[^\n]*通信[^\n]*/)?.[0] ?? '通信の説明あり'
  await shot('movie-notice-offline.png')
  await page.keyboard.press('Escape')

  // Search, inspect and return to the matching guide with no network. The
  // front lamp has two side-specific workbench entries in the scoped build.
  await page.locator('[data-action="oem"]').first().click()
  const search = page.locator('#number-search')
  await search.fill('T2701037')
  const left = page.locator('#oem-list a[href*="cad.html"]')
  const lamp = new URL(await left.getAttribute('href'), guideUrl)
  assert.equal(lamp.searchParams.get('part'), 'lamp')
  assert.equal(lamp.searchParams.get('side'), 'L')
  await search.fill('T2309569NW')
  const link = page.locator('#oem-list a[href*="cad.html"]')
  await Promise.all([page.waitForURL('**/side/cad.html?*'), link.click()])
  await page.locator('#piece').waitFor({state:'visible'})
  assert.equal(await page.locator('#piece').inputValue(), 'tailR')
  assert.equal(await page.locator('[data-style="solo"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('a[download]').count(), 0)
  await page.locator('[data-dir="reverse"]').click()
  assert.equal(await page.locator('[data-dir="reverse"]').getAttribute('aria-pressed'), 'true')
  await shot('cad-offline.png')
  result.checks.offlinePart = page.url()
  // An assembled view locates the selected part. Tapping the ring must
  // reopen that part even if another surface occludes it at this angle.
  await page.locator('[data-style="bike"]').click()
  assert.equal(await page.locator('#gap').inputValue(), '0')
  const marker = await page.locator('#overlay').evaluate(canvas => {
    const { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
    let n = 0, x = 0, y = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128 || data[i] < 160 || data[i + 1] > 90) continue
      n++
      x += (i / 4) % width
      y += Math.floor(i / 4 / width)
    }
    if (!n) throw new Error('No part marker on the assembled motorcycle')
    return { x: x / n * canvas.clientWidth / width, y: y / n * canvas.clientHeight / height }
  })
  await page.locator('#gl').click({ position: marker })
  assert.equal(await page.locator('[data-style="solo"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('#piece').inputValue(), 'tailR')
  await Promise.all([page.waitForURL('**/side/?guide=tail'), page.locator('#how').click()])
  await page.locator('.readout').waitFor()
  await page.locator('[data-action="home"]').click()

  // Restoring network must allow the same preview movie to load and play.
  await context.setOffline(false)
  await page.locator('[data-action="film-start"]').click()
  const video = page.locator('video').first()
  await video.waitFor({ state: 'visible' })
  await video.evaluate(el => el.readyState >= 1 ? Promise.resolve() : new Promise((resolve, reject) => {
    el.addEventListener('loadedmetadata', resolve, { once: true })
    el.addEventListener('error', () => reject(new Error(`video load failed: ${el.currentSrc}`)), { once: true })
  }))
  const media = await video.evaluate(el => ({ src: el.currentSrc, duration: el.duration, seekable: el.seekable.length }))
  assert.ok(media.duration > 1 && media.seekable > 0, 'video metadata and seek range return online')
  await video.evaluate(el => el.play())
  await page.waitForFunction(() => {
    const el = document.querySelector('video')
    return !!el && !el.paused && el.currentTime > 0.5
  })
  result.checks.onlineVideo = { ...media, playingAt: await video.evaluate(el => el.currentTime) }
  await shot('movie-playing-online.png')
  // A tab still handling an old event may read after the new worker has
  // retired its cache. A read must fall back without re-creating that cache.
  // This browser context is disposable and has its own CacheStorage.
  const retired = await page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => name.startsWith('pitguide-side-2014-'))
    if (names.length !== 1) throw new Error('expected one installed guide generation')
    const [name] = names
    const key = new URL('bench.css', location.href)
    const prior = await caches.match(key, { cacheName: name })
    if (!prior || !await caches.delete(name)) throw new Error('missing guide cache')
    const response = await fetch(key, { cache: 'reload' })
    return {
      sameBytes: response.ok && await response.text() === await prior.text(),
      reopened: await caches.has(name),
    }
  })
  assert.deepEqual(retired, { sameBytes: true, reopened: false })
  result.checks.retiredCache = retired
  assert.deepEqual(pageErrors, [], 'no page errors')
  result.status = 'PASS'
} catch (error) {
  result.status = 'FAIL'
  result.failure = error instanceof Error ? error.stack : String(error)
  throw error
} finally {
  result.pageErrors = pageErrors
  await writeFile(path.join(evidence, 'report.json'), JSON.stringify(result, null, 2) + '\n')
  await context.close()
  await browser.close()
}

console.log(`PASS isolated offline recovery smoke; evidence: ${evidence}`)

async function shot(name) {
  await page.screenshot({ path: path.join(evidence, name), fullPage: true })
  result.screenshots.push(name)
}
