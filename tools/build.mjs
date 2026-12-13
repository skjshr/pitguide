import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'
import { publishedFiles, staticFiles } from './assets.mjs'
import { writeOfflineWorker } from './offline.mjs'
import { generatePreviews } from './previews.mjs'

const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream', '.zip': 'application/zip', '.mp4': 'video/mp4',
}
const keys = await publishedFiles()
await mkdir('out/cad', { recursive: true })
await Promise.all([
  build({
    entryPoints: ['src/bench.ts', 'src/diagram.ts'], outdir: 'out', bundle: true,
    format: 'iife', target: 'es2020', minify: true, legalComments: 'inline',
  }),
  ...staticFiles.map(file => copyFile('public/' + file, 'out/' + file)),
])
const hasPreview = await generatePreviews()
await writeOfflineWorker(hasPreview)

// Keep the Git blob hash used by the existing immutable KV keys.
const shared = JSON.parse(await readFile('cloudflare/shared.json', 'utf8'))
const files = {}
for (const file of keys) {
  const data = await readFile('out/' + file)
  const type = mime[path.extname(file)]
  if (!type || !data.length) throw new Error('Invalid published file: ' + file)
  const sha = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex')
  files[file] = { s: data.length, sha, type, prefix: sha === shared[file] ? 'v1/' : 'bench-' + sha.slice(0, 12) + '/' }
}
const worker = await readFile('cloudflare/worker.mjs', 'utf8')
await writeFile('out/worker.mjs', 'const files = ' + JSON.stringify(files) + '\n' + worker)
await writeFile('out/files.json', JSON.stringify(files, null, 2) + '\n')
console.log('Built ' + keys.length + ' publication assets and local Worker in out/')
