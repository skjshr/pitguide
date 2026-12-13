import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? process.argv[2]
assert.ok(url, 'Set PITGUIDE_URL to the staged localhost preview URL (or pass it as argv[2])')
const target = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'PITGUIDE_URL must point to localhost')

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader'],
})
const context = await browser.newContext({
  viewport: { width: 320, height: 740 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
})

try {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 30_000 })
  await page.locator('[data-action="start"]').click()

  // Jump through the on-screen list to the right two-fastener step.
  await page.locator('[data-action="steps"]').click()
  const targetStep = page.locator('dialog [data-action="jump"]').filter({ hasText: '右カウルのフレーム固定具2本を外す' })
  await targetStep.click()
  assert.equal(await page.locator('.text h2').innerText(), '右カウルのフレーム固定具2本を外す')
  assert.match(await page.locator('.readout').innerText(), /完了 0/)

  // The two numbered targets identify the upper and lower frame fasteners.
  const markers = page.locator('.targets [data-action="focus"]')
  assert.equal(await markers.count(), 2, 'the two-fastener step should expose two numbered targets')
  const markerLabels = await markers.allInnerTexts()
  assert.match(markerLabels[0], /右.*フレーム・上/)
  assert.match(markerLabels[1], /右.*フレーム・下/)
  await markers.nth(0).click()
  assert.equal(await markers.nth(0).getAttribute('aria-pressed'), 'true')
  const startOfFirst = Number(await page.locator('#time').inputValue())
  await markers.nth(1).click()
  const startOfSecond = Number(await page.locator('#time').inputValue())
  assert.ok(startOfSecond>startOfFirst+300,'selecting a later fixing should cue its own motion')
  assert.equal(await markers.nth(1).getAttribute('aria-pressed'), 'true')
  assert.equal(await markers.nth(0).getAttribute('aria-pressed'), 'false')

  const play = page.locator('[data-action="play"]')
  const canvas = page.locator('#gl')
  const bufferScale = () => canvas.evaluate(el => el.width / el.clientWidth)
  const restingScale = await bufferScale()
  const savedProgressBeforePlayback = await page.evaluate(() => localStorage.getItem('pitguide.progress.v1'))
  await play.click()
  await page.waitForFunction(start => Number(document.querySelector('#time')?.value) > start, startOfSecond)
  assert.equal(await play.getAttribute('aria-label'), '一時停止')
  const movingScale = await bufferScale()
  assert.ok(movingScale < restingScale - 0.05,
    `mobile WebGL buffer should lower its pixel ratio during playback: rest=${restingScale}, moving=${movingScale}`)
  await play.click()
  assert.equal(await play.getAttribute('aria-label'), '再生')
  const stoppedScale = await bufferScale()
  assert.ok(Math.abs(stoppedScale - restingScale) < 0.02,
    `mobile WebGL buffer should restore its resting pixel ratio after stopping: rest=${restingScale}, stopped=${stoppedScale}`)
  const stoppedTime = await page.locator('#time').inputValue()
  await page.waitForTimeout(250)
  assert.equal(await page.locator('#time').inputValue(), stoppedTime,
    'seek position should stay fixed after playback stops')
  assert.equal(await page.evaluate(() => localStorage.getItem('pitguide.progress.v1')), savedProgressBeforePlayback,
    'starting and stopping playback must not change saved progress')

  const seek = page.locator('#time')
  await seek.evaluate(el => {
    el.value = '680'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  assert.equal(await seek.inputValue(), '680')
  await page.locator('#speed').selectOption('2')
  assert.equal(await page.locator('#speed').inputValue(), '2')

  for (const control of ['ghost', 'flip', 'cut']) {
    const button = page.locator(`[data-action="${control}"]`)
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'true', `${control} should turn on`)
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'false', `${control} should turn off`)
  }

  const loop = page.locator('[data-action="loop"]')
  assert.match(await loop.innerText(), /単発/)
  await loop.click()
  assert.match(await loop.innerText(), /反復/)
  await loop.click()
  assert.match(await loop.innerText(), /連続/)
  await loop.click()
  assert.match(await loop.innerText(), /単発/)

  // Playing, seeking, changing views, and loop mode must not mark work complete.
  const before = await page.evaluate(() => localStorage.getItem('pitguide.progress.v1'))
  await play.click()
  await page.waitForFunction(() => Number(document.querySelector('#time')?.value) > 680)
  await play.click()
  assert.match(await page.locator('.readout').innerText(), /完了 0/)
  const after = await page.evaluate(() => localStorage.getItem('pitguide.progress.v1'))
  assert.equal(after, before, 'non-completion controls must not change saved completion')
  assert.equal(await page.locator('.bottom [data-action="done"]').getAttribute('aria-label'), '確認して次へ')

  const overflow = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  assert.ok(overflow.scrollWidth <= overflow.width, `320px UI has horizontal overflow: ${JSON.stringify(overflow)}`)
  assert.deepEqual(errors, [], 'browser page errors occurred')
  console.log('PASS: 320px step list jump, numbered fasteners, playback buffer restore, stopped seek, views, speed, loop, and untouched progress')
} finally {
  await context.close()
  await browser.close()
}
