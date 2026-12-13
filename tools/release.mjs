import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { publishedFiles, staticFiles } from './assets.mjs'
import { readFile } from 'node:fs/promises'
import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'

// Read-only release preflight. It does not call Wrangler, make network
// requests, read credentials, or write manifests/KV data.
assert.ok(process.argv.slice(2).every(arg => arg === '--dry-run'), 'Only --dry-run is supported')
const root = process.cwd()
const issues = []
const warnings = []
const pass = message => console.log(`PASS ${message}`)
const fail = message => issues.push(message)
const stable = value => {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
  return value
}
const blobSha = data => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex')
const readJson = async filename => JSON.parse(await readFile(filename, 'utf8'))

console.log('PIT GUIDE local release preflight (dry-run; read-only)')

let allowlist
try {
  allowlist = await publishedFiles()
} catch (error) {
  fail(`could not read the publication allowlist: ${error.message}`)
}

let manifest
try {
  manifest = await readJson('out/files.json')
  assert.ok(manifest && typeof manifest === 'object' && !Array.isArray(manifest), 'files.json must be an object')
} catch (error) {
  fail(`could not parse files.json: ${error.message}`)
  manifest = {}
}

const keys = Object.keys(manifest).sort()
const expectedKeys = [...(allowlist ?? [])].sort()
if (JSON.stringify(keys) !== JSON.stringify(expectedKeys)) {
  const missing = expectedKeys.filter(key => !keys.includes(key))
  const extra = keys.filter(key => !expectedKeys.includes(key))
  fail(`files.json differs from assets.mjs allowlist; missing=[${missing.join(', ')}], extra=[${extra.join(', ')}]`)
} else pass(`files.json has exactly ${keys.length} allowlisted publication assets`)

const forbiddenPath = /(^|\/)(\.local|\.git|node_modules|secrets?|credentials?|private|manuals?)(\/|$)|\.map$|\.env(?:\.|$)|\.pem$|\.key$/i
for (const key of keys) {
  if (forbiddenPath.test(key) || key.startsWith('/') || key.split('/').includes('..')) fail(`private or unsafe path appears in files.json: ${key}`)
}
if (!keys.some(key => key.endsWith('.map'))) pass('no source maps or private-path patterns are in files.json')

let shared = {}
try { shared = await readJson('cloudflare/shared.json') } catch (error) { fail(`could not parse shared.json: ${error.message}`) }
let chunkSize = 0
try {
  const workerSource = await readFile('cloudflare/worker.mjs', 'utf8')
  const chunkMatch = workerSource.match(/\bconst\s+chunk\s*=\s*(\d+)\s*;?\s*(?:\r?\n|$)/)
  assert.ok(chunkMatch, 'worker chunk size was not found')
  chunkSize = Number(chunkMatch[1])
  assert.ok(Number.isSafeInteger(chunkSize) && chunkSize > 0, 'worker chunk size must be a positive integer')
} catch (error) { fail(`could not determine worker chunk size: ${error.message}`) }

