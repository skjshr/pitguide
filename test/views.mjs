import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'

// QA capture harness. This intentionally invokes the local WebGL capture API; do not run
// until GPU use is authorized. All generated imagery, including third-party-adjacent QA
// comparisons, stays under .local/qa/views (ignored by git).
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(project, process.env.PITGUIDE_VIEWS_OUT ?? '.local/qa/views')
const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/?capture=1'
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
const parsedUrl = new URL(url)
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname), 'capture URL must be local')
assert.equal(parsedUrl.pathname, '/triumph/daytona-675r/2014/')
assert.equal(parsedUrl.searchParams.get('capture'), '1')

const views = [
  ['front', [1, 0, 0]],
  ['rear', [-1, 0, 0]],
  ['right', [0, 0, 1]],
  ['left', [0, 0, -1]],
  ['front-right', [1, 0.18, 0.9]],
  ['front-left', [1, 0.18, -0.9]],
  ['rear-right', [-1, 0.21, 1]],
  ['rear-left', [-1, 0.21, -1]],
  ['top', [0, 1, 0.001]],
  ['bottom', [0, -1, 0.001]],
]
const phases = ['off', 'on']
const sampleTimes = [0, 0.5, 1]

function relative(file) {
  return path.relative(project, file).split(path.sep).join('/')
}

async function saveDataUrl(file, dataUrl, label) {
  assert.match(dataUrl, /^data:image\/jpeg;base64,/, `${label} should return JPEG data`)
  const data = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  assert.ok(data.length > 1000, `${label} image should not be empty`)
  await writeFile(file, data)
}

async function makeContactSheet(name, files, columns, rows) {
  const list = path.join(out, `.concat-${name}.txt`)
  const contents = files.map(file => `file '${path.resolve(file).split(path.sep).join('/')}'`).join('\n') + '\n'
  await writeFile(list, contents, 'utf8')
  const sheet = path.join(out, `sheet-${name}.jpg`)
  // FFmpeg scales each frame consistently before tiling. Ordering is captured in index.json.
  const result = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'concat', '-safe', '0', '-i', path.resolve(list).split(path.sep).join('/'),
    '-vf', `scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2:white,tile=${columns}x${rows}:padding=3:margin=3:color=white`,
    '-frames:v', '1', '-q:v', '2', path.resolve(sheet).split(path.sep).join('/'),
  ], { cwd: project, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`FFmpeg contact sheet ${name} failed: ${result.stderr || result.error?.message}`)
  return relative(sheet)
}

await mkdir(out, { recursive: true })
for (const group of ['whole', 'solo-R', 'solo-L', 'off', 'on']) {
  await mkdir(path.join(out, group), { recursive: true })
}

