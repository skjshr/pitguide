import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

function options(argv) {
  const out = {
    url: 'http://127.0.0.1:8000/triumph/daytona-675r/2014/?capture=1',
    out: 'render', fps: 30, width: 1920, height: 1080,
    phase: 'both', chapter: '', guide: '', side: '', ffmpeg: 'ffmpeg',
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`)
    const key = arg.slice(2)
    if (!(key in out)) throw new Error(`Unknown option: ${arg}`)
    const value = argv[++i]
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`)
    out[key] = ['fps', 'width', 'height'].includes(key) ? Number(value) : value
  }
  if (!Number.isInteger(out.fps) || out.fps < 1 || out.fps > 120) throw new Error('--fps must be an integer from 1 to 120')
  if (!Number.isInteger(out.width) || out.width < 2 || !Number.isInteger(out.height) || out.height < 2) throw new Error('--width and --height must be positive even integers')
  if (out.width % 2 || out.height % 2) throw new Error('H.264 yuv420p output requires even width and height')
  if (!['off', 'on', 'both'].includes(out.phase)) throw new Error('--phase must be off, on, or both')
  const url = new URL(out.url)
  const guide = out.guide || url.searchParams.get('guide') || 'side'
  if (!/^[a-z][a-z0-9-]*$/.test(guide)) throw new Error('Invalid guide key')
  if (out.guide && url.searchParams.has('guide') && out.guide !== url.searchParams.get('guide')) {
    throw new Error('Conflicting guide keys in URL and --guide')
  }
  out.guide = guide
  url.searchParams.set('guide', guide)
  if (url.searchParams.has('side') && url.searchParams.get('side') !== out.side) {
    throw new Error('Specify the same rider side with --side R or --side L')
  }
  if (out.side) {
    if (!['R','L'].includes(out.side)) throw new Error('--side must be R or L')
    url.searchParams.set('side',out.side)
  }
  out.url = url.href
  // Review output for secondary guides never replaces the primary films.
  if (guide !== 'side') out.out = path.join(out.out, 'guides', guide)
  if (out.side) out.out = path.join(out.out, 'sides', out.side)
  if (out.chapter) {
    if (out.phase === 'both' || !/^[a-z0-9][a-z0-9-]*$/i.test(out.chapter)) {
      throw new Error('--chapter requires an exact step id and --phase off or on')
    }
    // Keep experimental clips and their short indices away from the full pair.
    out.out = path.join(out.out, 'clips', out.phase, out.chapter)
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Rendering is restricted to a local development server')
  if (url.pathname !== '/triumph/daytona-675r/2014/' || url.searchParams.get('capture') !== '1') {
    throw new Error('URL must be the local /triumph/daytona-675r/2014/?capture=1 route')
  }
  return out
}

function waitForClose(proc) {
  let stderr = ''
  proc.stderr.setEncoding('utf8')
  proc.stderr.on('data', chunk => { stderr += chunk })
  return new Promise((resolve, reject) => {
    proc.once('error', reject)
    proc.once('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr}`)))
  })
}

async function writeFrame(proc, frame) {
  if (proc.stdin.destroyed) throw proc.stdin.errored || new Error('Encoder input closed')
  if (!proc.stdin.write(frame)) await new Promise((resolve, reject) => {
    const onError = error => { proc.stdin.off('drain', onDrain); reject(error) }
    const onDrain = () => { proc.stdin.off('error', onError); resolve() }
    proc.stdin.once('drain', onDrain)
    proc.stdin.once('error', onError)
  })
}

function startVideo(ffmpeg, filename, { fps, width, height }, chapterStarts) {
  const proc = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
    '-vf', `scale=${width}:${height}:flags=lanczos`,
    '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p',
    // A timestamp rounded to microseconds can land just after the intended
    // frame. Address the exact zero-based encoder frame instead.
    '-force_key_frames', 'expr:' + chapterStarts.map(frame => 'eq(n,' + frame + ')').join('+'),
    '-movflags', '+faststart', filename,
  ], { stdio: ['pipe', 'ignore', 'pipe'] })
  const closed = waitForClose(proc)
  // The encoder may exit while the browser is still drawing the first frame.
  // Wake a blocked writer on failure and report the original encoder error.
  closed.catch(error => proc.stdin.destroy(error))
  proc.stdin.on('error', () => {})
  return { proc, closed }
}

