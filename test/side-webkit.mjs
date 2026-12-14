import assert from 'node:assert/strict'
import { webkit } from 'playwright'

// Desktop WebKit with touch input. This is not an iOS device test.
const base = new URL('/triumph/daytona-675r/2014/side/', process.env.PITGUIDE_URL ?? 'https://pitguide.skjshr.com/')
const browser = await webkit.launch()
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const cases = [
    { guide: 'side', phase: 'off', id: 'fairing-hook-off-l' },
    { guide: 'side', phase: 'on', id: 'regulator-on-l' },
    { guide: 'lamp', phase: 'off', id: 'lamp-off-l' },
    { guide: 'lamp', phase: 'on', id: 'lamp-on-r' },
    { guide: 'tail', phase: 'off', id: 'tail-off-tail-08' },
    { guide: 'tail', phase: 'on', id: 'tail-on-tail-08' },
    { guide: 'rear', phase: 'off', id: 'rear-off-clear' },
    { guide: 'rear', phase: 'on', id: 'rear-on-fend-rear-hole' },
    { guide: 'chain', phase: 'off', id: 'chain-off-clear' },
    { guide: 'chain', phase: 'on', id: 'chain-on-fend-chain-hole' },
    { guide: 'front', phase: 'off', id: 'front-off-fend-front' },
    { guide: 'front', phase: 'on', id: 'front-on-fend-front-hole' },
    { guide: 'nose', phase: 'off', id: 'nose-off-rubber' },
    { guide: 'nose', phase: 'on', id: 'nose-on-nose' },
  ]
  for (const { guide, phase, id } of cases) {
    const url = new URL(base)
    if (guide !== 'side') url.searchParams.set('guide', guide)
    url.searchParams.set('film', id)
    console.log('Opening WebKit', guide, phase, id)
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    assert.equal(response.status(), 200)
    const film = page.locator('dialog video')
    await film.waitFor({ state: 'attached' })
    const select = page.locator('dialog .film select')
    const { index, neighbor, times } = await page.evaluate(({ guide, phase, id }) => {
      const film = guide === 'side' ? window.pitMovies : window.pitCollection?.[guide]
      if (!film) throw new Error(`missing movie collection: ${guide}`)
      const { phases, fps } = film
      const chapters = phases[phase].chapters
      const index = chapters.findIndex(c => c.id === id)
      const neighbor = index < 0 || chapters.length < 2 ? -1 : index === 0 ? 1 : index - 1
      return { index, neighbor, times: chapters.map(c => c.startFrame / fps) }
    }, { guide, phase, id })
    assert.ok(index >= 0, `${guide}/${phase} contains ${id}`)
    assert.ok(neighbor >= 0, `${guide}/${phase} has an adjacent chapter`)
    const seeked = async i => {
      await page.waitForFunction(t => {
        const v = document.querySelector('dialog video')
        return v.error || (v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 2)
      }, times[i])
      assert.equal(await film.evaluate(v => v.error?.code ?? 0), 0, 'MP4 playback error')
      assert.equal(await select.inputValue(), String(i))
    }
    await seeked(index)
    if(guide==='nose'){
      const notice=page.locator('dialog .film-preflight')
      assert.ok(await notice.isVisible(), 'direct cockpit films must show prerequisites without an extra tap')
      assert.match(await notice.innerText(), /二人で/)
      assert.match(await notice.innerText(), phase==='off'?/負極から/:/新品の結束バンド2本/)
      const warnings=page.locator('dialog .film-prep-details')
      await warnings.locator('summary').click()
      assert.match(await warnings.innerText(), /補助者がいない/)
      assert.match(await warnings.innerText(), /走行しない/)
      await warnings.locator('summary').click()
    }
    // Some WebKit builds keep the play promise pending across a seek.
    // Bound the wait by observing actual media progress below.
    const time = await film.evaluate(v => { if (v.paused) void v.play(); return v.currentTime })
    await page.waitForFunction(t => document.querySelector('dialog video').currentTime > t + 0.25, time)
    await film.evaluate(v => v.pause())
    await select.selectOption(String(neighbor))
    await seeked(neighbor)
    await page.locator('dialog [data-action="close"]').click()
    // HTMLDialogElement queues its close event. The click can resolve before
    // that task releases the media source, especially during WebGL startup.
    await page.waitForFunction(() => {
      const v = document.querySelector('dialog video')
      return v?.paused && !v.hasAttribute('src')
    }, null, { timeout: 3000 })
    // Closing a direct movie link starts the deferred renderer. Exercise
    // that transition fully before replacing the document for the next film.
    await page.waitForFunction(() => document.querySelector('#loading')?.hidden ||
      document.body.classList.contains('text-only'), null, { timeout: 90_000 })
    assert.equal(await page.evaluate(() => document.body.classList.contains('text-only')), false,
      'the 3D workshop should open after the film')
    assert.ok(await page.locator('#gl').evaluate(el => el.width && el.height && !!el.getContext('webgl2')))
    console.log('PASS WebKit', guide, phase, id, 'play at', time, 'and seek to', times[neighbor])
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
