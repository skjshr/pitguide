import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const viewports = [
  [320, 568], [390, 844], [430, 932], [844, 390],
  [768, 1024], [1366, 768], [1920, 1080], [2560, 1440],
]
const project = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const screenshots = resolve(project, '.local', 'qa')
const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
await mkdir(screenshots, { recursive: true })

const browser = await chromium.launch({ channel: 'chromium', headless: true })

try {
  for (const [width, height] of viewports) {
    const name = `${width}x${height}`
    const context = await browser.newContext({ viewport: { width, height } })
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.locator('#loading').waitFor({ state: 'hidden' })
    await page.locator('[data-action="start"]').waitFor({ state: 'visible' })
    await page.screenshot({ path: resolve(screenshots, `home-${name}.png`), fullPage: true })
    await assertNoHorizontalOverflow(page, name, 'home')

    await page.locator('[data-action="start"]').click()
    const play = page.locator('[data-action="play"]')
    await play.waitFor({ state: 'visible' })
    await assertNoticeProgressLayout(page, name)
    const range = page.locator('input[type="range"]')
    await range.waitFor({ state: 'visible' })
    await assertStepTextScroll(page, name)
    await page.screenshot({ path: resolve(screenshots, `scroll-${name}.png`) })
    await page.screenshot({ path: resolve(screenshots, `work-${name}.png`), fullPage: true })
    await assertNoHorizontalOverflow(page, name, 'work')

    const video = page.locator('video').first()
    if (await video.count()) {
      await video.evaluate(el => el.readyState >= 1 ? Promise.resolve() :
        new Promise((resolve, reject) => {
          el.addEventListener('loadedmetadata', resolve, { once: true })
          el.addEventListener('error', () => reject(new Error(`video failed to load: ${el.currentSrc}`)), { once: true })
        }))
    }
    await play.click()
    if (await video.count()) {
      await page.waitForFunction(() => {
        const el = document.querySelector('video')
        return el && !el.paused && el.currentTime > 0
      })
    }

    const beforeSeek = await video.count() ? await video.evaluate(el => el.currentTime) : null
    const bounds = await range.boundingBox()
    assert.ok(bounds && bounds.width > 40, `${name}: seek slider has usable width`)
    await page.mouse.click(bounds.x + bounds.width * 0.65, bounds.y + bounds.height / 2)
    if (beforeSeek !== null) {
      await page.waitForFunction(previous => Math.abs((document.querySelector('video')?.currentTime ?? 0) - previous) > 0.5, beforeSeek)
    } else {
      await page.waitForTimeout(100)
    }
    await page.screenshot({ path: resolve(screenshots, `seek-${name}.png`), fullPage: true })

    // The task control is expected to toggle playback; verify both playing and paused states.
    await play.click()
    if (await video.count()) {
      await page.waitForFunction(() => document.querySelector('video')?.paused === true)
    }

    const savedBeforeDone = await page.evaluate(() => JSON.stringify(Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map(key => [key, localStorage.getItem(key)])
    )))
    await page.locator('[data-action="done"]').click()
    await page.waitForFunction(before => JSON.stringify(Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map(key => [key, localStorage.getItem(key)])
    )) !== before, savedBeforeDone)
    const savedAfterDone = await page.evaluate(() => JSON.stringify(Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map(key => [key, localStorage.getItem(key)])
    )))
    await page.screenshot({ path: resolve(screenshots, `done-${name}.png`), fullPage: true })
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await page.evaluate(() => JSON.stringify(Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map(key => [key, localStorage.getItem(key)])
    ))), savedAfterDone, `${name}: completed progress survives reload`)
    await assertNoHorizontalOverflow(page, name, 'reloaded')

    await context.close()
    console.log(`checked ${name}`)
  }
} finally {
  await browser.close()
}

async function assertNoHorizontalOverflow(page, viewport, state) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  assert.ok(overflow.scrollWidth <= overflow.clientWidth,
    `${viewport} ${state}: horizontal overflow (${overflow.scrollWidth}px > ${overflow.clientWidth}px)`)
}

