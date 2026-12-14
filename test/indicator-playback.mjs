import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'

const root = new URL('../', import.meta.url)
const base = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/side/')
const procedures = JSON.parse(await readFile(new URL('vehicles/daytona-675r-2014/procedures.json', root), 'utf8'))
const course = procedures.courses.find(row => row.key === 'indicator')
assert(course, 'indicator course exists')
const steps = new Map(procedures.steps.map(step => [step.id, step]))
const lampIndex = { off: course.off.length - 1, on: 0 }
const adjacentIndex = { off: lampIndex.off - 1, on: lampIndex.on + 1 }
assert.equal(course.off.length, 20)
assert.equal(course.on.length, 21)
for (const phase of ['off', 'on']) {
  const step = steps.get(course[phase][lampIndex[phase]])
  assert(step?.selectSide && step.sideSteps?.R && step.sideSteps?.L,
    `${phase}: lamp chapter has R/L variants`)
}

const browserType = process.env.PITGUIDE_BROWSER === 'chromium' ? chromium : webkit
const browser = await browserType.launch({ headless: true })
const results = []

try {
  for (const phase of ['off', 'on']) for (const side of ['R', 'L']) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      reducedMotion: 'reduce', serviceWorkers: 'block',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(30_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))

    const url = new URL(base)
    url.search = ''
    url.searchParams.set('course', 'indicator')
    url.searchParams.set('side', side)
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })

    // The public preview exposes the phase switch and video entry before 3D starts.
    await page.locator(`[data-action="phase"][data-value="${phase}"]`).click()
    assert.equal(await page.locator(`[data-action="phase"][data-value="${phase}"]`).getAttribute('aria-pressed'), 'true')
    await page.locator('[data-action="film-at"]').click()

    const dialog = page.locator('#sheet')
    const video = dialog.locator('video')
    const picker = dialog.locator('select[aria-label="動画の工程"]')
    await video.waitFor({ state: 'visible' })
    await page.waitForFunction(() => {
      const el = document.querySelector('#sheet video')
      return !!el?.currentSrc && el.readyState >= 2 && !el.error
    })
    assert.equal(await dialog.locator('video').count(), 1, `${phase}/${side}: one video element`)
    assert.equal(await picker.locator('option').count(), course[phase].length,
      `${phase}/${side}: one selector spans all chapters`)
    assert.equal(await picker.inputValue(), String(lampIndex[phase]),
      `${phase}/${side}: direct video opens at the lamp chapter`)

    const id = course[phase][lampIndex[phase]]
    const lampStep = steps.get(steps.get(id).sideSteps[side])
    assert.equal((await dialog.locator('.film-action').innerText()).trim(), lampStep.body,
      `${phase}/${side}: correct side-specific instruction`)
    const specialPath = `/media/guides/indicator/${side}-${phase}.mp4`
    const sharedPath = `/media/${phase}.mp4`
    const currentPath = () => video.evaluate(el => el.currentSrc ? new URL(el.currentSrc).pathname : '')
    assert.ok((await currentPath()).endsWith(specialPath),
      `${phase}/${side}: lamp uses ${specialPath}; got ${await currentPath()}`)

    // There is no speed widget in the direct video sheet; set a non-default
    // rate on the one video element to verify that source changes preserve it.
    await video.evaluate(el => { el.playbackRate = 1.5 })
    await picker.selectOption(String(adjacentIndex[phase]))
    await page.waitForFunction(path => {
      const el = document.querySelector('#sheet video')
      return !!el?.currentSrc && new URL(el.currentSrc).pathname.endsWith(path) && el.readyState >= 2 && !el.seeking
    }, sharedPath)
    assert.equal(await picker.inputValue(), String(adjacentIndex[phase]), `${phase}/${side}: adjacent chapter selected`)
    assert.equal(await video.evaluate(el => el.playbackRate), 1.5, `${phase}/${side}: speed retained on source switch`)
    await picker.selectOption(String(lampIndex[phase]))
    await page.waitForFunction(path => {
      const el = document.querySelector('#sheet video')
      return !!el?.currentSrc && new URL(el.currentSrc).pathname.endsWith(path) && el.readyState >= 2 && !el.seeking
    }, specialPath)
    assert.equal(await picker.inputValue(), String(lampIndex[phase]), `${phase}/${side}: reverse chapter selection`)
    assert.equal(await video.evaluate(el => el.playbackRate), 1.5, `${phase}/${side}: speed retained on reverse switch`)

    // Verify automatic continuation across the concatenation boundary:
    // removal ends on the lamp clip; installation starts on it.
    const from = phase === 'off' ? adjacentIndex.off : lampIndex.on
    const to = phase === 'off' ? lampIndex.off : adjacentIndex.on
    const fromPath = phase === 'off' ? sharedPath : specialPath
    const toPath = phase === 'off' ? specialPath : sharedPath
    if (await picker.inputValue() !== String(from)) await picker.selectOption(String(from))
    await page.waitForFunction(path => {
      const el = document.querySelector('#sheet video')
      return !!el?.currentSrc && new URL(el.currentSrc).pathname.endsWith(path) &&
        el.readyState >= 2 && Number.isFinite(el.duration) && el.duration > 1 &&
        !el.seeking && !el.paused && el.currentTime > 0.1
    }, fromPath)
    await video.evaluate(el => { el.currentTime = el.duration - 1.5 })
    await page.waitForFunction(() => {
      const el = document.querySelector('#sheet video')
      return !!el && el.readyState >= 2 && !el.seeking && el.currentTime >= el.duration - 1.6
    })
    await page.waitForFunction(({ path, index }) => {
      const el = document.querySelector('#sheet video')
      const select = document.querySelector('#sheet select[aria-label="動画の工程"]')
      return !!el && !!select && el.currentSrc && new URL(el.currentSrc).pathname.endsWith(path) &&
        Number(select.value) === index && !el.paused && el.currentTime < 3
    }, { path: toPath, index: to }, { timeout: 15_000 })
    assert.equal(await video.evaluate(el => el.playbackRate), 1.5,
      `${phase}/${side}: speed retained across automatic continuation`)
    const next = steps.get(course[phase][to])
    const nextStep = next.selectSide ? steps.get(next.sideSteps[side]) : next
    assert.equal((await dialog.locator('.film-action').innerText()).trim(), nextStep.body,
      `${phase}/${side}: instruction updates at the boundary`)
    assert.deepEqual(errors, [], `${phase}/${side}: no page errors`)
    results.push(`${phase}/${side}: ${specialPath} -> ${sharedPath} chapter continuity`)
    await page.keyboard.press('Escape')
    await context.close()
  }
} finally {
  await browser.close()
}

console.log('PASS indicator joined playback\n' + results.join('\n'))
