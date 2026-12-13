import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
const base = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'indicator OEM test must target local preview')

await mkdir('.local/qa/indicator-oem', { recursive: true })
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: process.env.PITGUIDE_SOFTWARE === '1'
    ? ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader']
    : [],
})

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('#loading').waitFor({ state: 'hidden', timeout: 60_000 })

    // Find the actual left-front turn signal by its OEM number in the UI.
    await page.locator('[data-action="oem"]').first().click()
    const search = page.locator('#number-search')
    await search.waitFor({ state: 'visible' })
    await search.fill('T2701037')
    const result = page.locator('#oem-list article[data-number="T2701037"]')
    await result.waitFor({ state: 'visible' })
    assert.equal(await page.locator('#oem-list article').count(), 1, 'OEM number should uniquely find the left-front/rear-right assembly')
    assert.match(await result.locator('.oem-number small').innerText(), /左/)
    assert.match(await result.locator('h3').innerText(), /前左／後右/)
    assert.match(await result.locator('p').innerText(), /後右の交換はこのガイド対象外/)
    assert.match(await result.locator('[data-action="oem-step"][data-phase="off"]').innerText(), /前左灯体/)

    // The mapped part shortcut must retain the left-side association.
    const partLink = result.locator('a[href*="cad.html"]')
    assert.equal(await partLink.count(), 1)
    const partUrl = new URL(await partLink.getAttribute('href'), url)
    assert.equal(partUrl.searchParams.get('side'), 'L')
    assert.equal(partUrl.searchParams.get('piece'), 'blinkerL')

    // The link opens a detached panel. A direct visit must neither mark
    // the previous steps complete nor silently switch to the default right side.
    assert.equal(await result.locator('[data-action="oem-step"]').count(), 2)
    await page.screenshot({path: '.local/qa/indicator-oem/lookup-390.png'})
    await result.locator('[data-action="oem-step"][data-phase="off"]').click()
    const heading = page.locator('.text h2')
    await heading.waitFor({ state: 'visible' })
    assert.match(await heading.innerText(), /灯体を固定する1本を外す/)
    const selected = page.locator('.text [data-action="work-side"][aria-pressed="true"]')
    assert.equal(await selected.getAttribute('data-value'), 'L')
    assert.match(await page.locator('#status').innerText(), /左/)
    assert.match(await page.locator('.readout').innerText(), /完了\s*0/)
    await page.screenshot({ path: '.local/qa/indicator-oem/left-selection-390.png' })
    await page.locator('[data-action="home"]').click()
    await page.locator('[data-action="oem"]').first().click()
    await search.fill('T2701039')
    assert.equal(await page.locator('#oem-list [data-action="oem-step"]').count(), 0)
    await search.fill('T2701036')
    const rightCard = page.locator('#oem-list article[data-number="T2701036"]')
    assert.match(await rightCard.locator('p').innerText(), /後左の交換はこのガイド対象外/)
    assert.match(await rightCard.locator('[data-action="oem-step"][data-phase="on"]').innerText(), /前右灯体/)
    await page.locator('#oem-list [data-action="oem-step"][data-phase="on"]').click()
    assert.match(await heading.innerText(), /灯体を取り付ける/)
    assert.equal(await selected.getAttribute('data-value'), 'R')
    assert.match(await page.locator('#status').innerText(), /右/)
    await page.screenshot({ path: '.local/qa/indicator-oem/right-install-390.png' })
    assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`)
    console.log('PASS indicator lamp part numbers, left removal and right installation')
  } finally {
    await context.close()
  }
} finally {
  await browser.close()
}