async function assertNoticeProgressLayout(page, viewport) {
  const layout = await page.evaluate(() => {
    const notice = document.querySelector('.working .top [data-action="read"]')
    const readout = document.querySelector('.working .readout')
    const segments = document.querySelector('.working .segments')
    const detail = document.querySelector('.working #detail')
    if (!notice || !readout || !segments || !detail) return null
    const rect = el => {
      const r = el.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }
    }
    const noticeRect = rect(notice)
    const readoutRect = rect(readout)
    const segmentsRect = rect(segments)
    const labelRects = Array.from(readout.children)
      .filter(el => !el.hidden)
      .flatMap(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return Array.from(range.getClientRects()).map(r => ({left:r.left,right:r.right,top:r.top,bottom:r.bottom}))
      })
    const segmentRects = Array.from(segments.children).map(rect)
    return {
      noticeRect, readoutRect, segmentsRect, labelRects, segmentRects,
      detailRect: rect(detail),
      readoutScrollWidth: readout.scrollWidth,
      readoutClientWidth: readout.clientWidth,
      segmentsScrollWidth: segments.scrollWidth,
      segmentsClientWidth: segments.clientWidth,
      viewportWidth: document.documentElement.clientWidth,
      viewportHeight: document.documentElement.clientHeight,
    }
  })
  assert.ok(layout, `${viewport}: notice and progress elements exist during guide work`)
  assert.ok(layout.noticeRect.width > 0 && layout.noticeRect.height > 0,
    `${viewport}: tool and caution control is visible`)
  assert.ok(layout.readoutRect.top - layout.noticeRect.bottom >= 4,
    `${viewport}: at least 4px separates tool/caution control from progress`)
  assert.ok(layout.readoutScrollWidth <= layout.readoutClientWidth,
    `${viewport}: progress labels do not overflow their row`)
  assert.ok(layout.segmentsScrollWidth <= layout.segmentsClientWidth,
    `${viewport}: progress segments do not overflow their row`)
  assert.ok(layout.labelRects.length > 0 && layout.labelRects.every(r =>
    r.left >= layout.readoutRect.left - 1 && r.right <= layout.readoutRect.right + 1 &&
    r.top >= layout.readoutRect.top - 1 && r.bottom <= layout.readoutRect.bottom + 1),
    `${viewport}: all progress text is inside its row`)
  assert.ok(layout.segmentRects.length > 0 && layout.segmentRects.every(r =>
    r.left >= layout.segmentsRect.left - 1 && r.right <= layout.segmentsRect.right + 1 &&
    r.top >= layout.segmentsRect.top - 1 && r.bottom <= layout.segmentsRect.bottom + 1),
    `${viewport}: all progress markers are inside their row`)
  assert.ok(layout.readoutRect.top >= layout.detailRect.top - 1 &&
    layout.segmentsRect.bottom <= layout.detailRect.bottom + 1 &&
    layout.readoutRect.top >= 0 && layout.segmentsRect.bottom <= layout.viewportHeight + 1,
    `${viewport}: progress is not clipped by its panel or viewport`)
}

