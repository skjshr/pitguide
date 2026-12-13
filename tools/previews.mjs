import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'

const TILE_W = 720
const TILE_H = 294
const VERSION = 'chapter-atlas-v1;5x8;720x294;crop-10.8-16.8;off1=.15;other=.5;webp-q82'

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', chunk => { stderr += chunk })
    child.once('error', reject)
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`${command} exited ${code}: ${stderr}`)))
  })
}

async function hashInputs(chaptersBytes, videos) {
  const hash = createHash('sha256').update(VERSION).update(chaptersBytes)
  for (const file of videos) {
    const info = await stat(file)
    hash.update(file).update(String(info.size))
    await new Promise((resolve, reject) => {
      const stream = createReadStream(file)
      stream.on('data', chunk => hash.update(chunk))
      stream.once('error', reject)
      stream.once('end', resolve)
    })
  }
  return hash.digest('hex')
}

function expectedFrame(chapter, ratio) {
  if (!Number.isInteger(chapter.startFrame) || !Number.isInteger(chapter.frameCount) || chapter.frameCount < 1) {
    throw new Error(`Invalid chapter frame range: ${chapter?.id ?? '(missing id)'}`)
  }
  return chapter.startFrame + Math.min(chapter.frameCount - 1, Math.floor(chapter.frameCount * ratio))
}

function ffmpegCropFilter(width, height) {
  // Convert before cropping so odd pixel crop boundaries can match the requested percentages.
  return `format=rgb24,crop=${width}:round(ih*0.724):0:round(ih*0.108),scale=${TILE_W}:${TILE_H}:flags=lanczos,setsar=1`
}

export async function extractPreviewTile({ ffmpeg = 'ffmpeg', phaseFile, frame, fps, width, height, output }) {
  const at = frame / fps
  await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-ss', at.toFixed(6), '-i', phaseFile,
    '-frames:v', '1', '-vf', ffmpegCropFilter(width, height), '-an', '-compression_level', '6', output,
  ])
}

export async function generatePreviews({ ffmpeg = 'ffmpeg', dir='out/media', output=path.join(dir,'preview.webp'), selection } = {}) {
  const files=['chapters.json','off.mp4','on.mp4'].map(file => path.join(dir,file))
  const present = await Promise.all(files.map(async file => {
    try { return (await stat(file)).isFile() }
    catch (error) { if (error.code === 'ENOENT') return false; throw error }
  }))
  if (present.some(Boolean) && !present.every(Boolean)) throw new Error('Stage both videos and chapters.json together under '+dir)
  if (!present.every(Boolean)) return false

  const chapterBytes = await readFile(files[0])
  const metadata = JSON.parse(chapterBytes.toString('utf8'))
  if (!Number.isFinite(metadata.fps) || metadata.fps <= 0 || !Number.isInteger(metadata.width) || !Number.isInteger(metadata.height)) {
    throw new Error('Invalid dimensions or frame rate in out/media/chapters.json')
  }
  const phases = ['off', 'on']
  const all = phases.flatMap(phase => {
    const list = metadata.phases?.[phase]?.chapters
    if (!Array.isArray(list)) throw new Error(`Missing ${phase} chapter list in out/media/chapters.json`)
    return list.map((chapter, index) => ({ phase, chapter, frame: expectedFrame(chapter, phase === 'off' && index === 0 ? 0.15 : 0.5) }))
  })
  if (dir==='out/media' && (metadata.phases.off.chapters.length !== 19 || metadata.phases.on.chapters.length !== 20)) {
    throw new Error(`Expected 19 off and 20 on chapters; found ${metadata.phases.off.chapters.length} and ${metadata.phases.on.chapters.length}`)
  }

  // A selection is an ordered subset of the combined removal/refit list.
  if (selection?.some(i => !Number.isInteger(i) || !all[i])) throw new Error('Unknown preview chapter')
  const chapters = selection ? selection.map(i => all[i]) : all
  const rows=Math.ceil(chapters.length/5)
  if (!rows || rows*TILE_H>16383) throw new Error('Chapter count exceeds preview atlas limits: '+dir)
  await mkdir(path.dirname(output), { recursive: true })
  const cacheKey = selection ? Buffer.concat([chapterBytes, Buffer.from(JSON.stringify(selection))]) : chapterBytes
  const digest = await hashInputs(cacheKey, files.slice(1))
  const cacheDir = path.join('.local', 'cache', 'previews')
  const cachedAtlas = path.join(cacheDir, `${digest}.webp`)
  await mkdir(cacheDir, { recursive: true })
  try {
    await stat(cachedAtlas)
    await copyFile(cachedAtlas, output)
    return true
  } catch (error) { if (error.code !== 'ENOENT') throw error }

  const workDir = await mkdtemp(path.join(os.tmpdir(), 'pitguide-previews-'))
  try {
    for (let i = 0; i < chapters.length; i++) {
      const item = chapters[i]
      const tile = path.join(workDir, `tile-${String(i).padStart(2, '0')}.png`)
      await extractPreviewTile({
        ffmpeg, phaseFile: path.join(dir, item.phase+'.mp4'), frame: item.frame,
        fps: metadata.fps, width: metadata.width, height: metadata.height, output: tile,
      })
    }
    const atlasTemp = path.join(workDir, 'atlas.webp')
    await run(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y', '-framerate', '1',
      '-start_number', '0', '-i', path.join(workDir, 'tile-%02d.png'), '-frames:v', '1',
      '-vf', `tile=5x${rows}:nb_frames=${chapters.length}:padding=0:margin=0:color=black`,
      '-c:v', 'libwebp', '-quality', '82', '-compression_level', '6', atlasTemp,
    ])
    await mkdir(path.dirname(cachedAtlas), { recursive: true })
    await rename(atlasTemp, cachedAtlas)
    await copyFile(cachedAtlas, output)
    return true
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await generatePreviews({ ffmpeg: process.env.FFMPEG ?? 'ffmpeg' })
}
