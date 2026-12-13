import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
const target = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'PITGUIDE_URL must point to localhost')

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader'],
})
const cases = {
  off: [
    { n: 9, title: /下端.*連結ねじ/ },
    { n: 13, title: /右.*フック/, selectHooks: true },
    { n: 17, title: /左.*フック/, selectHooks: true },
  ],
  on: [
    { n: 2, title: /右.*フック/, selectHooks: true },
    { n: 8, title: /左.*フック/, selectHooks: true },
    { n: 9, title: /左.*突起|左.*スタッド/ },
    { n: 12, title: /左右.*下端.*連結/ },
  ],
}
let currentPage
let currentShot = 'startup'
let currentWidth = 0

try {
  for (const [width, height] of [[320, 568], [844, 390]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    currentPage = page
    currentWidth = width
    page.setDefaultTimeout(20_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const action = (name, value) => page.locator(`[data-action="${name}"]${value == null ? '' : `[data-value="${value}"]`}`).first()
    const seek = async value => {
      await page.locator('#time').evaluate((el, n) => {
        el.value = String(n)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }, value)
      assert.equal(await page.locator('#time').inputValue(), String(value), `seek position should be ${value}`)
    }
    const checkHeaderGeometry = async label => {
      const result = await page.evaluate(() => {
        const rect = el => {
          const r = el.getBoundingClientRect()
          return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
        }
        const labels = [...document.querySelectorAll('#status .plate, #status .joint-action')]
          .filter(el => el.getClientRects().length && getComputedStyle(el).display !== 'none')
          .map(el => ({ name: el.className, ...rect(el) }))
        const controls = [...document.querySelectorAll('#views button')]
          .filter(el => el.getClientRects().length && getComputedStyle(el).display !== 'none')
          .map(el => ({ name: el.getAttribute('aria-label') || el.textContent.trim(), ...rect(el) }))
        return { width: innerWidth, height: innerHeight, labels, controls }
      })
      assert.equal(result.labels.length, 2, `${label}: expected orientation and live action`)
      for (const text of result.labels) {
        assert.ok(text.x >= 0 && text.y >= 0 && text.right <= result.width && text.bottom <= result.height,
          `${label}: label clipped by viewport: ${JSON.stringify(text)}`)
        for (const control of result.controls) {
          const overlap = text.x < control.right && text.right > control.x && text.y < control.bottom && text.bottom > control.y
          assert.equal(overlap, false, `${label}: ${text.name} overlaps view control ${control.name}`)
        }
      }
    }

    // Compare projected text anchors rather than antialiased canvas bytes.
    await page.addInitScript(() => {
      const context = CanvasRenderingContext2D.prototype
      const { fillText, clearRect } = context
      context.clearRect = function (...args) {
        if (this.canvas.id === 'overlay') window.jointLabels = {}
        return clearRect.apply(this, args)
      }
      context.fillText = function (label, x, y, ...args) {
        if (this.canvas.id === 'overlay' && ['フック', '受け'].includes(label)) {
          window.jointLabels[label] = [Math.round(x), Math.round(y)]
        }
        return fillText.call(this, label, x, y, ...args)
      }
    })
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('#loading').waitFor({ state: 'hidden', timeout: 45_000 })
    for (const [phase, rows] of Object.entries(cases)) {
      currentShot = `${width}-${phase}-menu`
      await action('phase', phase).click()
      await action('start').click()
      for (const row of rows) {
        currentShot = `${width}-${phase}-${row.n}`
        await action('steps').click()
        await page.locator(`dialog [data-action="jump"][data-value="${row.n - 1}"]`).click()
        const title = (await page.locator('.text h2').innerText()).trim()
        assert.match(title, row.title, `${phase} ${row.n}: unexpected step title: ${title}`)
        assert.match(await page.locator('.readout').innerText(), new RegExp(`\\b${String(row.n).padStart(2, '0')}\\b`),
          `${phase} ${row.n}: visible step number should match the selected step`)
        await checkHeaderGeometry(`${width}px ${phase} ${row.n}`)

        if (row.selectHooks) {
          // Returning from the overview must restore the same pose, arrow
          // and callouts, even when the user has never pressed play.
          await page.emulateMedia({ reducedMotion: 'no-preference' })
          await seek(phase === 'on' ? 550 : 430)
          // A slider event schedules its draw on the next animation frame.
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())))
          const overlay = () => page.evaluate(() => window.jointLabels)
          const paused = await overlay()
          assert.deepEqual(Object.keys(paused).sort(), ['フック', '受け'])
          await action('map').click()
          assert.deepEqual(await overlay(), {}, 'whole-bike view must hide joint labels')
          await action('map').click()
          assert.deepEqual(await overlay(), paused, 'return from map must restore the paused hook view')
          await page.emulateMedia({ reducedMotion: 'reduce' })
          await seek(0)
          const hooks = page.locator('.targets [data-action="focus"]')
          assert.equal(await hooks.count(), 2, `${phase} ${row.n}: both hook targets should be selectable`)
          const labels = await hooks.allInnerTexts()
          assert.ok(labels.some(label => /前/.test(label)) && labels.some(label => /後/.test(label)),
            `${phase} ${row.n}: targets should distinguish the front and rear hooks`)
          for (let i = 0; i < 2; i++) {
            const hook = hooks.nth(i)
            await hook.click()
            assert.equal(await hook.getAttribute('aria-pressed'), 'true', `${phase} ${row.n}: hook ${i + 1} should become selected`)
            assert.equal(await hooks.nth(1 - i).getAttribute('aria-pressed'), 'false', `${phase} ${row.n}: only one hook should be selected`)
          }
        }

        for (const position of [0, 500, 1000]) {
          await seek(position)
          await checkHeaderGeometry(`${width}px ${phase} ${row.n} seek ${position}`)
        }
      }
      await action('home').click()
    }
    assert.deepEqual(errors, [], `${width}px page errors`)
    await context.close()
    currentPage = undefined
    console.log(`${width}x${height}: joint step labels, seeks, two hook selections, and label/control geometry passed`)
  }
  console.log('Scope: UI rendering and DOM overlap only; this does not verify physical fastener locations or mechanical correctness.')
} catch (error) {
  if (currentPage) {
    const directory = '.local/qa/joint-ui'
    await mkdir(directory, { recursive: true })
    await currentPage.screenshot({ path: `${directory}/${currentShot}.png`, fullPage: true }).catch(() => {})
  }
  throw error
} finally {
  await browser.close()
}