async function assertStepTextScroll(page, viewport) {
  const text = page.locator('.text')
  const footer = page.locator('.bottom')
  const [width, height] = viewport.split('x').map(Number)
  const expectScroll = width <= 430 || (width === 844 && height === 390)
  await text.waitFor({ state: 'visible' })

  // Check each lower-priority instruction at its readable scroll position.
  for (const selector of ['.warning', '.check', '.estimate']) {
    const target = text.locator(selector)
    await target.waitFor({ state: 'visible' })
    await target.evaluate(el => el.scrollIntoView({ block: 'end', inline: 'nearest' }))
    const visibility = await page.evaluate(selector => {
      const content = document.querySelector('.text')
      const target = content?.querySelector(selector)
      const footer = document.querySelector('.bottom')
      if (!content || !target || !footer) return null
      const range = document.createRange()
      range.selectNodeContents(target)
      const lines = Array.from(range.getClientRects()).filter(rect => rect.width && rect.height)
      const lastLine = lines.at(-1)
      const contentRect = content.getBoundingClientRect()
      const footerRect = footer.getBoundingClientRect()
      const viewportBottom = Math.min(window.innerHeight, document.documentElement.clientHeight)
      return {
        lastLineBottom: lastLine?.bottom ?? NaN,
        contentBottom: contentRect.bottom,
        footerTop: footerRect.top,
        viewportBottom,
        scrollTop: content.scrollTop,
        scrollHeight: content.scrollHeight,
        clientHeight: content.clientHeight,
      }
    }, selector)
    assert.ok(visibility, `${viewport}: ${selector} has a scrollable instruction panel`)
    assert.ok(Number.isFinite(visibility.lastLineBottom), `${viewport}: ${selector} has visible text`)
    if (expectScroll) {
      assert.ok(visibility.scrollHeight > visibility.clientHeight, `${viewport}: instruction text scrolls`)
    }
    assert.ok(visibility.lastLineBottom <= visibility.contentBottom + 1,
      `${viewport}: ${selector} last line is inside the text panel`)
    assert.ok(visibility.lastLineBottom <= visibility.footerTop + 1,
      `${viewport}: ${selector} last line is not covered by .bottom`)
    assert.ok(visibility.lastLineBottom <= visibility.viewportBottom + 1,
      `${viewport}: ${selector} last line is on screen`)
  }

  await text.evaluate(el => { el.scrollTop = el.scrollHeight })
  const atEnd = await text.evaluate(el => Math.abs(el.scrollTop + el.clientHeight - el.scrollHeight) <= 1)
  assert.ok(atEnd, `${viewport}: instruction text can reach its bottom`)
  const lastTarget = await text.locator('.estimate').boundingBox()
  const footerBox = await footer.boundingBox()
  assert.ok(lastTarget && footerBox && lastTarget.y + lastTarget.height <= footerBox.y + 1,
    `${viewport}: estimate remains clear of the fixed bottom controls at scroll end`)
  const doneButton = footer.locator('[data-action="done"]')
  const doneBox = await doneButton.boundingBox()
  assert.ok(doneBox && await doneButton.isEnabled(), `${viewport}: bottom confirmation control is enabled`)
  const hit = await page.evaluate(({ x, y }) => {
    const top = document.elementFromPoint(x, y)
    return top?.closest('button[data-action="done"]') === document.querySelector('.bottom [data-action="done"]')
  }, { x: doneBox.x + doneBox.width / 2, y: doneBox.y + doneBox.height / 2 })
  assert.ok(hit, `${viewport}: bottom confirmation control receives pointer input`)

  const read = page.locator('[data-action="read"]')
  await read.waitFor({ state: 'visible' })
  await read.click()
  await page.waitForFunction(() => document.body.classList.contains('reading'))
  assert.equal(await read.getAttribute('aria-label'), '3Dに戻る', `${viewport}: read mode offers a return control`)
  assert.equal(await page.locator('#workshop').evaluate(el => getComputedStyle(el).display), 'none',
    `${viewport}: read mode hides the 3D workshop`)
  const warningBox = await text.locator('.warning').boundingBox()
  const warningOnScreen = await page.evaluate(() => {
    const el = document.querySelector('.text .warning')
    const rect = el?.getBoundingClientRect()
    const text = document.querySelector('.text').getBoundingClientRect()
    const location = document.querySelector('.text .location').getBoundingClientRect()
    return !!rect && rect.top >= location.bottom && rect.bottom <= text.bottom+1 &&
      document.querySelector('.text .check').previousElementSibling === el &&
      rect.bottom <= document.documentElement.clientHeight
  })
  assert.ok(warningBox && warningOnScreen, `${viewport}: warning is brought into view in read mode`)
  await page.screenshot({ path: resolve(screenshots, `read-${viewport}.png`), fullPage: true })
  await read.click()
  await page.waitForFunction(() => !document.body.classList.contains('reading'))
  assert.notEqual(await page.locator('#workshop').evaluate(el => getComputedStyle(el).display), 'none',
    `${viewport}: 3D workshop is restored`)
}
