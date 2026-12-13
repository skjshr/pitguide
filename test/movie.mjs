import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'

const execFileAsync = promisify(execFile)
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const renderDir = path.resolve(project, process.env.PITGUIDE_RENDER_DIR ?? 'render')
const qaBase = path.resolve(project, process.env.PITGUIDE_MOVIE_QA_DIR ?? '.local/qa/movie')
const qaRoot = path.resolve(project, '.local', 'qa')
assert.ok(qaBase.startsWith(qaRoot + path.sep), 'PITGUIDE_MOVIE_QA_DIR must stay inside .local/qa')
const qaDir = path.join(qaBase, `run-${Date.now()}-${process.pid}`)
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
const ffprobe = process.env.FFPROBE ?? 'ffprobe'

async function run(command, args, label) {
  try {
    return await execFileAsync(command, args, { cwd: project, maxBuffer: 16 * 1024 * 1024 })
  } catch (error) {
    const detail = error.stderr?.trim() || error.message
    throw new Error(`${label} failed: ${detail}`)
  }
}

async function probeVideo(filename) {
  const { stdout } = await run(ffprobe, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=codec_name,width,height,r_frame_rate,avg_frame_rate,nb_frames,duration',
    '-of', 'json', filename,
  ], `ffprobe ${path.basename(filename)}`)
  const stream = JSON.parse(stdout).streams?.[0]
  assert.ok(stream, `${filename}: video stream exists`)
  const fpsParts = String(stream.r_frame_rate).split('/').map(Number)
  const fps = fpsParts[1] ? fpsParts[0] / fpsParts[1] : fpsParts[0]
  const avgParts = String(stream.avg_frame_rate).split('/').map(Number)
  const avgFps = avgParts[1] ? avgParts[0] / avgParts[1] : avgParts[0]
  assert.ok(Number.isFinite(fps) && fps > 0, `${filename}: valid frame rate`)
  assert.ok(Number.isFinite(avgFps) && avgFps > 0, `${filename}: valid average frame rate`)
  return {
    declaredFrames: Number(stream.nb_frames), fps, avgFps, duration: Number(stream.duration),
    width: Number(stream.width), height: Number(stream.height), codec: stream.codec_name,
  }
}

function validateTimestamps(filename, timestamps, expectedFrames, fps) {
  assert.equal(timestamps.length, expectedFrames, `${filename}: full decode produced every frame`)
  for (let i = 0; i < timestamps.length; i++) {
    assert.ok(Number.isFinite(timestamps[i]), `${filename}: frame ${i} has a timestamp`)
  }
  const step = 1 / fps
  let largestDelta = 0
  let largestGapAt = -1
  for (let i = 1; i < timestamps.length; i++) {
    const delta = timestamps[i] - timestamps[i - 1]
    assert.ok(delta > 0, `${filename}: presentation timestamps increase at frame ${i}`)
    if (delta > largestDelta) { largestDelta = delta; largestGapAt = i }
    assert.ok(delta <= step * 1.5, `${filename}: excessive timestamp gap before frame ${i} (${delta.toFixed(6)}s)`)
  }
  return { largestDelta, largestGapAt, expectedStep: step }
}

function sampleFrames(chapter) {
  assert.ok(Number.isInteger(chapter.startFrame) && Number.isInteger(chapter.endFrame), `${chapter.id}: integer frame bounds`)
  assert.ok(chapter.startFrame >= 0 && chapter.endFrame > chapter.startFrame, `${chapter.id}: nonempty frame range`)
  const end = chapter.endFrame - 1
  return [chapter.startFrame, Math.floor((chapter.startFrame + end) / 2), end]
}

