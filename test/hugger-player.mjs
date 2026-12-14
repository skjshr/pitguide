import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// A film review uses a separate opt-in server. It intentionally has no SW.
const base = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8031/triumph/daytona-675r/2014/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
const browser = await chromium.launch({channel: process.env.PITGUIDE_RENDER_CHROME === '1' ? 'chrome' : 'chromium'})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  for (const [file, chapter, title, start, targets] of [
    ['off', 0, /見分ける/, 0, 0],
    ['off', 1, /支えて3本/, 6, 3],
    ['off', 2, /本体を取り出す/, 19, 0],
    ['on', 0, /受けを合わせる/, 0, 0],
    ['on', 1, /手でねじを掛ける/, 6, 3],
    ['on', 2, /4 N·mで締める/, 15, 3],
    ['on', 3, /隙間を点検する/, 26, 0],
  ]) {
    const query = '?guide=rear&phase=' + file
    await page.goto(new URL(query, base).href)
    await page.locator('#loading').waitFor({ state: 'hidden' })
    for (let i = 0; i < chapter; i++) await page.locator('[data-action=next]').click()
    assert.match(await page.locator('.text h2').innerText(), title)
    assert.equal(await page.locator('.targets button').count(), targets)
    await page.locator('[data-action=movie]').click()
    await page.waitForFunction(t => {
      const video = document.querySelector('dialog video')
      return video?.readyState >= 2 && !video.paused && video.currentTime > t + 0.04
    }, start)
    const [path, position] = await page.locator('video').evaluate(el => [
      new URL(el.currentSrc).pathname, el.currentTime,
    ])
    assert.ok(path.endsWith('/media/guides/rear/' + file + '.mp4'))
    assert.ok(position < start + 4, 'selected chapter was skipped')
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    assert.match(await page.locator('.text h2').innerText(), title)
    console.log('PASS rear', query, 'at', start, 'seconds')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
