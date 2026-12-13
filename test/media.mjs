import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? process.argv[2]
assert.ok(url, 'Set PITGUIDE_URL to the staged localhost preview URL (or pass it as argv[2])')
const pageUrl = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(pageUrl.hostname), 'PITGUIDE_URL must point to localhost')

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader'],
})
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
})
const pageErrors = []
const mediaResponses = []
const failedMediaRequests = []

try {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('response', response => {
    if (/\/media\/(off|on)\.mp4(?:$|\?)/.test(response.url())) {
      mediaResponses.push({ url: response.url(), status: response.status(), range: response.request().headers()['range'] })
    }
  })
  page.on('requestfailed', request => {
    if (/\/media\/(off|on)\.mp4(?:$|\?)/.test(request.url())) {
      failedMediaRequests.push({ url: request.url(), error: request.failure()?.errorText ?? 'unknown' })
    }
  })

  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('button[data-action="start"]').waitFor({ state: 'visible' })
  assert.match(await page.title(), /Daytona 675R/)

  // The side guide is first in the public menu. Choose it explicitly so the
  // chapter index is guaranteed to correspond to the staged full procedure.
  await page.locator('button[data-action="select"]').filter({ hasText: 'サイド・アンダー' }).click()

  async function checkPhase(phase) {
    await page.locator(`button[data-action="phase"][data-value="${phase}"]`).click()
    await page.locator('button[data-action="start"]').click()
    await page.locator('button[data-action="next"]').click()
    const selectedTitle = await page.locator('.text h2').innerText()
    assert.match(selectedTitle, phase==='off'?/バッテリー/:/右カウルのフックを溝に合わせる/, `${phase}: unexpected second chapter`)

    const expected = await page.evaluate(phaseName => {
      const data = window.pitMovies
      if (!data) return null
      const chapter = data.phases[phaseName].chapters[1]
      return { id: chapter.id, title: chapter.title, time: chapter.startFrame / data.fps }
    }, phase)
    assert.ok(expected && expected.id, `${phase}: staged chapter metadata is unavailable`)

    assert.equal(selectedTitle,expected.title)
    await page.locator('button[data-action="movie"]').click()
    const video = page.locator('dialog video')
    await video.waitFor({ state: 'visible' })
    await page.waitForFunction(() => {
      const element = document.querySelector('dialog video')
      return element && element.readyState >= 1 && Number.isFinite(element.duration)
    })

    const source = await video.evaluate(element => element.currentSrc)
    assert.match(source, new RegExp(`/media/${phase}\\.mp4(?:#|$)`), `${phase}: wrong phase video`)
    await page.waitForFunction(target => {
      const element = document.querySelector('dialog video')
      return element && Math.abs(element.currentTime - target) < 1.5
    }, expected.time)

    // Confirm byte seeking against the same staged media URL. This request is
    // intentionally separate from metadata loading so the 206 assertion is
    // deterministic even when a browser initially asks for the full file.
    const rangeResult = await page.evaluate(async currentSrc => {
      const mediaUrl = currentSrc.split('#', 1)[0]
      const response = await fetch(mediaUrl, { headers: { Range: 'bytes=0-1023' } })
      const bytes = await response.arrayBuffer()
      return {
        status: response.status,
        contentRange: response.headers.get('content-range'),
        contentType: response.headers.get('content-type'),
        size: bytes.byteLength,
      }
    }, source)
    assert.equal(rangeResult.status, 206, `${phase}: MP4 range request did not return 206`)
    assert.match(rangeResult.contentRange ?? '', /^bytes 0-1023\//)
    assert.match(rangeResult.contentType ?? '', /video\/mp4/)
    assert.equal(rangeResult.size, 1024)

    await video.evaluate(element => element.play())
    await page.waitForFunction(() => {
      const element = document.querySelector('dialog video')
      return element && !element.paused && element.currentTime > 0
    })
    const playingAt = await video.evaluate(element => element.currentTime)
    await page.waitForTimeout(350)
    const advancedTo = await video.evaluate(element => element.currentTime)
    assert.ok(advancedTo > playingAt, `${phase}: video did not advance during playback`)

    await video.evaluate(element => element.pause())
    const pausedAt = await video.evaluate(element => element.currentTime)
    assert.equal(await video.evaluate(element => element.paused), true)
    await page.waitForTimeout(350)
    assert.ok(Math.abs((await video.evaluate(element => element.currentTime)) - pausedAt) < 0.05,
      `${phase}: video time changed while paused`)
    assert.equal(await video.evaluate(element => element.error), null, `${phase}: media element reported an error`)
    console.log(`${phase}: selected chapter seek, MP4 playback/pause, and 206 byte range passed`)

    await page.locator('dialog [data-action="close"]').click()
    await page.locator('button[data-action="home"]').click()
  }

  await checkPhase('off')
  await checkPhase('on')
  // Closing a video dialog can abort the browser's next range/preload request.
  // That is expected cleanup; a transport/server failure is not.
  const mediaTransportFailures = failedMediaRequests.filter(({ error }) => error !== 'net::ERR_ABORTED')
  assert.deepEqual(mediaTransportFailures, [], 'MP4 transport requests failed')
  assert.deepEqual(pageErrors, [], 'browser page errors occurred')
  assert.ok(mediaResponses.some(response => response.status === 206), 'No browser MP4 request received a 206 response')
  console.log(`PASS: staged off/on MP4 media workflow without page or media errors (${failedMediaRequests.length - mediaTransportFailures.length} expected aborts on close)`)
} finally {
  await context.close()
  await browser.close()
}