const browser = await chromium.launch(process.env.PITGUIDE_RENDER_CHROME === '1'
  ? {channel:'chrome', args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']}
  : {channel:'chromium',headless:true})
const index = { url: parsedUrl.origin + parsedUrl.pathname, viewport: { width: 1920, height: 1080 }, views: {}, phases: {} }
try {
  const context = await browser.newContext({ viewport: index.viewport, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on('pageerror', error => process.stderr.write(`pageerror: ${error.message}\n`))
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.capture && typeof window.capture.view === 'function'
    && typeof window.capture.frame === 'function' && window.capture.chapters, undefined, { timeout: 30000 })
  const chapters = await page.evaluate(() => window.capture.chapters)

  // Measure the actual glyph advances used in the two caption bands. CSS
  // layout checks cannot see collisions inside the exported movie canvas.
  await page.evaluate(() => {
    const frame = window.capture.frame
    window.capture.frame = (...args) => {
      const areas = []
      const proto = CanvasRenderingContext2D.prototype
      const draw = proto.fillText
      proto.fillText = function (label, x, y, max = Infinity) {
        if (this.canvas.height === 1080 && (y < 117 || y > 898)) {
          const font = this.measureText(label)
          const width = Math.min(max, font.width)
          const top = y - font.actualBoundingBoxAscent
          const bottom = y + font.actualBoundingBoxDescent
          const right = x + width
          if (x < 0 || right > 1920 || top < 0 || bottom > 1080)
            throw Error('Movie caption outside frame: ' + label)
          for (const a of areas) {
            if (bottom > a.top && top < a.bottom && x < a.right+12 && right+12 > a.x)
              throw Error('Movie captions overlap: ' + a.label + ' / ' + label)
          }
          areas.push({x, right, top, bottom, label})
        }
        return draw.apply(this, arguments)
      }
      try {
        const result = frame(...args)
        if (areas.length < 6) throw Error('Missing movie captions: ' + args)
        return result
      } finally {
        proto.fillText = draw
      }
    }
  })

  async function captureView(group, key, dir, mode = '', part = 'R', camera) {
    const image = await page.evaluate(args => window.capture.view(...args), [dir, mode, part, camera])
    const file = path.join(out, group, `${key}.jpg`)
    await saveDataUrl(file, image, `view ${group}/${key}`)
    return file
  }

  const wholeFiles = []
  for (const [key, dir] of views) wholeFiles.push(await captureView('whole', key, dir))
  wholeFiles.push(await captureView('whole', 'exploded', [0.54, 0.5, 1], 'explode'))
  index.views.whole = wholeFiles.map(relative)
  index.sheets = []
  index.sheets.push(await makeContactSheet('whole', wholeFiles, 3, 4))

  for (const part of ['R', 'L']) {
    const group = `solo-${part}`
    const files = []
    for (const [key, dir] of views) files.push(await captureView(group, key, dir, 'solo', part))
    // Outward = visible finished surface. Inward = reverse side/backside of the loose cowl.
    const outward = part === 'R' ? [0.13, 0.18, 1] : [0.13, 0.18, -1]
    const inward = outward.map(value => value * -1)
    files.push(await captureView(group, 'outer-face', outward, 'solo', part))
    files.push(await captureView(group, 'inner-face', inward, 'solo', part))
    index.views[group] = files.map(relative)
    index.sheets.push(await makeContactSheet(group, files, 3, 4))
  }

  const guardKey = parsedUrl.searchParams.get('guide')
  if(guardKey==='nose'){
    for(const [part,folder,center,span] of [
      ['nose','nose',[1031,196,0],486],
      ['lampBack','lamp',[1084,221,0],326],
      ['noseStay','stay',[995,195,0],276],
    ]){
      const group='solo-'+folder, files=[]
      await mkdir(path.join(out,group),{recursive:true})
      for(const [key,dir] of [...views,['outer-face',[1,.35,.15]],['inner-face',[-1,.38,.36]]]){
        files.push(await captureView(group,key,dir,'solo',part,{center,span}))
      }
      files.push(await captureView(group,'exploded',[-.42,.46,1],'explode',part,{center,span:506}))
      index.views[group]=files.map(relative)
      index.sheets.push(await makeContactSheet(group,files,3,5))
    }
  }
  const guard = new Map([
    ['rear', {center:[420,369,0],span:305}],
    ['chain',{center:[345,447,-75],span:430}],
    ['front',{center:[1113,409,0],span:389}],
  ]).get(guardKey)
  if (guard) {
    const group = 'solo-'+guardKey
    await mkdir(path.join(out, group), {recursive:true})
    const files = []
    const normal = guardKey==='front'?[.45,1,.51]:[.23,1,.28]
    for (const [key, dir] of [...views, ['outer-face',normal], ['inner-face',normal.map(x=>-x)]]) {
      files.push(await captureView(group, key, dir, 'solo', guardKey, guard))
    }
    const fasteners = guardKey==='front'?[.82,.51,.77]:[.29,.76,-1]
    files.push(await captureView(group, 'fasteners', fasteners, 'explode', guardKey, guard))
    index.views[group] = files.map(relative)
    index.sheets.push(await makeContactSheet(group, files, 3, 5))
  }
  for (const phase of phases) {
    const list = chapters[phase]
    assert.ok(Array.isArray(list) && list.length > 0, `capture.chapters.${phase} must contain steps`)
    const records = []
    const phaseSheets = []
    for (let first = 0; first < list.length; first += 5) {
      const groupFiles = []
      const groupRecords = []
      for (let step = first; step < Math.min(first + 5, list.length); step++) {
        const chapter = list[step]
        const frames = []
        for (const t of sampleTimes) {
          // locked=true uses capture.focus(step) and locks the camera for this exact step.
          const data = await page.evaluate(([p, i, time]) => window.capture.frame(p, i, time, true), [phase, step, t])
          const key = `${phase}-${String(step + 1).padStart(2, '0')}-t${String(Math.round(t * 100)).padStart(3, '0')}`
          const file = path.join(out, phase, `${key}.jpg`)
          await saveDataUrl(file, data, `frame ${key}`)
          frames.push(relative(file)); groupFiles.push(file)
        }
        const record = { index: step, id: chapter.id, title: chapter.title, times: sampleTimes, frames }
        records.push(record); groupRecords.push(record)
      }
      const sheetName = `${phase}-${String(first + 1).padStart(2, '0')}-${String(first + groupRecords.length).padStart(2, '0')}`
      const sheet = await makeContactSheet(sheetName, groupFiles, 3, groupRecords.length)
      phaseSheets.push({ file: sheet, chapterIndexes: groupRecords.map(record => record.index), order: groupFiles.map(relative) })
    }
    index.phases[phase] = { chapters: records, sheets: phaseSheets }
  }

  index.sheets.push(...index.phases.off.sheets.map(sheet => sheet.file), ...index.phases.on.sheets.map(sheet => sheet.file))
  await writeFile(path.join(out, 'index.json'), JSON.stringify(index, null, 2) + '\n', 'utf8')
  process.stdout.write(`Saved all view and fixed-camera step captures under ${relative(out)}\n`)
  process.stdout.write(`Whole bike: ${wholeFiles.length} views; solo R/L: ${index.views['solo-R'].length} each; steps: off=${index.phases.off.chapters.length}, on=${index.phases.on.chapters.length}, 3 samples each.\n`)
  await context.close()
} finally {
  await browser.close()
}