async function decodeAndExtractSamples(filename, phase, chapters, expectedFrames, fps, tempDir) {
  const requested = chapters.flatMap(sampleFrames)
  const frameNumbers = [...new Set(requested)].sort((a, b) => a - b)
  assert.ok(frameNumbers.length > 0, `${phase}: sample frames exist`)
  assert.ok(frameNumbers.every(frame => frame < expectedFrames), `${phase}: samples are within video`)
  await mkdir(tempDir, { recursive: true })
  const pattern = path.join(tempDir, 'sample-%03d.jpg')
  const selection = frameNumbers.map(frame => `eq(n\\,${frame})`).join('+')
  const { stderr } = await run(ffmpeg, [
    '-nostdin', '-y', '-hide_banner', '-v', 'info', '-xerror', '-i', filename,
    '-map', '0:v:0', '-vf', `showinfo,select='${selection}'`, '-fps_mode', 'passthrough',
    '-frames:v', String(frameNumbers.length), '-q:v', '2', pattern,
  ], `full decode and sample extraction ${path.basename(filename)}`)

  // showinfo runs before select, so this pass validates every decoded PTS and
  // extracts the requested stills without rescanning the video per chapter.
  const timestamps = []
  const timestampRegex = /\bn:\s*(\d+)\s+pts:\s*(-?\d+)\s+pts_time:([^\s]+)/g
  let match
  while ((match = timestampRegex.exec(stderr)) !== null) {
    assert.equal(Number(match[1]), timestamps.length, `${phase}: decoded frame indices are contiguous`)
    timestamps.push(Number(match[3]))
  }
  const timing = validateTimestamps(filename, timestamps, expectedFrames, fps)

  const files = (await readdir(tempDir)).filter(name => /^sample-\d{3}\.jpg$/.test(name)).sort()
  assert.equal(files.length, frameNumbers.length, `${phase}: all requested samples were extracted afresh`)
  const samplesByFrame = new Map()
  for (let i = 0; i < frameNumbers.length; i++) {
    const samplePath = path.join(tempDir, files[i])
    assert.ok((await stat(samplePath)).size > 0, `${phase}: sample frame ${frameNumbers[i]} is nonempty`)
    samplesByFrame.set(frameNumbers[i], samplePath)
  }
  return { frames: timestamps.length, timing, samplesByFrame }
}

async function makeContactSheet(phase, groupStart, chapters, samplesByFrame) {
  const group = chapters.slice(groupStart, groupStart + 5)
  const frameNumbers = group.flatMap(chapter => sampleFrames(chapter))
  const samplePaths = frameNumbers.map(frame => {
    const samplePath = samplesByFrame.get(frame)
    assert.ok(samplePath, `${phase}: sample ${frame} came from the current decode`)
    return samplePath
  })
  const inputs = samplePaths.map(samplePath => ['-i', samplePath]).flat()
  const rows = []
  for (let row = 0; row < group.length; row++) {
    const first = row * 3
    rows.push(`[${first}:v]scale=480:270:flags=lanczos[c${first}];[${first + 1}:v]scale=480:270:flags=lanczos[c${first + 1}];[${first + 2}:v]scale=480:270:flags=lanczos[c${first + 2}];[c${first}][c${first + 1}][c${first + 2}]hstack=inputs=3[r${row}]`)
  }
  const rowLabels = rows.map((_, i) => `[r${i}]`).join('')
  const stack = group.length === 1 ? 'null' : 'vstack=inputs=' + group.length
  const filter = `${rows.join(';')};${rowLabels}${stack}[out]`
  const label = `${phase}-${String(groupStart + 1).padStart(2, '0')}-${String(groupStart + group.length).padStart(2, '0')}.jpg`
  await run(ffmpeg, [
    '-nostdin', '-y', '-hide_banner', '-v', 'error', ...inputs, '-filter_complex', filter,
    '-map', '[out]', '-frames:v', '1', '-q:v', '2', path.join(qaDir, label),
  ], `contact sheet ${label}`)
  process.stdout.write(`${label}: ${group.map(ch => ch.title).join(' / ')}\n`)
}

await mkdir(qaDir, { recursive: true })
const indexPath = path.join(renderDir, 'chapters.json')
let index
try {
  index = JSON.parse(await readFile(indexPath, 'utf8'))
} catch (error) {
  throw new Error(`Cannot read render chapter index ${indexPath}: ${error.message}`)
}
assert.ok(Number.isFinite(index.fps) && index.fps > 0, 'chapters.json has a valid fps')
assert.ok(Number.isInteger(index.width) && index.width > 0, 'chapters.json has a positive integer width')
assert.ok(Number.isInteger(index.height) && index.height > 0, 'chapters.json has a positive integer height')
assert.equal(index.width % 2, 0, 'chapters.json width is even for yuv420p video')
assert.equal(index.height % 2, 0, 'chapters.json height is even for yuv420p video')
assert.ok(index.phases && typeof index.phases === 'object', 'chapters.json has a phases object')