async function renderPhase(page, phase, chapters, config) {
  if (!Array.isArray(chapters) || chapters.length === 0) throw new Error(`window.capture.chapters.${phase} is empty`)
  if (config.chapter && !chapters.some(chapter => chapter.id === config.chapter)) {
    throw new Error('Unknown ' + phase + ' step: ' + config.chapter)
  }
  const plan = []
  let plannedFrames = 0
  for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex++) {
    const chapter = chapters[chapterIndex]
    // Preserve the original index so previously removed parts stay removed.
    if (config.chapter && chapter.id !== config.chapter) continue
    if (!chapter?.id || !chapter?.title || !Number.isFinite(chapter.seconds) || chapter.seconds <= 0) {
      throw new Error(`Invalid ${phase} chapter at index ${chapterIndex}`)
    }
    const count = Math.max(1, Math.round(chapter.seconds * config.fps))
    plan.push({ chapter, chapterIndex, count, startFrame: plannedFrames })
    plannedFrames += count
  }
  const filename = path.resolve(config.out, `${phase}.mp4`)
  const { proc, closed } = startVideo(config.ffmpeg, filename, config, plan.map(item => item.startFrame))
  const index = []
  let frameIndex = 0
  try {
    for (const { chapter, chapterIndex, count, startFrame } of plan) {
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : i / (count - 1)
        const dataUrl = await page.evaluate(({ phase, index, t }) => window.capture.frame(phase, index, t), {
          phase, index: chapterIndex, t,
        })
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/jpeg;base64,')) {
          throw new Error(`capture.frame(${phase}, ${chapterIndex}, ${t}) did not return JPEG data`)
        }
        await writeFrame(proc, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'))
        frameIndex++
      }
      index.push({
        id: chapter.id, title: chapter.title, seconds: chapter.seconds,
        startFrame, endFrame: frameIndex, frameCount: count,
      })
      process.stdout.write(`${phase}: ${chapter.title} (${count} frames)\n`)
    }
    proc.stdin.end()
    await closed
  } catch (error) {
    proc.stdin.destroy()
    proc.kill('SIGTERM')
    await closed.catch(() => {})
    throw error
  }
  return { file: path.basename(filename), frames: frameIndex, chapters: index }
}

// Only replace the previous pair once both encoders have finished. Keep
// unrelated files in the output folder (including authoring .blend files).
async function install(out, temp, phases) {
  const restored = []
  const files = [...phases.map(p => p + '.mp4'), 'chapters.json']
  try {
    for (const file of files) {
      const dest = path.join(out, file)
      const backup = path.join(temp, 'old-' + file)
      try {
        if (!(await stat(dest)).isFile()) throw new Error('Expected a file: ' + dest)
        await rename(dest, backup)
        restored.push(() => rename(backup, dest))
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      await rename(path.join(temp, file), dest)
      restored.push(() => rename(dest, path.join(temp, file)))
    }
  } catch (error) {
    for (const undo of restored.reverse()) await undo()
    throw error
  }
}

const config = options(process.argv.slice(2))
const procedures = JSON.parse(await readFile(new URL('../vehicles/daytona-675r-2014/procedures.json',import.meta.url),'utf8'))
const course = procedures.courses.find(g=>g.key===config.guide)
if (!course) throw new Error('Unknown guide: '+config.guide)
const ids = new Set([...course.off,...course.on])
const requiresSide = procedures.steps.some(s=>ids.has(s.id) && s.selectSide)
if (requiresSide !== Boolean(config.side)) {
  throw new Error(requiresSide ? 'Select rider side with --side R or --side L' : 'This guide does not use --side')
}
await mkdir(config.out, { recursive: true })
const phases = config.phase === 'both' ? ['off', 'on'] : [config.phase]
if (phases.length === 1) {
  const peer = path.join(config.out, config.phase === 'on' ? 'off.mp4' : 'on.mp4')
  if (await stat(peer).catch(e => { if (e.code !== 'ENOENT') throw e })) {
    throw new Error('Use a separate --out for single-phase samples to preserve the full chapter index')
  }
}
const useChrome = process.env.PITGUIDE_RENDER_CHROME === '1'
const browser = await chromium.launch({
  channel: useChrome ? 'chrome' : 'chromium', headless: true,
  ...(useChrome ? { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } : {}),
})
try {
  const context = await browser.newContext({ viewport: { width: config.width, height: config.height }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  await page.goto(config.url, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.capture && typeof window.capture.frame === 'function' && window.capture.chapters)
  const { guideKey, chapters, selectable, workSide } = await page.evaluate(() => {
    const { guideKey, chapters, selectable, workSide } = window.capture
    return { guideKey, chapters, selectable, workSide }
  })
  if (guideKey !== config.guide) throw new Error('Guide mismatch: rebuild the local preview')
  if (selectable !== Boolean(config.side) || workSide !== (config.side || null)) {
    throw new Error('Check the preview build and specify --side R or --side L only for a selectable guide')
  }
  const temp = await mkdtemp(path.join(config.out, '.encode-'))
  let installing = false
  try {
    const rendered = {}
    for (const phase of phases) {
      rendered[phase] = await renderPhase(page, phase, chapters[phase], { ...config, out: temp })
    }
    await writeFile(path.join(temp, 'chapters.json'), JSON.stringify({
      fps: config.fps, width: config.width, height: config.height, phases: rendered,
      ...(config.guide === 'side' ? {} : { guide: config.guide }),
      ...(workSide ? { side: workSide } : {}),
    }, null, 2) + '\n')
    installing = true
    await install(config.out, temp, phases)
    installing = false
  } finally {
    if (!installing) await rm(temp, { recursive: true, force: true })
    else console.warn('Check staged files after output replacement failed:', temp)
  }
  await context.close()
} finally {
  await browser.close()
}