let totalBytes = 0
let totalBlocks = 0
let largestBlock = 0
const blockCounts = new Map()
for (const [key, entry] of Object.entries(manifest)) {
  console.log(`Checking local bytes: ${key}`)
  if (!entry || !Number.isSafeInteger(entry.s) || entry.s <= 0 || !/^[a-f0-9]{40}$/.test(entry.sha ?? '') || !/^(?:text|application|image|model)\//.test(entry.type ?? '') && entry.type !== 'video/mp4') {
    fail(`${key}: malformed size/hash/MIME metadata`)
    continue
  }
  const expectedPrefix = shared[key] === entry.sha ? 'v1/' : `bench-${entry.sha.slice(0, 12)}/`
  if (entry.prefix !== expectedPrefix) fail(`${key}: KV prefix mismatch (expected ${expectedPrefix})`)
  const filename = path.join('out', ...key.split('/'))
  try {
    const data = await readFile(filename)
    if (staticFiles.includes(key) && !data.equals(await readFile('public/' + key))) fail(key + ': output differs from public/ input')
    if (data.length !== entry.s) fail(`${key}: files.json size ${entry.s} differs from out/ size ${data.length}`)
    const actualHash = blobSha(data)
    if (actualHash !== entry.sha) fail(`${key}: files.json Git blob SHA-1 does not match local bytes`)
    const mime = ({ '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.glb': 'model/gltf-binary' })[path.extname(key)]
    if (mime && mime !== entry.type) fail(`${key}: MIME type ${entry.type} differs from assets.mjs type ${mime}`)
    if (/^media\/(off|on)\.mp4$/.test(key) && entry.type !== 'video/mp4') fail(`${key}: MIME type must be video/mp4`)
    if (/\.(?:js|css)$/.test(key) && /sourceMappingURL\s*=/.test(data.toString('utf8'))) fail(`${key}: contains a sourceMappingURL reference`)
    totalBytes += data.length
    const count = chunkSize ? Math.ceil(data.length / chunkSize) : 0
    blockCounts.set(key, count)
    totalBlocks += count
    for (let i = 0; i < count; i++) largestBlock = Math.max(largestBlock, Math.min(chunkSize, data.length - i * chunkSize))
  } catch (error) {
    fail(`${key}: cannot read allowlisted file ${filename}: ${error.message}`)
  }
}

if (keys.length && totalBytes > 0) pass(`asset hashes/sizes verified; ${(totalBytes / 1_000_000).toFixed(2)} MB across ${totalBlocks} projected KV blocks`)
if (chunkSize) {
  pass(`worker chunk is ${chunkSize} bytes; largest projected block is ${largestBlock} bytes`)
  for (const [key, count] of blockCounts) {
    const expected = Math.ceil(manifest[key].s / chunkSize)
    if (count !== expected) fail(`${key}: projected block count mismatch`)
  }
}

// Ensure the generated Worker embeds this exact manifest, without
// executing it or contacting Cloudflare.
try {
  const generatedWorker = await readFile('out/worker.mjs', 'utf8')
  const firstLine = generatedWorker.split(/\r?\n/, 1)[0]
  const embedded = firstLine.match(/^const files = (\{.*\})$/)
  assert.ok(embedded, 'worker.mjs first line does not contain the generated files object')
  const workerFiles = JSON.parse(embedded[1])
  if (JSON.stringify(stable(workerFiles)) !== JSON.stringify(stable(manifest))) fail('worker.mjs embedded file map is stale relative to files.json')
  else pass('worker.mjs embedded file map matches files.json')
  const sourceWorker = await readFile('cloudflare/worker.mjs', 'utf8')
  const separator = generatedWorker.indexOf('\n')
  assert.ok(separator >= 0, 'worker.mjs is missing the generated manifest separator')
  if (generatedWorker.slice(separator + 1) !== sourceWorker) fail('worker.mjs implementation differs from cloudflare/worker.mjs; rebuild before release')
  else pass('worker.mjs implementation matches cloudflare/worker.mjs')
} catch (error) { fail(`could not verify generated Worker bundle: ${error.message}`) }