const available = []
for (const phase of ['off', 'on']) {
  const metadata = index.phases[phase]
  if (!metadata) {
    process.stdout.write(`SKIP ${phase}: phase is not present in chapters.json\n`)
    continue
  }
  const filename = path.join(renderDir, `${phase}.mp4`)
  const chapters = metadata.chapters
  assert.ok(Array.isArray(chapters) && chapters.length > 0, `${phase}: chapters exist`)
  const info = await probeVideo(filename)
  const declared = Number(metadata.frames)
  assert.ok(Number.isSafeInteger(declared) && declared > 0, `${phase}: positive declared frame count`)
  assert.equal(info.width, index.width, `${phase}: actual video width matches chapters.json`)
  assert.equal(info.height, index.height, `${phase}: actual video height matches chapters.json`)
  assert.ok(Math.abs(info.fps - index.fps) < 1e-6, `${phase}: nominal fps matches chapters.json`)
  assert.ok(Math.abs(info.avgFps - index.fps) < 1e-6, `${phase}: average fps matches chapters.json`)
  assert.ok(Math.abs(info.duration - declared / info.fps) <= 1 / info.fps,
    `${phase}: encoded duration agrees with decoded frame count and fps`)
  if (Number.isSafeInteger(info.declaredFrames) && info.declaredFrames > 0) {
    assert.equal(info.declaredFrames, declared, `${phase}: container frame count matches chapter index`)
  }
  assert.equal(chapters.at(-1).endFrame, declared, `${phase}: last chapter end matches chapter frame count`)
  assert.equal(chapters.reduce((sum, chapter) => sum + chapter.frameCount, 0), declared,
    `${phase}: chapter frame counts sum to actual frame count`)
  for (const [i, chapter] of chapters.entries()) {
    assert.ok(chapter.id && chapter.title, `${phase} chapter ${i + 1}: id and title`)
    assert.equal(chapter.frameCount, chapter.endFrame - chapter.startFrame, `${phase}/${chapter.id}: range and frameCount agree`)
    assert.equal(chapter.startFrame, i ? chapters[i - 1].endFrame : 0, `${phase}/${chapter.id}: contiguous frame range`)
    assert.ok(chapter.endFrame <= declared, `${phase}/${chapter.id}: end is within video`)
    assert.ok(Number.isFinite(chapter.seconds) && chapter.seconds > 0, `${phase}/${chapter.id}: positive declared duration`)
    const expectedFrames = Math.max(1, Math.round(chapter.seconds * index.fps))
    assert.equal(chapter.frameCount, expectedFrames,
      `${phase}/${chapter.id}: frame count matches duration at declared fps (${expectedFrames})`)
  }
  const tempDir = path.join(qaDir, `.frames-${phase}`)
  const { frames, timing, samplesByFrame } = await decodeAndExtractSamples(
    filename, phase, chapters, declared, info.fps, tempDir,
  )
  assert.equal(frames, declared, `${phase}: actual full decode count matches chapters.json (${declared})`)
  available.push({ phase, chapters, samplesByFrame, tempDir })
  process.stdout.write(`PASS ${phase}: ${info.codec} ${info.width}x${info.height}, ${info.fps} fps; ${frames} frames; max PTS interval ${(timing.largestDelta * 1000).toFixed(2)}ms; full decode clean\n`)
}
assert.ok(available.length > 0, 'at least one rendered phase is available')

if (index.phases.off && index.phases.on) {
  const off = index.phases.off.chapters
  const on = index.phases.on.chapters
  // The side films predate the guide field. Check ordered IDs so that a
  // different course with an identical number of chapters cannot pass.
  const { courses } = JSON.parse(await readFile(path.join(project, 'vehicles/daytona-675r-2014/procedures.json'), 'utf8'))
  const guide = index.guide ?? 'side'
  const course = courses.find(c => c.key === guide)
  assert.ok(course, 'unknown movie guide ' + guide)
  for (const [phase, chapters] of Object.entries({ off, on })) {
    assert.deepEqual(chapters.map(chapter => chapter.id), course[phase], guide + '/' + phase + ': chapter order')
  }
  const ids = [...off, ...on].map(chapter => chapter.id)
  assert.equal(new Set(ids).size, ids.length, 'full sequence chapter IDs are unique across both phases')
  console.log(`PASS full chapter set: off=${off.length}, on=${on.length}, total=${ids.length} (${guide})`)
}

for (const { phase, chapters, samplesByFrame, tempDir } of available) {
  try {
    for (let start = 0; start < chapters.length; start += 5) {
      await makeContactSheet(phase, start, chapters, samplesByFrame)
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

console.log(`PASS movie QA: ${available.map(item => item.phase).join(', ')}; contact sheets in ${path.relative(project, qaDir)}`)
