import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// Read-only smoke test for the public side-cowl flow. Browser captures and
// the result report are written only below .local/qa/side-browser/.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configured = new URL(process.env.PITGUIDE_URL ?? 'https://pitguide.skjshr.com/')
const homeUrl = new URL('/', configured.origin).href
const sidePath = '/triumph/daytona-675r/2014/side/'
const sideUrl = new URL(sidePath, configured.origin).href
const out = path.join(project, '.local', 'qa', 'side-browser', `run-${Date.now()}`)
const viewport = { width: 390, height: 844 }
await mkdir(out, { recursive: true })

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu'],
})
const report = { urls: {}, viewport, screenshots: [], checks: {}, pageErrors: [] }
let context

try {
  context = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.setDefaultTimeout(25_000)
  page.on('pageerror', error => report.pageErrors.push(error.message))

  const home = await page.goto(homeUrl, { waitUntil: 'domcontentloaded' })
  assert.ok(home && home.status() < 400, `garage returned HTTP ${home?.status()}`)
  report.urls.home = { status: home.status(), url: page.url() }
  await page.screenshot({ path: path.join(out, 'garage.png'), fullPage: true })
  report.screenshots.push('garage.png')
  const cowlLink = page.locator(`a[href="${sidePath}?course=side"]`).filter({ hasText: 'カウル脱着' })
  await cowlLink.waitFor({ state: 'visible' })
  await cowlLink.click()
  await page.waitForURL(url => url.pathname === sidePath)
  await page.locator('#loading').waitFor({ state: 'hidden' })
  const start = page.locator('[data-action="start"]')
  await start.waitFor({ state: 'visible' })
  report.urls.side = { url: page.url() }
  const canvas = page.locator('canvas').first()
  await canvas.waitFor({ state: 'visible' })
  report.checks.side3D = await canvas.evaluate(el => ({
    width: el.width,
    height: el.height,
    webgl: !!el.getContext('webgl2') || !!el.getContext('webgl'),
  }))
  assert.ok(report.checks.side3D.width > 0 && report.checks.side3D.height > 0,
    'side guide 3D canvas is initialized')
  assert.ok(report.checks.side3D.webgl, 'side guide has a WebGL context')
  await page.screenshot({ path: path.join(out, 'side-guide.png'), fullPage: true })
  report.screenshots.push('side-guide.png')

  // A preview must seek to its own chapter without checking off any work.
  const saved = await page.evaluate(() => JSON.stringify(localStorage))
  report.checks.previews = []
  for (const phase of ['off', 'on']) {
    await page.locator(`[data-action="phase"][data-value="${phase}"]`).click()
    const links = page.locator('[data-action="film-at"]')
    assert.equal(await links.count(), 4)
    for (const link of await links.all()) {
      const id = await link.getAttribute('data-value')
      const expected = await page.evaluate(({ phase, id }) => {
        const { phases, fps } = window.pitMovies
        const chapters = phases[phase].chapters
        const index = chapters.findIndex(c => c.id === id)
        return { index, start: chapters[index].startFrame / fps }
      }, { phase, id })
      await link.click()
      await page.waitForFunction(start => {
        const v = document.querySelector('dialog video')
        return v && v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - start) < 2
      }, expected.start)
      assert.equal(await page.locator('.film select').inputValue(), String(expected.index))
      await page.locator('[data-action="close"]').click()
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), saved)
      report.checks.previews.push({ phase, id, ...expected })
    }
  }
  await page.locator('[data-action="phase"][data-value="off"]').click()

  // Preview MP4: confirm actual playback and a seek into its middle section.
  await page.locator('[data-action="film-start"]').click()
  const video = page.locator('video').first()
  await video.waitFor({ state: 'visible' })
  await video.evaluate(el => el.readyState >= 1 ? Promise.resolve() : new Promise((resolve, reject) => {
    el.addEventListener('loadedmetadata', resolve, { once: true })
    el.addEventListener('error', () => reject(new Error(`video load failed: ${el.currentSrc}`)), { once: true })
  }))
  const media = await video.evaluate(el => ({ src: el.currentSrc, duration: el.duration, seekable: el.seekable.length }))
  assert.ok(media.duration > 1 && media.seekable > 0, 'MP4 has metadata and a seekable range')
  await video.evaluate(el => el.play())
  await page.waitForFunction(() => {
    const el = document.querySelector('video')
    return !!el && !el.paused && el.currentTime > 0.5
  })
  await page.screenshot({ path: path.join(out, 'movie-playing.png'), fullPage: true })
  report.screenshots.push('movie-playing.png')
  const seek = Math.min(media.duration * 0.62, media.duration - 0.5)
  await video.evaluate((el, time) => { el.pause(); el.currentTime = time }, seek)
  await page.waitForFunction(target => {
    const el = document.querySelector('video')
    return !!el && !el.seeking && Math.abs(el.currentTime - target) < 0.4
  }, seek)
  report.checks.mp4 = { ...media, seekedTo: await video.evaluate(el => el.currentTime) }
  await page.screenshot({ path: path.join(out, 'movie-seek.png'), fullPage: true })
  report.screenshots.push('movie-seek.png')
  await page.keyboard.press('Escape')
  await start.waitFor({ state: 'visible' })

  await start.click()
  await page.locator('[data-action="play"]').waitFor({ state: 'visible' })
  await page.locator('input[type="range"]').waitFor({ state: 'visible' })
  await page.locator('#loading').waitFor({ state: 'hidden' })
  await page.screenshot({ path: path.join(out, 'off-first.png'), fullPage: true })
  report.screenshots.push('off-first.png')
  report.checks.workCanvas = await page.locator('canvas').first().evaluate(el => ({ width: el.width, height: el.height }))
  assert.ok(report.checks.workCanvas.width > 0 && report.checks.workCanvas.height > 0,
    'work 3D canvas remains initialized')

  // Use the visible step list so the right and left tasks are selected by
  // their labels rather than assuming their order or a generic side toggle.
  for (const pattern of [
    /右カウルのフック/,
    /左カウルのフック/,
    /左レギュレーター/,
  ]) {
    await selectStepByTitle(page, pattern)
    const title = await page.locator('.text h2').innerText()
    const name = safeName(title)
    const filename = `off-${name}.png`
    await page.screenshot({ path: path.join(out, filename), fullPage: true })
    report.screenshots.push(filename)
    report.checks[`off-${name}`] = { title, location: await page.locator('.text .location').innerText() }
  }

  await page.locator('[data-action="home"]').click()
  const installation = page.locator('[data-action="phase"][data-value="on"]')
  await installation.click()
  assert.equal(await installation.getAttribute('aria-pressed'), 'true', 'installation phase is selected')
  await page.locator('[data-action="start"]').click()
  await page.locator('input[type="range"]').waitFor({ state: 'visible' })
  assert.match(await page.locator('.readout').innerText(), /取り付け/, 'installation work starts')
  await page.screenshot({ path: path.join(out, 'on-first.png'), fullPage: true })
  report.screenshots.push('on-first.png')
  for (const pattern of [/右ウインカーを接続/, /左ウインカーを接続/, /左レギュレーター.*接続/]) {
    await selectStepByTitle(page, pattern)
    const title = await page.locator('.text h2').innerText()
    const name = safeName(title)
    const filename = `on-${name}.png`
    await page.screenshot({ path: path.join(out, filename), fullPage: true })
    report.screenshots.push(filename)
    report.checks[`on-${name}`] = { title, location: await page.locator('.text .location').innerText() }
  }

  assert.deepEqual(report.pageErrors, [], 'no uncaught page errors')
  report.result = 'PASS'
  await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  process.stdout.write(`PASS side browser smoke; captures: ${out}\n`)
} catch (error) {
  report.result = 'FAIL'
  report.failure = error instanceof Error ? error.stack : String(error)
  await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  throw error
} finally {
  await context?.close()
  await browser.close()
}

async function selectStepByTitle(page, titlePattern) {
  const listButton = page.locator('[data-action="steps"]')
  await listButton.click()
  const jumpButtons = page.locator('dialog [data-action="jump"]')
  await jumpButtons.first().waitFor({ state: 'visible' })
  const candidates = await jumpButtons.evaluateAll(buttons => buttons.map(button => ({
    label: button.innerText.trim(),
    value: button.dataset.value,
  })))
  const candidate = candidates.find(row => titlePattern.test(row.label))
  assert.ok(candidate, `step list contains ${titlePattern}: ${candidates.map(row => row.label).join(' | ')}`)
  await page.locator(`dialog [data-action="jump"][data-value="${candidate.value}"]`).click()
  assert.match(await page.locator('.text h2').innerText(), titlePattern,
    `selected step matches ${titlePattern}`)
}

function safeName(value) {
  return value.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
}
