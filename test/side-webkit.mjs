import assert from 'node:assert/strict'
import { webkit } from 'playwright'

// Desktop WebKit with touch input. This is not an iOS device test.
const base = new URL('/triumph/daytona-675r/2014/side/', process.env.PITGUIDE_URL ?? 'https://pitguide.skjshr.com/')
const browser = await webkit.launch()
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  for (const [phase, id] of [['off', 'fairing-hook-off-l'], ['on', 'regulator-on-l']]) {
    const url = new URL(base)
    url.searchParams.set('film', id)
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    assert.equal(response.status(), 200)
    const film = page.locator('dialog video')
    await film.waitFor({ state: 'attached' })
    const select = page.locator('dialog .film select')
    const { index, times } = await page.evaluate(({ phase, id }) => {
      const { phases, fps } = window.pitMovies
      const chapters = phases[phase].chapters
      return { index: chapters.findIndex(c => c.id === id), times: chapters.map(c => c.startFrame / fps) }
    }, { phase, id })
    const seeked = async i => {
      await page.waitForFunction(t => {
        const v = document.querySelector('dialog video')
        return v.error || (v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 2)
      }, times[i])
      assert.equal(await film.evaluate(v => v.error?.code ?? 0), 0, 'MP4 playback error')
      assert.equal(await select.inputValue(), String(i))
    }
    await seeked(index)
    const time = await film.evaluate(async v => { await v.play(); return v.currentTime })
    await page.waitForFunction(t => document.querySelector('dialog video').currentTime > t + 0.25, time)
    await film.evaluate(v => v.pause())
    await select.selectOption(String(index + 1))
    await seeked(index + 1)
    await page.locator('dialog [data-action="close"]').click()
    assert.ok(await film.evaluate(v => v.paused && !v.hasAttribute('src')))
    // Closing a direct movie link starts the deferred renderer. Exercise
    // that transition fully before replacing the document for the next film.
    await page.waitForFunction(() => document.querySelector('#loading')?.hidden ||
      document.body.classList.contains('text-only'), null, { timeout: 90_000 })
    assert.equal(await page.evaluate(() => document.body.classList.contains('text-only')), false,
      'the 3D workshop should open after the film')
    assert.ok(await page.locator('#gl').evaluate(el => el.width && el.height && !!el.getContext('webgl2')))
    console.log('PASS WebKit', phase, id, 'play at', time, 'and seek to', times[index + 1])
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
