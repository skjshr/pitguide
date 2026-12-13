import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'

const execFileAsync = promisify(execFile)
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const renderDir = path.resolve(project, process.env.PITGUIDE_RENDER_DIR ?? 'render')
const indexPath = path.join(renderDir, 'chapters.json')
const ffprobe = process.env.FFPROBE ?? 'ffprobe'

async function run(args, label) {
  try {
    const probe = await execFileAsync(ffprobe, args, { cwd: project, maxBuffer: 64 * 1024 * 1024 })
    if (probe.stderr.trim()) throw new Error(probe.stderr.trim())
    return probe
  } catch (error) {
    throw new Error(`${label}: ${error.stderr?.trim() || error.message}`)
  }
}

function rate(value, label) {
  const [numerator, denominator = 1] = String(value).split('/').map(Number)
  const result = numerator / denominator
  assert.ok(Number.isFinite(result) && result > 0, `${label}: invalid frame rate ${value}`)
  return result
}

const index = JSON.parse(await readFile(indexPath, 'utf8'))
assert.ok(Number.isFinite(index.fps) && index.fps > 0, 'chapters.json has a positive fps')
assert.ok(index.phases && typeof index.phases === 'object', 'chapters.json has phase metadata')
const phases = Object.entries(index.phases).filter(([, metadata]) => metadata)
assert.ok(phases.length, 'chapters.json contains at least one phase')

const failures = []
const summaries = []
for (const [phase, metadata] of phases) {
  const chapters = metadata.chapters
  assert.ok(Array.isArray(chapters) && chapters.length > 0, `${phase}: chapter list is nonempty`)
  const total = metadata.frames
  assert.ok(Number.isSafeInteger(total) && total > 0, `${phase}: positive frame count`)
  let cursor = 0
  for (const [i, chapter] of chapters.entries()) {
    assert.ok(chapter.id, `${phase} chapter ${i + 1}: id exists`)
    assert.ok(Number.isSafeInteger(chapter.startFrame) && Number.isSafeInteger(chapter.endFrame),
      `${phase}/${chapter.id}: integer frame bounds`)
    assert.ok(Number.isSafeInteger(chapter.frameCount) && chapter.frameCount > 0,
      `${phase}/${chapter.id}: positive integer frame count`)
    assert.equal(chapter.startFrame, cursor, `${phase}/${chapter.id}: contiguous start frame`)
    assert.equal(chapter.endFrame - chapter.startFrame, chapter.frameCount,
      `${phase}/${chapter.id}: frame bounds match frameCount`)
    cursor = chapter.endFrame
  }
  assert.equal(cursor, total, `${phase}: chapter ranges cover exactly ${total} frames`)

  const filename = path.join(renderDir, metadata.file ?? `${phase}.mp4`)
  const { stdout } = await run([
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=codec_name,r_frame_rate,avg_frame_rate,nb_frames,duration:frame=key_frame,pict_type',
    '-show_streams', '-show_frames', '-of', 'json', filename,
  ], `full decode ${filename}`)
  const decoded = JSON.parse(stdout)
  const stream = decoded.streams?.[0]
  const frames = decoded.frames
  assert.ok(stream, `${phase}: MP4 has a video stream`)
  assert.ok(Array.isArray(frames), `${phase}: ffprobe returned decoded frames`)
  assert.equal(rate(stream.r_frame_rate, `${phase} r_frame_rate`), index.fps,
    `${phase}: nominal rate matches chapters.json`)
  assert.ok(Math.abs(rate(stream.avg_frame_rate, `${phase} avg_frame_rate`) - index.fps) < 1e-6,
    `${phase}: average rate matches chapters.json`)
  assert.equal(frames.length, total, `${phase}: full MP4 decode has exactly ${total} frames`)
  if (Number.isSafeInteger(Number(stream.nb_frames)) && Number(stream.nb_frames) > 0) {
    assert.equal(Number(stream.nb_frames), total, `${phase}: stream frame count matches chapters.json`)
  }

  const keyframes = []
  for (let i = 0; i < frames.length; i++) {
    if (Number(frames[i].key_frame) === 1) keyframes.push(i)
  }
  const keys = new Set(keyframes)
  const missing = chapters.filter(chapter => !keys.has(chapter.startFrame))
  for (const chapter of missing) {
    let previous = -1, next = -1
    for (const key of keyframes) {
      if (key < chapter.startFrame) previous = key
      else if (key > chapter.startFrame) { next = key; break }
    }
    failures.push({ phase, id: chapter.id, startFrame: chapter.startFrame, previousKeyFrame: previous, nextKeyFrame: next })
  }
  summaries.push({
    phase, file: path.basename(filename), decodedFrames: frames.length,
    keyFrames: keyframes.length, chapters: chapters.length, chapterStarts: chapters.length - missing.length,
    missing: missing.length,
  })
}

console.log(JSON.stringify({ renderDir, fps: index.fps, summaries, missingChapterKeyFrames: failures }, null, 2))
if (failures.length) {
  console.error(`FAIL: ${failures.length} chapter start(s) are not independent ffprobe key frames`)
  process.exitCode = 1
} else {
  console.log(`PASS chapter key frames: ${summaries.map(s => `${s.phase} ${s.chapters}/${s.chapters}`).join(', ')}`)
}