// Validate chapter metadata and make sure both full videos are present as a
// matched set. ffprobe reads container metadata only; it does not decode or write.
if (keys.includes('media/chapters.json')) {
  let chapters
  try { chapters = await readJson('out/media/chapters.json') } catch (error) { fail(`could not parse media/chapters.json: ${error.message}`) }
  if (chapters) {
    if (!Number.isFinite(chapters.fps) || chapters.fps <= 0 || !Number.isInteger(chapters.width) || !Number.isInteger(chapters.height)) fail('chapters.json has invalid fps or dimensions')
    const phaseCounts = { off: 19, on: 20 }
    for (const phase of ['off', 'on']) {
      const info = chapters.phases?.[phase]
      const fileKey = `media/${phase}.mp4`
      if (!info || info.file !== `${phase}.mp4` || !Array.isArray(info.chapters)) { fail(`${phase}: missing chapter phase or expected media filename`); continue }
      if (!keys.includes(fileKey) || !manifest[fileKey]) fail(`${phase}: video is missing from files.json`)
      if (info.chapters.length !== phaseCounts[phase]) fail(`${phase}: expected ${phaseCounts[phase]} chapters, found ${info.chapters.length}`)
      let cursor = 0
      const ids = new Set()
      for (const [index, chapter] of info.chapters.entries()) {
        if (!chapter.id || !chapter.title || ids.has(chapter.id)) fail(`${phase} chapter ${index + 1}: missing/duplicate id or title`)
        ids.add(chapter.id)
        if (chapter.startFrame !== cursor || !Number.isInteger(chapter.endFrame) || chapter.endFrame <= chapter.startFrame) fail(`${phase}/${chapter.id}: chapter frame ranges are not contiguous and positive`)
        const count = chapter.endFrame - chapter.startFrame
        if (chapter.frameCount !== count || !Number.isFinite(chapter.seconds) || Math.round(chapter.seconds * chapters.fps) !== count) fail(`${phase}/${chapter.id}: frame count and duration disagree`)
        cursor = chapter.endFrame
      }
      if (cursor !== info.frames) fail(`${phase}: chapter ranges end at ${cursor}, phase declares ${info.frames}`)
      if (info.frames && manifest[fileKey]) pass(`${phase}: ${info.chapters.length} chapters map to ${info.frames} frames and ${blockCounts.get(fileKey) ?? 0} KV blocks`)
    }
    if (chapters.width !== 1920 || chapters.height !== 1080) warnings.push(`chapter video resolution is ${chapters.width}x${chapters.height}`)
  }

  for (const phase of ['off', 'on']) {
    const filename = `out/media/${phase}.mp4`
    if (!keys.includes(`media/${phase}.mp4`)) continue
    const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_frames', '-of', 'json', filename], { encoding: 'utf8', windowsHide: true })
    if (probe.error || probe.status !== 0) { fail(`${phase}: ffprobe metadata check failed: ${probe.error?.message ?? probe.stderr.trim()}`); continue }
    try {
      const stream = JSON.parse(probe.stdout).streams?.[0]
      const expectedFrames = chapters?.phases?.[phase]?.frames
      if (!stream || stream.codec_name !== 'h264' || stream.width !== chapters?.width || stream.height !== chapters?.height || stream.nb_frames !== String(expectedFrames)) fail(`${phase}: MP4 stream metadata does not match chapters.json (${probe.stdout.trim()})`)
      else pass(`${phase}: H.264 ${stream.width}x${stream.height}, ${stream.nb_frames} frames (metadata only)`)
    } catch (error) { fail(`${phase}: could not parse ffprobe output: ${error.message}`) }
  }
} else if (keys.includes('media/off.mp4') || keys.includes('media/on.mp4')) {
  fail('a video is allowlisted without media/chapters.json')
} else warnings.push('no staged media chapter index or videos are allowlisted')

// Verify the inputs are tracked and the generated tree stays out of commits.
try {
  const list = execFileSync('git', ['ls-files', '--', 'public', 'out'], { encoding: 'utf8' }).split(/\r?\n/)
  const missing = staticFiles.filter(key => !list.includes('public/' + key))
  if (missing.length) fail('untracked source assets: ' + missing.join(', '))
  if (list.some(file => file.startsWith('out/'))) fail('generated outputs are tracked under out/')
  const ignore = spawnSync('git', ['check-ignore', '--no-index', '--', 'out/'], { encoding: 'utf8', windowsHide: true })
  if (ignore.status !== 0) fail('out/ must be excluded from Git')
  if (!missing.length && ignore.status === 0) pass('public inputs tracked and generated directory ignored')
} catch (error) { warnings.push('could not inspect Git tracking state: ' + error.message) }

for (const warning of warnings) console.log(`WARN ${warning}`)
if (issues.length) {
  for (const issue of issues) console.error(`FAIL ${issue}`)
  console.error(`DRY-RUN BLOCKED: ${issues.length} issue(s); no files or remote services were changed.`)
  process.exitCode = 1
} else console.log(`DRY-RUN READY: ${keys.length} allowlisted assets, ${totalBlocks} KV blocks, ${(totalBytes / 1_000_000).toFixed(2)} MB; no credentials read and no writes performed.`)
