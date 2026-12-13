import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const procedureFile = path.join(projectRoot, 'vehicles', 'daytona-675r-2014', 'procedures.json')

/**
 * Validate a rendered guide's chapter index and media pair against its
 * procedure definition. This function is read-only and returns the parsed
 * chapters.json object when every declared chapter and file is consistent.
 */
export async function guideMedia(key, dir = 'render/guides') {
  if (typeof key !== 'string' || !/^[a-z][a-z0-9-]*$/.test(key)) {
    throw new Error(`Invalid guide key: ${String(key)}`)
  }

  const procedures = JSON.parse(await readFile(procedureFile, 'utf8'))
  const course = procedures.courses.find(row => row.key === key)
  if (!course) throw new Error(`Unknown guide key: ${key}`)

  const guideDir = path.resolve(dir, key)
  const indexPath = path.join(guideDir, 'chapters.json')
  let index
  try {
    index = JSON.parse(await readFile(indexPath, 'utf8'))
  } catch (error) {
    throw new Error(`${key}: cannot read ${indexPath}: ${error instanceof Error ? error.message : error}`)
  }

  if (index.guide !== key) throw new Error(`${key}: chapters.json guide is ${JSON.stringify(index.guide)}`)
  if (!Number.isInteger(index.fps) || index.fps < 1 || index.fps > 120) {
    throw new Error(`${key}: invalid declared fps ${JSON.stringify(index.fps)}`)
  }
  if (!Number.isInteger(index.width) || index.width < 2 || index.width % 2 ||
      !Number.isInteger(index.height) || index.height < 2 || index.height % 2) {
    throw new Error(`${key}: invalid declared dimensions ${index.width}x${index.height}`)
  }
  if (!index.phases || typeof index.phases !== 'object') throw new Error(`${key}: missing phases`)

  const titles = new Map(procedures.steps.map(step => [step.id, step.title]))
  for (const phase of ['off', 'on']) {
    const expectedIds = course[phase]
    const data = index.phases[phase]
    if (!Array.isArray(expectedIds) || !data || !Array.isArray(data.chapters)) {
      throw new Error(`${key}/${phase}: missing procedure or chapter list`)
    }
    if (data.file !== `${phase}.mp4`) {
      throw new Error(`${key}/${phase}: expected ${phase}.mp4, got ${JSON.stringify(data.file)}`)
    }
    if (data.chapters.length !== expectedIds.length) {
      throw new Error(`${key}/${phase}: expected ${expectedIds.length} chapters, found ${data.chapters.length}`)
    }

    let nextFrame = 0
    for (let i = 0; i < expectedIds.length; i++) {
      const chapter = data.chapters[i]
      const id = expectedIds[i]
      const title = titles.get(id)
      if (!title) throw new Error(`${key}/${phase}[${i}]: procedure step ${id} has no title`)
      if (chapter.id !== id) {
        throw new Error(`${key}/${phase}[${i}]: expected step ${id}, found ${JSON.stringify(chapter.id)}`)
      }
      if (chapter.title !== title) {
        throw new Error(`${key}/${phase}/${id}: title mismatch (${JSON.stringify(chapter.title)} != ${JSON.stringify(title)})`)
      }
      if (!Number.isFinite(chapter.seconds) || chapter.seconds <= 0 ||
          !Number.isInteger(chapter.startFrame) || !Number.isInteger(chapter.endFrame) ||
          !Number.isInteger(chapter.frameCount) || chapter.frameCount <= 0) {
        throw new Error(`${key}/${phase}/${id}: invalid declared duration or frame range`)
      }
      if (chapter.startFrame !== nextFrame) {
        throw new Error(`${key}/${phase}/${id}: frame gap/overlap at ${chapter.startFrame}; expected ${nextFrame}`)
      }
      if (chapter.endFrame - chapter.startFrame !== chapter.frameCount) {
        throw new Error(`${key}/${phase}/${id}: frameCount does not match [startFrame,endFrame)`)
      }
      const declaredFrames = chapter.seconds * index.fps
      // chapters.json stores seconds rounded to hundredths; permit the
      // resulting half-frame rounding error, but reject a real length drift.
      if (Math.abs(declaredFrames - chapter.frameCount) > 0.500001) {
        throw new Error(`${key}/${phase}/${id}: ${chapter.seconds}s at ${index.fps}fps declares ${declaredFrames} frames, found ${chapter.frameCount}`)
      }
      nextFrame = chapter.endFrame
    }

    if (!Number.isInteger(data.frames) || data.frames !== nextFrame) {
      throw new Error(`${key}/${phase}: declared phase length ${JSON.stringify(data.frames)} does not match ${nextFrame} chapter frames`)
    }

    const mediaPath = path.join(guideDir, data.file)
    let mediaStat
    try {
      mediaStat = await stat(mediaPath)
    } catch (error) {
      throw new Error(`${key}/${phase}: missing ${mediaPath}: ${error instanceof Error ? error.message : error}`)
    }
    if (!mediaStat.isFile() || mediaStat.size <= 0) {
      throw new Error(`${key}/${phase}: ${mediaPath} is not a non-empty file`)
    }
  }

  return index
}
