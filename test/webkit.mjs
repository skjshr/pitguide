import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Playwright WebKit with an iPhone-like user agent, touch input and CSS viewport.
// This is desktop-hosted WebKit emulation, not an iOS device/Safari acceptance test.
const project = resolve(dirname(fileURLToPath(import.meta.url)), '..')
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve(project, '.local', 'pw-browsers')
const { webkit } = await import('playwright')

const output = resolve(project, '.local', 'qa', 'webkit')
const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
const portrait = { width: 390, height: 844 }
const landscape = { width: 844, height: 390 }
const modes = [
  { name: 'webkit', blockWebGL: false },
  { name: 'webkit-no-webgl', blockWebGL: true },
]

await mkdir(output, { recursive: true })
const browser = await webkit.launch({ headless: true })
const results = []

try {
  for (const mode of modes) {
    for (const initialViewport of [portrait, landscape]) {
      const initialName = `${initialViewport.width}x${initialViewport.height}`
      const context = await browser.newContext({
        viewport: initialViewport,
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      })
      if (mode.blockWebGL) {
        await context.addInitScript(() => {
          const original = HTMLCanvasElement.prototype.getContext
          HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            if (typeof type === 'string' && /^(webgl2?|experimental-webgl)$/i.test(type)) return null
            return original.call(this, type, ...args)
          }
        })
      }

      const page = await context.newPage()
      page.setDefaultTimeout(20_000)
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await waitForAppState(page)
      const webglAvailable = await page.locator('#loading').evaluate(el => el.hidden)
      const loadingMessage = await page.locator('#loading').textContent()
      if (mode.blockWebGL) {
        assert.equal(webglAvailable, false, `${mode.name} ${initialName}: injected WebGL block reaches fallback`)
        assert.match(loadingMessage ?? '', /3Dを読み込めません|WebGL/, `${mode.name}: fallback explains missing 3D/WebGL`)
      }

      const start = page.locator('[data-action="start"]')
      await start.waitFor({ state: 'visible' })
      assert.ok(await page.locator('h1').isVisible(), `${mode.name} ${initialName}: home title is visible`)
      await assertNoHorizontalOverflow(page, `${mode.name} ${initialName} home`)
      await page.screenshot({ path: resolve(output, `${mode.name}-${initialName}-home.png`), fullPage: true })

      await start.click()
      await page.locator('body.working').waitFor()
      await page.locator('[data-action="play"]').waitFor({ state: webglAvailable?'visible':'hidden' })
      if(!webglAvailable){
        assert.equal(await page.locator('#player').isVisible(),false)
        const movie=page.locator('[data-action="movie"]')
        if(await movie.count()){
          await movie.click()
          await page.locator('dialog video').waitFor({state:'visible'})
          await page.keyboard.press('Escape')
          await page.locator('dialog').waitFor({state:'hidden'})
        }
      }
      await page.locator('.text .tools').waitFor({ state: 'visible' })
      await page.locator('.text .warning').waitFor({ state: 'visible' })
      await page.locator('.text .check').waitFor({ state: 'visible' })
      await assertNoHorizontalOverflow(page, `${mode.name} ${initialName} procedure`)
      await page.screenshot({ path: resolve(output, `${mode.name}-${initialName}-procedure.png`), fullPage: true })

      const read = page.locator('[data-action="read"]')
      await read.click()
      await page.waitForFunction(() => document.body.classList.contains('reading'))
      assert.equal(await page.locator('#workshop').evaluate(el => getComputedStyle(el).display), 'none',
        `${mode.name} ${initialName}: tools and cautions have a text-only reading view`)
      for (const selector of ['.text .warning', '.text .check', '.text .tools']) {
        assert.ok(await page.locator(selector).isVisible(), `${mode.name} ${initialName}: ${selector} remains visible`)
      }
      const readOrder = await page.evaluate(() => {
        const body = document.querySelector('.text')
        return ['.warning', '.check', '.tools'].map(selector =>
          Array.from(body.children).indexOf(body.querySelector(selector)))
      })
      assert.ok(readOrder[0] < readOrder[1] && readOrder[1] < readOrder[2],
        `${mode.name} ${initialName}: reading view orders warning, check, then tools`)
      await page.screenshot({ path: resolve(output, `${mode.name}-${initialName}-reading.png`), fullPage: true })
      await read.click()
      await page.waitForFunction(() => !document.body.classList.contains('reading'))
      assert.notEqual(await page.locator('#workshop').evaluate(el => getComputedStyle(el).display), 'none',
        `${mode.name} ${initialName}: return restores the workshop view`)

      // Resize the same mobile context to represent rotation in both directions.
      const rotatedViewport = initialViewport.width < initialViewport.height ? landscape : portrait
      await page.setViewportSize(rotatedViewport)
      await page.waitForFunction(expected => matchMedia(expected).matches,
        rotatedViewport.width > rotatedViewport.height ? '(orientation: landscape)' : '(orientation: portrait)')
      await assertNoHorizontalOverflow(page, `${mode.name} rotated ${rotatedViewport.width}x${rotatedViewport.height}`)
      assert.ok(await page.locator('.text .tools').isVisible(), `${mode.name}: procedure survives viewport rotation`)
      await page.screenshot({ path: resolve(output,
        `${mode.name}-rotated-${rotatedViewport.width}x${rotatedViewport.height}.png`), fullPage: true })

      // Completion must remain usable without a WebGL context and persist across reload.
      const before = await readProgress(page)
      await page.locator('[data-action="done"]').click()
      await page.waitForFunction(previous => localStorage.getItem('pitguide.progress.v1') !== previous,
        before)
      assert.match(await page.locator('.readout').innerText(), /完了\s*[1-9]/,
        `${mode.name} ${initialName}: done records the completed step`)
      const saved = await readProgress(page)
      await page.locator('[data-action="home"]').click()
      await page.locator('[data-action="resume"]').waitFor({ state: 'visible' })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForAppState(page)
      assert.equal(await readProgress(page), saved, `${mode.name} ${initialName}: progress survives reload`)
      await page.locator('[data-action="resume"]').waitFor({ state: 'visible' })
      await assertNoHorizontalOverflow(page, `${mode.name} ${initialName} reloaded home`)

      if(mode.blockWebGL){
        await page.goto(new URL('cad.html?part=side&side=R',url).href)
        const how=page.locator('#how')
        await how.waitFor({state:'visible'})
        assert.equal(await how.getAttribute('href'),'./?guide=side')
        await assertNoHorizontalOverflow(page,mode.name+' diagram fallback')
        await how.click()
        await page.locator('body.working .text h2').waitFor({state:'visible'})
        assert.match(await page.locator('.text h2').textContent(),/ライダーシート/)
      }
      results.push({ mode: mode.name, initialViewport, webglAvailable, fallbackMessage: loadingMessage?.trim() })
      console.log(`checked ${mode.name} ${initialName}; WebGL renderer initialized: ${webglAvailable}`)
      await context.close()
    }
  }
} finally {
  await browser.close()
}

console.log(JSON.stringify({ browser: 'Playwright WebKit (desktop-hosted, iPhone-like emulation)', results }, null, 2))

async function waitForAppState(page) {
  await page.locator('#loading').waitFor({ state: 'attached' })
  await page.waitForFunction(() => {
    const loading = document.querySelector('#loading')
    return !!loading && (loading.hidden || /3Dを読み込めません/.test(loading.textContent ?? ''))
  }, undefined, { timeout: 45_000 })
}

async function readProgress(page) {
  return page.evaluate(() => localStorage.getItem('pitguide.progress.v1'))
}

async function assertNoHorizontalOverflow(page, label) {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  assert.ok(dimensions.scrollWidth <= dimensions.clientWidth + 1,
    `${label}: horizontal overflow (${dimensions.scrollWidth}px > ${dimensions.clientWidth}px)`)
}
