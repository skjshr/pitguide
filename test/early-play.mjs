import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const target = new URL(process.env.PITGUIDE_URL ??
  'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/')
target.pathname = target.pathname.replace(/\/+$/, '')
if (!target.pathname.endsWith('/side')) target.pathname += '/side'
target.pathname += '/'
target.search = ''
const url = target.href
assert.ok(['localhost', '127.0.0.1', '[::1]', 'pitguide.skjshr.com'].includes(target.hostname),
  `early-play test must use local preview or PITGUIDE_URL: ${url}`)

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: process.env.PITGUIDE_SOFTWARE === '1'
    ? ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader']
    : [],
})
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
})

let released = false
let releaseCad
const cadGate = new Promise(resolve => { releaseCad = resolve })
const heldCad = []
const errors = []

async function seekTo(page, fraction) {
  const slider = page.locator('#time')
  const box = await slider.boundingBox()
  assert.ok(box && box.width > 60, 'timeline must remain usable while CAD is pending')
  const before = await slider.inputValue()
  await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2)
  await page.waitForFunction(previous => document.querySelector('#time')?.value !== previous, before)
  return await slider.inputValue()
}

try {
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', error => errors.push(error.message))
  let signalFirstCad
  const sawCad = new Promise(resolve => { signalFirstCad = resolve })
  await page.route('**/cad/**', async route => {
    heldCad.push(route.request().url())
    signalFirstCad()
    if (!released) await cadGate
    await route.continue()
  })

  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-action="start"]').waitFor({ state: 'visible' })
  await page.locator('[data-action="start"]').click()
  await page.locator('.text h2').waitFor({ state: 'visible' })
  await Promise.race([
    sawCad,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for held CAD request')), 30_000).unref()),
  ])
  await page.locator('#loading').waitFor({ state: 'visible' })
  assert.ok(heldCad.length > 0, 'CAD must still be held before model assembly')

  const play = page.locator('[data-action="play"]')
  assert.equal(await play.isEnabled(), true, 'play should be enabled before 3D is ready')
  const pendingIdle = '3Dの準備ができたら再生'
  const pendingActive = '再生予約を取り消す'
  const stopped = async label => assert.equal(await play.getAttribute('aria-label'), label)
  const queuePlay = async () => {
    await stopped(pendingIdle)
    await play.click()
    await stopped(pendingActive)
  }
  const cancelPlay = async () => {
    await stopped(pendingActive)
    await play.click()
    await stopped(pendingIdle)
  }

  // A pending play request is toggleable. Changing speed must keep the request.
  await queuePlay()
  await page.locator('#speed').selectOption('2')
  await stopped(pendingActive)
  await cancelPlay()

  // Backgrounding the page cancels a queued start just as it cancels playback.
  await queuePlay()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await stopped(pendingIdle)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
  })

  // Step changes and seeking invalidate the pending start, but keep their own
  // selected procedure and paused timeline position.
  const firstTitle = await page.locator('.text h2').innerText()
  await queuePlay()
  await page.locator('[data-action="next"]').click()
  await page.waitForFunction(title => document.querySelector('.text h2')?.textContent !== title, firstTitle)
  await stopped(pendingIdle)
  const selectedTitle = await page.locator('.text h2').innerText()
  await queuePlay()
  const seekValue = await seekTo(page, 0.38)
  await stopped(pendingIdle)

  // Any modal steals focus from the queued operation and cancels it.
  await queuePlay()
  await page.locator('[data-action="steps"]').click()
  await page.getByRole('dialog', { name: '工程一覧' }).waitFor({ state: 'visible' })
  await stopped(pendingIdle)
  await page.locator('dialog [data-action="close"]').click()
  await page.waitForFunction(() => !document.querySelector('dialog')?.open)
  assert.equal(await page.locator('.text h2').innerText(), selectedTitle,
    'closing the dialog must preserve the selected procedure')
  assert.equal(await page.locator('#time').inputValue(), seekValue,
    'opening/closing a dialog must preserve the seek position')
  assert.equal(await page.locator('#speed').inputValue(), '2',
    'playback speed should remain selected after cancellation events')

  // Successful deferred start: release CAD while a request is pending, then
  // verify the selected procedure begins from the current seek position.
  await queuePlay()
  const titleBeforeReady = await page.locator('.text h2').innerText()
  const timeBeforeReady = Number(await page.locator('#time').inputValue())
  released = true
  releaseCad()
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 120_000 })
  await page.waitForFunction(() => document.querySelector('[data-action="play"]')?.getAttribute('aria-label') === '一時停止',
    null, { timeout: 15_000 })
  assert.equal(await page.locator('.text h2').innerText(), titleBeforeReady,
    'model readiness must play the selected procedure, not reset to another step')
  await page.waitForFunction(before => Number(document.querySelector('#time')?.value) > before, timeBeforeReady,
    { timeout: 15_000 })
  const advanced = Number(await page.locator('#time').inputValue())
  await play.click()
  await stopped('再生')
  const pausedValue = Number(await page.locator('#time').inputValue())
  await page.waitForTimeout(250)
  assert.ok(pausedValue >= advanced, 'playback should not move backwards when pausing')
  assert.equal(Number(await page.locator('#time').inputValue()), pausedValue,
    'pressing play again after readiness must pause at the current position')
  assert.deepEqual(errors, [], 'page errors occurred during deferred playback')
  console.log('PASS early play:', url, `${heldCad.length} CAD request(s) held`,
    'toggle, visibility/step/seek/dialog cancellation, speed persistence, deferred start and pause')
} finally {
  if (!released) {
    released = true
    releaseCad()
  }
  await context.close()
  await browser.close()
}
