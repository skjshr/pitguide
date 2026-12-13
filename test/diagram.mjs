import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// Standalone 3D teardown-diagram QA. Run only when Blender is idle; loading the model
// creates a WebGL context and may use the GPU. Screenshots/downloads stay in .local/qa.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(project, '.local', 'qa', 'diagram')
const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/cad.html'
const viewports = [[1366, 768], [390, 844], [320, 568]]
const parsed = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname), 'diagram test must target local server')
assert.equal(parsed.pathname, '/triumph/daytona-675r/2014/cad.html')
await mkdir(out, { recursive: true })

const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  for (const [width, height] of viewports) {
    const name = `${width}x${height}`
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, acceptDownloads: true })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.locator('#loading').waitFor({ state: 'hidden' })
    await page.locator('#gl').waitFor({ state: 'visible' })
    await page.locator('#detail #region').waitFor({ state: 'visible' })
    await assertNoHorizontalOverflow(page, name)
    await page.screenshot({ path: path.join(out, `initial-${name}.png`), fullPage: true })

    const stageBox = await page.locator('#stage').boundingBox()
    assert.ok(stageBox && stageBox.width >= Math.min(width - 20, 260) && stageBox.height > 200,
      `${name}: 3D stage has usable dimensions`)
    assert.equal(await page.locator('#piece option').count() > 0, true, `${name}: part list is populated`)
    const outerDirections = ['diagonal', 'right', 'front', 'left', 'top', 'bottom', 'back']
    const soloDirections = ['face', 'reverse', 'right-front', 'left-front', 'right-rear', 'left-rear']
    const allDirections = [...outerDirections, ...soloDirections]
    assert.equal(await page.locator('[data-dir]').count(), 13, `${name}: all 13 view controls are populated`)
    assert.equal(await page.locator('#player [data-dir]').count(), 7, `${name}: seven general views are present`)
    assert.equal(await page.locator('#local-views [data-dir]').count(), 6, `${name}: six surface and diagonal views are present`)
    assert.equal(await page.locator('#local-views').isHidden(), true, `${name}: solo views are hidden outside solo mode`)
    assert.equal(await page.locator('[data-style]').count(), 3, `${name}: display modes are populated`)

    // Select the same category on both sides and verify selected-side state and guide link.
    const region = page.locator('#region')
    const sideOption = await region.locator('option').evaluateAll(options => options.find(o => o.value === 'side')?.value)
    assert.ok(sideOption, `${name}: side-fairing category is available`)
    await region.selectOption(sideOption)
    const pieces = page.locator('#piece option')
    const labels = await pieces.evaluateAll(options => options.map(o => ({ value: o.value, text: o.textContent.trim() })))
    const rightPiece = labels.find(option => option.text.startsWith('右　'))
    const leftPiece = labels.find(option => option.text.startsWith('左　'))
    assert.ok(rightPiece && leftPiece, `${name}: right and left pieces are listed separately`)
    await page.locator('#piece').selectOption(rightPiece.value)
    assert.match(await page.locator('#status').innerText(), /右/)
    assert.equal(new URL(page.url()).searchParams.get('side'), 'R', `${name}: right-side selection is reflected in the URL`)
    await page.locator('#piece').selectOption(leftPiece.value)
    assert.match(await page.locator('#status').innerText(), /左/)
    assert.equal(new URL(page.url()).searchParams.get('side'), 'L', `${name}: left-side selection is reflected in the URL`)
    assert.match(await page.locator('#how').getAttribute('href'), /\?guide=side$/,
      `${name}: selected part points to the relevant maintenance guide`)

    // Test all angle controls and reset.
    for (const direction of outerDirections) {
      const button = page.locator(`[data-dir="${direction}"]`)
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true', `${name}: ${direction} view is selected`)
      assert.equal(await page.locator('[data-dir][aria-pressed="true"]').count(), 1,
        `${name}: exactly one view direction is selected`)
    }
    await page.locator('[data-action="reset"]').click()
    assert.equal(await page.locator('[data-dir="diagonal"]').getAttribute('aria-pressed'), 'true',
      `${name}: reset returns to the diagonal view`)

    // Surface normals and four corner angles are only available for an isolated part.
    const solo = page.locator('[data-style="solo"]')
    await solo.click()
    const chosen=await page.locator('#piece').inputValue()
    await page.locator('#piece').selectOption('upperR')
    await page.locator('[data-dir="reverse"]').click()
    assert.match(await page.locator('#part-note').innerText(), /位置決め用フック.*推定.*クリップ.*適合未確認/)
    await page.locator('#piece').selectOption('lowerR')
    assert.ok(await page.locator('#part-note').isHidden())
    await page.locator('#piece').selectOption(chosen)
    assert.equal(await page.locator('#local-views').isVisible(), true, `${name}: solo views are revealed in solo mode`)
    assert.equal(await page.locator('#local-views [data-dir]').evaluateAll(buttons => buttons.every(b => b.getClientRects().length > 0)), true,
      `${name}: all six solo views are visible`)
    for (const direction of soloDirections) {
      const button = page.locator(`#local-views [data-dir="${direction}"]`)
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true', `${name}: ${direction} solo view is selected`)
      assert.equal(await page.locator('[data-dir][aria-pressed="true"]').count(), 1,
        `${name}: exactly one of 13 view directions is selected`)
    }
    await page.locator('[data-action="reset"]').click()
    assert.equal(await page.locator('[data-dir="diagonal"]').getAttribute('aria-pressed'), 'true',
      `${name}: reset leaves solo views and returns to diagonal`)

    // Exercise the bike/panels/solo mode controls and their enabled states.
    for (const mode of ['panels', 'solo', 'bike']) {
      const button = page.locator(`[data-style="${mode}"]`)
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true', `${name}: ${mode} mode is selected`)
      const disabled = mode === 'solo'
      assert.equal(await page.locator('#run').isDisabled(), disabled, `${name}: decomposition button state in ${mode}`)
      assert.equal(await page.locator('#gap').isDisabled(), disabled, `${name}: gap slider state in ${mode}`)
      assert.equal(await page.locator('#only').isDisabled(), disabled, `${name}: side-only option state in ${mode}`)
      await page.screenshot({ path: path.join(out, `${mode}-${name}.png`), fullPage: true })
    }

    // Decomposition slider, animation stop, side-only checkbox, full-screen expansion.
    await page.locator('#gap').evaluate(input => {
      input.value = '72'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    assert.equal(await page.locator('#percent').innerText(), '72%', `${name}: decomposition slider updates its readout`)
    await page.locator('#only').check()
    assert.equal(await page.locator('#only').isChecked(), true, `${name}: side-only checkbox toggles`)
    const run = page.locator('#run')
    await run.click()
    assert.equal(await run.innerText(), '停止', `${name}: decomposition animation starts`)
    await page.waitForTimeout(150)
    await run.click()
    assert.equal(await run.innerText(), '分解', `${name}: decomposition animation stops`)
    const full = page.locator('[data-action="full"]')
    await full.click()
    assert.equal(await page.locator('#workshop').evaluate(el => el.classList.contains('expanded')), true,
      `${name}: stage expands`)
    await full.click()
    assert.equal(await page.locator('#workshop').evaluate(el => el.classList.contains('expanded')), false,
      `${name}: stage returns from expanded mode`)

    if (width === 1366) {
      // A canvas tap should pick a modeled piece and update the associated guide link.
      await page.locator('[data-style="bike"]').click()
      await region.selectOption('side')
      await page.locator('#piece').selectOption(rightPiece.value)
      const before = new URL(page.url()).searchParams.get('piece')
      const box = await page.locator('#gl').boundingBox()
      assert.ok(box)
      let picked = false
      for (const y of [0.34, 0.42, 0.50, 0.58, 0.66]) {
        for (const x of [0.32, 0.40, 0.48, 0.56, 0.64, 0.72]) {
          await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
          const current = new URL(page.url()).searchParams.get('piece')
          if (current && current !== before) { picked = true; break }
        }
        if (picked) break
      }
      assert.ok(picked, '1366x768: tapping a visible model part selects a related part')
      assert.ok(await page.locator('#status .plate').innerText(), 'canvas selection updates the selected-part label')
      assert.match(await page.locator('#how').getAttribute('href'), /\?guide=/,
        'canvas selection updates the maintenance-guide destination')
      await page.screenshot({ path: path.join(out, `canvas-pick-${name}.png`), fullPage: true })

      // The old reference STEP remains downloadable, and the guide/back links return to the app.
      const downloadPromise = page.waitForEvent('download')
      await page.locator('#detail a[download]').click()
      const download = await downloadPromise
      assert.equal(download.suggestedFilename(), 'Daytona675R-reference.zip')
      const downloaded = path.join(out, download.suggestedFilename())
      await download.saveAs(downloaded)
      assert.ok((await (await import('node:fs/promises')).stat(downloaded)).size > 100_000,
        'legacy STEP archive download is nonempty')
      await page.locator('#how').click()
      await page.waitForURL(candidate => candidate.pathname === '/triumph/daytona-675r/2014/'
        && candidate.searchParams.has('guide'))
      await page.locator('#loading').waitFor({ state: 'hidden' })
      await page.locator('header a[aria-label="車種選択へ"]').click()
      await page.waitForURL(candidate => candidate.pathname === '/')
      await page.locator('h1').waitFor({ state: 'visible' })
    }

    await assertNoHorizontalOverflow(page, name)
    assert.deepEqual(errors, [], `${name}: no uncaught page errors`)
    await context.close()
    process.stdout.write(`checked diagram ${name}\n`)
  }
} finally {
  await browser.close()
}

async function assertNoHorizontalOverflow(page, viewport) {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  assert.ok(dimensions.scrollWidth <= dimensions.clientWidth,
    `${viewport}: horizontal overflow (${dimensions.scrollWidth}px > ${dimensions.clientWidth}px)`)
}
