import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const temp = await mkdtemp(join(tmpdir(), 'pitguide-trace-'))
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--disable-gpu'],
})
const externalRequests = []

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
    acceptDownloads: true,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('request', request => {
    if (/^https?:/i.test(request.url())) externalRequests.push(request.url())
  })
  page.on('dialog', dialog => dialog.accept())
  await page.goto(pathToFileURL(join(root, 'tools/trace/index.html')).href)

  const photo = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 1067
    return canvas.toDataURL('image/png')
  })
  await page.locator('#photo').setInputFiles({
    name: 'blank.png',
    mimeType: 'image/png',
    buffer: Buffer.from(photo.split(',')[1], 'base64'),
  })
  await page.locator('#part').fill('T2309462')
  await page.locator('#direction').fill('右上側内板・表側')
  assert.equal(await page.locator('#save').isDisabled(), true,
    'missing trace points must prevent saving')

  const source = JSON.parse(await readFile(join(root, 'vehicles/daytona-675r-2014/infill.json'), 'utf8'))
  await page.locator('#load').setInputFiles({
    name: 'infill.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(source)),
  })
  assert.equal(await page.locator('#save').isDisabled(), false,
    'valid same-size JSON should load and enable saving')
  assert.equal(await page.locator('#part').inputValue(), source.part)
  assert.equal(await page.locator('#direction').inputValue(), source.view)

  // Choose a point with enough space from its neighbours to make selection
  // stable at the canvas's displayed scale.
  const movedIndex = source.outline.findIndex((point, i, points) => {
    const before = points[(i + points.length - 1) % points.length]
    const after = points[(i + 1) % points.length]
    const dist = p => Math.hypot(point[0] - p[0], point[1] - p[1])
    return dist(before) > 24 && dist(after) > 24
  })
  assert.ok(movedIndex >= 0, 'fixture needs an isolated outline point')
  await page.locator('[data-key="outline"]').click()
  const original = source.outline[movedIndex]
  const target = [Math.min(1590, original[0] + 28), Math.max(10, original[1] - 23)]
  const screenPoint = async ([x, y]) => page.evaluate(({ x, y }) => {
    const canvas = document.querySelector('canvas')
    const rect = canvas.getBoundingClientRect()
    const scale = .95 * Math.min(rect.width / 1600, rect.height / 1067)
    return [rect.left + rect.width / 2 + scale * (x - 800),
      rect.top + rect.height / 2 + scale * (y - 533.5)]
  }, { x, y })
  const startScreen = await screenPoint(original)
  const endScreen = await screenPoint(target)
  await page.mouse.move(...startScreen)
  await page.mouse.down()
  await page.mouse.move(...endScreen, { steps: 8 })
  const movedCoordinate = (await page.locator('#xy').textContent()).match(/^(\d+), (\d+)/)
  assert.ok(movedCoordinate, 'drag should report the moved image coordinate')
  const expectedPoint = movedCoordinate.slice(1, 3).map(Number)
  await page.mouse.up()
  await page.locator('#undo').click()
  await page.locator('#redo').click()
  await page.locator('#level').click()

  const downloadEvent = page.waitForEvent('download')
  await page.locator('#save').click()
  const download = await downloadEvent
  const outputPath = join(temp, download.suggestedFilename())
  await download.saveAs(outputPath)
  const output = JSON.parse(await readFile(outputPath, 'utf8'))
  assert.deepEqual(output.size, source.size)
  assert.equal(output.part, source.part)
  assert.equal(output.view, source.view)
  assert.deepEqual(output.bores, source.bores,
    'display-only 2-hole leveling must preserve source pixel coordinates')
  assert.deepEqual(output.outline[movedIndex], expectedPoint,
    'redo should restore the moved outline point in exported JSON')
  assert.equal(output.outline.length, source.outline.length)

  const invalid = { ...source, outline: [[0, 0], [100, 100], [0, 100], [100, 0]] }
  await page.locator('#load').setInputFiles({
    name: 'self-crossing.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(invalid)),
  })
  assert.match(await page.locator('#status').textContent(), /outline/,
    'self-intersecting outline should be rejected')
  assert.equal(await page.locator('#save').isDisabled(), false,
    'failed import should leave the existing valid trace intact')
  assert.equal(await page.locator('#part').inputValue(), source.part)

  const missing = { part: source.part, size: source.size, bores: source.bores, crease: source.crease }
  await page.locator('#load').setInputFiles({
    name: 'missing-outline.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(missing)),
  })
  assert.match(await page.locator('#status').textContent(), /outline/,
    'missing outline should be reported to the user')
  assert.equal(await page.locator('#save').isDisabled(), false,
    'missing-data import should not discard the existing valid trace')
  assert.deepEqual(externalRequests, [], 'trace tool should not issue external HTTP requests')
  await context.close()
  console.log('trace editor CPU browser regression: passed')
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
