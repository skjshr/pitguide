import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(project, '.local/qa/indicator39')
const url = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'indicator workbench URL must be local')
assert.equal(url.pathname, '/triumph/daytona-675r/2014/')
url.searchParams.set('guide', 'indicator')

await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: process.env.PITGUIDE_SOFTWARE === '1'
    ? ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : [],
})

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', error => process.stderr.write(`pageerror: ${error.message}\n`))
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 60_000 })
  await page.locator('.text h2').waitFor({ state: 'visible', timeout: 60_000 })
  assert.match(await page.locator('.text h2').innerText(), /ライダーシート/,
    'the indicator guide should open at its first removal step')

  await page.locator('[data-action="steps"]').click()
  await page.locator('[data-action="jump"][data-value="19"]').click()
  assert.match(await page.locator('.text h2').innerText(), /灯体を固定する1本/)

  const pressed = side => page.locator(`[data-action="work-side"][data-value="${side}"]`)
  const time = page.locator('#time')
  const stage = page.locator('#stage')
  const images = { R: new Map(), L: new Map() }

  for (const side of ['R', 'L']) {
    await pressed(side).click()
    assert.equal(await pressed(side).getAttribute('aria-pressed'), 'true', `${side} should be selected`)
    assert.equal(await pressed(side === 'R' ? 'L' : 'R').getAttribute('aria-pressed'), 'false',
      `only ${side} should be selected`)

    const movie = page.locator('#views [data-action="movie"]')
    if (side === 'R') {
      await movie.waitFor({ state: 'visible' })
      await movie.click()
      const video = page.locator('#sheet video')
      await video.waitFor({ state: 'visible' })
      assert.ok(new URL(await video.getAttribute('src'), url).pathname.endsWith('/media/guides/indicator/off.mp4'),
        'the right-side selection should use the indicator removal movie')
      assert.equal(await page.locator('#sheet select[aria-label="動画の工程"]').inputValue(), '19',
        'the movie should open on the selected front-lamp step')
      assert.match(await page.locator('#sheet .film-action').innerText(), /外したカウル/)
      await page.locator('#sheet [data-action="close"]').click()
      assert.equal(await page.locator('#sheet').evaluate(dialog => dialog.open), false)
    } else {
      assert.equal(await movie.count(), 0,
        'the right-side movie must not be available after selecting the left lamp')
      assert.equal(await page.locator('#sheet').evaluate(dialog => dialog.open), false,
        'changing to the left side must not leave the right-side video dialog open')
    }

    for (const value of [0, 500, 1000]) {
      await time.evaluate((input, v) => {
        input.value = String(v)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }, value)
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const image = await stage.screenshot({ animations: 'disabled' })
      images[side].set(value, image)
      await writeFile(path.join(out, `off-${side}-${value}.png`), image)
    }
  }

  for (const value of [0, 500, 1000]) {
    assert.ok(!images.R.get(value).equals(images.L.get(value)),
      `the ${value}/1000 stage image should change with the selected side`)
  }

  await page.locator('[data-action="done"]').click()
  await page.locator('dialog[open]').waitFor({ state: 'visible' })
  await page.locator('dialog [data-action="close"]').click()

  await pressed('R').click()
  assert.equal(await pressed('R').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('[data-action="done"]').getAttribute('aria-label'), '完了を記録',
    'completing the left lamp must not mark the right lamp complete')
  await pressed('L').click()
  assert.equal(await page.locator('[data-action="done"]').getAttribute('aria-label'), '確認済み・次へ',
    'the left lamp completion should remain recorded')

  await page.locator('[data-action="home"]').click()
  await page.locator('[data-action="phase"][data-value="on"]').click()
  await page.locator('[data-action="start"]').click()
  assert.match(await page.locator('.text h2').innerText(), /灯体を取り付ける/)
  assert.equal(await pressed('L').getAttribute('aria-pressed'), 'true',
    'the selected left side should be restored at the first install step')
  assert.equal(await pressed('R').getAttribute('aria-pressed'), 'false')

  await page.screenshot({ path: path.join(out, 'install-left-restored.png'), fullPage: false })
  await context.close()
  process.stdout.write('PASS indicator side selection, 3-point stage captures, side-specific completion and install restore\n')
} finally {
  await browser.close()
}
