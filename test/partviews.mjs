import assert from 'node:assert/strict'
import { checkLettering } from './decal-orientation.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'

// Exercise the actual diagram controls while other GPU jobs are idle.
// Reference captures stay under .local/qa.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(project, process.env.PITGUIDE_PARTVIEWS_OUT ?? '.local/qa/partviews')
const base = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'part view capture must use the local preview')
if (!base.pathname.endsWith('/cad.html')) {
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  base.pathname += 'cad.html'
}
const url = base.toString()
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'

const rear = process.env.PITGUIDE_PARTS === 'tail'
const parts = rear ? [
  'tailR','tailL','tailTopC','tailBaseC','tailTongueR','tailTongueL','tailLamp','tailLens',
  'rearSignalL','rearSignalR','rearSignalStemL','rearSignalStemR',
] : [
  'radUpperR', 'radUpperL', 'radLowerC',
  'upperR', 'upperL', 'lowerR', 'lowerL',
  'blinkerR', 'blinkerL', 'trimR', 'trimL', 'regL', 'regulatorBracketL',
]
const regionFor = id => rear ? 'tail' : id.startsWith('rad') ? 'rad'
  : id.startsWith('blinker') ? 'indicator'
    : id.startsWith('trim') ? 'trim' : 'side'
const directions = [
  'diagonal', 'right', 'front', 'left', 'top', 'bottom', 'back', 'face', 'reverse',
  'right-front', 'left-front', 'right-rear', 'left-rear',
]
const directionLabels = {
  diagonal: '斜め', right: '右側', front: '前面', left: '左側', top: '上面', bottom: '下面', back: '後面',
  face: '表側', reverse: '裏側', 'right-front': '右前', 'left-front': '左前', 'right-rear': '右後', 'left-rear': '左後',
}
assert.equal(parts.length, rear ? 12 : 13, 'expected all isolated-part targets')
assert.equal(directions.length, 13, 'expected all 13 camera directions')

function relative(file) {
  return path.relative(project, file).split(path.sep).join('/')
}

async function contactSheet(name, files, columns) {
  const list = path.join(out, `.concat-${name}.txt`)
  const contents = files.map(file => `file '${path.resolve(file).split(path.sep).join('/')}'`).join('\n') + '\n'
  await writeFile(list, contents, 'utf8')
  const sheet = path.join(out, `sheet-${name}.jpg`)
  const result = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'concat', '-safe', '0', '-i', path.resolve(list).split(path.sep).join('/'),
    '-vf', `scale=480:360:force_original_aspect_ratio=decrease,pad=480:360:(ow-iw)/2:(oh-ih)/2:white,tile=${columns}x${columns}:nb_frames=${files.length}:padding=4:margin=4:color=white`,
    '-frames:v', '1', '-q:v', '2', path.resolve(sheet).split(path.sep).join('/'),
  ], { cwd: project, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`FFmpeg contact sheet ${name} failed: ${result.stderr || result.error?.message}`)
  return relative(sheet)
}

await mkdir(out, { recursive: true })
for (const id of parts) await mkdir(path.join(out, id), { recursive: true })

const browser = await chromium.launch({ channel: 'chromium', headless: true })
const index = {
  url: base.origin + base.pathname,
  viewport: { width: 1600, height: 1000 },
  directions: directions.map(id => ({ id, label: directionLabels[id] })),
  parts: {},
}
try {
  const context = await browser.newContext({ viewport: index.viewport, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  page.on('pageerror', error => process.stderr.write(`pageerror: ${error.message}\n`))
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.locator('#loading').waitFor({ state: 'hidden' })
  await page.locator('#gl').waitFor({ state: 'visible' })
  await page.locator('#piece').waitFor({ state: 'visible' })

  // Record whether all direction controls fit a narrow mobile viewport.
  // The visual captures remain at the review viewport below.
  await page.setViewportSize({ width: 320, height: 740 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.locator('[data-style="solo"]').click()
  await page.locator('[data-dir="face"]').scrollIntoViewIfNeeded()
  index.mobileFit = await page.evaluate(() => {
    const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }
    const boxes = [...document.querySelectorAll('[data-dir]')].map(button => {
      const r = button.getBoundingClientRect()
      return { direction: button.getAttribute('data-dir'), x: Math.round(r.x), y: Math.round(r.y), right: Math.round(r.right), bottom: Math.round(r.bottom) }
    })
    return {
      viewport,
      documentWidth: document.documentElement.scrollWidth,
      horizontalOverflow: document.documentElement.scrollWidth > viewport.width,
      directions: boxes,
      allButtonsWithinViewport: boxes.length === 13 && boxes.every(r => r.x >= 0 && r.right > r.x && r.right <= viewport.width && r.y >= 0 && r.bottom <= viewport.height),
    }
  })
  await page.locator('[data-style="bike"]').click()
  await page.setViewportSize(index.viewport)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))

  const sheets = []
  for (const id of parts) {
    await page.locator('#region').selectOption(regionFor(id))
    const available = await page.locator('#piece option').evaluateAll(options => options.map(option => option.value))
    assert.ok(available.includes(id), `${id} should be available in region ${regionFor(id)}; found ${available.join(', ')}`)
    await page.locator('#piece').selectOption(id)
    await page.locator('[data-style="solo"]').click()
    const partLabel = await page.locator('#status .plate').innerText()
    const files = []
    for (const direction of directions) {
      const button = page.locator(`[data-dir="${direction}"]`)
      await button.waitFor({ state: 'visible' })
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true', `${id}: ${direction} view selected`)
      await page.locator('#status .plate').evaluate((plate, labels) => {
        plate.textContent = `${labels.part}　${labels.direction}`
      }, { part: partLabel, direction: directionLabels[direction] })
      // Let the WebGL renderer paint the selected isolated component and fixed angle.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const file = path.join(out, id, `${direction}.png`)
      await page.locator('#stage').screenshot({ path: file, animations: 'disabled' })
      files.push(file)
    }
    const contactSheet3x3 = await contactSheet(`${id}-3x3`, files.slice(0, 9), 3)
    const contactSheet4x4 = await contactSheet(`${id}-4x4`, files, 4)
    index.parts[id] = { views: files.map(relative), contactSheet3x3, contactSheet4x4 }
    sheets.push(contactSheet3x3, contactSheet4x4)
    // Return to the assembled state before selecting the next item, then choose solo again.
    await page.locator('[data-style="bike"]').click()
  }
  assert.equal(Object.keys(index.parts).length, parts.length, 'expected all selected parts to be captured')
  if (!rear) checkLettering(out, ffmpeg)
  index.contactSheets = sheets
  await writeFile(path.join(out, 'index.json'), JSON.stringify(index, null, 2) + '\n', 'utf8')
  process.stdout.write(`Saved ${parts.length} CAD parts × ${directions.length} directions under ${relative(out)}\n`)
  process.stdout.write(`Mobile controls: horizontal overflow=${index.mobileFit.horizontalOverflow}; all buttons within viewport=${index.mobileFit.allButtonsWithinViewport}\n`)
  await context.close()
} finally {
  await browser.close()
}
