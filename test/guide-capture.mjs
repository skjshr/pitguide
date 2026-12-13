import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// Run with PITGUIDE_URL set to a local preview URL. Set
// PITGUIDE_GUIDE_CAPTURE_FRAMES=1 for one representative JPEG per guide, or
// =unique for 0/.5/1 frames of every ID not seen in a previous course.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const procedurePath = path.join(project, 'vehicles/daytona-675r-2014/procedures.json')
const procedures = JSON.parse(await readFile(procedurePath, 'utf8'))
const courses = procedures.courses
assert.equal(courses.length, 11, 'expected all eleven exterior guides')

const pageUrl = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(pageUrl.hostname), 'guide capture URL must be local')
assert.equal(pageUrl.pathname, '/triumph/daytona-675r/2014/')
pageUrl.searchParams.set('capture', '1')

const side = courses.find(course => course.key === 'side')
assert.ok(side, 'side guide must exist')
const sideOff = new Set(side.off)
const frameMode = process.env.PITGUIDE_GUIDE_CAPTURE_FRAMES === '1'
const uniqueMode = process.env.PITGUIDE_GUIDE_CAPTURE_FRAMES === 'unique'
const frameDir = path.join(project, uniqueMode ? '.local/qa/exterior39' : '.local/qa/guide-capture')
if (frameMode || uniqueMode) await mkdir(frameDir, { recursive: true })

function frameChoice(course) {
  if (course.key === 'side') return { phase: 'off', id: 'fairing-hook-off-r' }
  const unique = course.off.find(id => !sideOff.has(id))
  if (unique) return { phase: 'off', id: unique }
  // trim and rad intentionally reuse the complete side procedure; use one
  // relevant shared action to produce a representative guide-level still.
  const representative = { trim: 'cockpit-trim-lift', rad: 'radiator-infill-locate' }[course.key]
  assert.ok(representative && course.off.includes(representative), `${course.key} needs a representative removal step`)
  return { phase: 'off', id: representative }
}

const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: process.env.PITGUIDE_SOFTWARE === '1' ?
    ['--disable-gpu','--disable-gpu-compositing','--use-gl=angle','--use-angle=swiftshader'] : [],
})
try {
  const context = await browser.newContext({
    viewport: uniqueMode ? { width: 768, height: 432 } : { width: 960, height: 540 },
    deviceScaleFactor: 1,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', error => process.stderr.write(`pageerror: ${error.message}\n`))

  const seen = new Set([...side.off, ...side.on])
  let uniqueCount = 0
  for (const course of courses) {
    pageUrl.searchParams.set('guide', course.key)
    await page.goto(pageUrl.href, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(key => window.capture?.guideKey === key, course.key)

    const captureData = await page.evaluate(() => ({
      guideKey: window.capture.guideKey,
      chapters: window.capture.chapters,
    }))
    assert.equal(captureData.guideKey, course.key, `${course.key}: selected guide key`)
    assert.deepEqual(Object.keys(captureData.chapters).sort(), ['off', 'on'], `${course.key}: phases`)
    for (const phase of ['off', 'on']) {
      assert.deepEqual(captureData.chapters[phase].map(chapter => chapter.id), course[phase],
        `${course.key}/${phase}: chapter IDs should preserve procedures.json order`)
    }

    if (uniqueMode) {
      const courseDir = path.join(frameDir, course.key)
      const selected = []
      for (const phase of ['off', 'on']) {
        course[phase].forEach((id, index) => {
          if (!seen.has(id)) selected.push({ phase, id, index })
          seen.add(id)
        })
      }
      if (selected.length) await mkdir(courseDir, { recursive: true })
      for (const chapter of selected) {
        for (const [sample, time] of [0, 0.5, 1].entries()) {
          const dataUrl = await page.evaluate(([phase, index, t]) =>
            window.capture.frame(phase, index, t, false), [chapter.phase, chapter.index, time])
          assert.match(dataUrl, /^data:image\/jpeg;base64,/, `${course.key}/${chapter.id}: JPEG at ${time}`)
          const image = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
          assert.ok(image.length > 1000, `${course.key}/${chapter.id}: non-empty JPEG at ${time}`)
          const filename = `${chapter.phase}-${String(chapter.index + 1).padStart(2, '0')}-${sample}.jpg`
          await writeFile(path.join(courseDir, filename), image)
        }
        uniqueCount++
      }
    } else if (frameMode) {
      const sample = frameChoice(course)
      const index = course[sample.phase].indexOf(sample.id)
      assert.notEqual(index, -1, `${course.key}: representative frame chapter exists`)
      const dataUrl = await page.evaluate(([phase, stepIndex]) =>
        window.capture.frame(phase, stepIndex, 0.5, true), [sample.phase, index])
      assert.match(dataUrl, /^data:image\/jpeg;base64,/, `${course.key}: representative frame is JPEG`)
      const image = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
      assert.ok(image.length > 1000, `${course.key}: representative frame is non-empty`)
      await writeFile(path.join(frameDir, `${course.key}-${sample.phase}-${sample.id}.jpg`), image)
    }
    process.stdout.write(`PASS ${course.key}: ${course.off.length}/${course.on.length} chapter IDs\n`)
  }

  if (uniqueMode) assert.equal(uniqueCount, 79, 'expected 79 first-seen step IDs outside the side course')
  await context.close()
  process.stdout.write(uniqueMode
    ? `PASS ${uniqueCount} unique chapters; 0/.5/1 JPEGs saved under ${path.relative(project, frameDir)}\n`
    : frameMode
    ? `PASS ${courses.length} guides; representative JPEGs saved under ${path.relative(project, frameDir)}\n`
    : `PASS ${courses.length} guides; frame capture skipped (set PITGUIDE_GUIDE_CAPTURE_FRAMES=1 to enable)\n`)
} finally {
  await browser.close()
}
