// Re-create the small 3D locator thumbnail from the normal local asset build.
// The output is review-only until someone manually adopts it into public/.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const url = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'locator generation requires a local preview URL')
assert.ok(url.pathname.endsWith('/'), 'PITGUIDE_URL must end at the vehicle directory')

const outputArg = process.argv.findIndex(arg => arg === '--out')
if (outputArg >= 0) assert.ok(process.argv[outputArg + 1], '--out requires a path')
const output = path.resolve(project, outputArg >= 0 ? process.argv[outputArg + 1] : '.local/locator.webp')
const local = path.resolve(project, '.local')
const outputRelative = path.relative(local, output)
assert.ok(outputRelative && !outputRelative.startsWith('..') && !path.isAbsolute(outputRelative), 'output must stay under .local/')

const stageBundle = await build({
  stdin: {
    contents: "import { studio } from './src/stage.ts'; export { studio }",
    resolveDir: project,
    sourcefile: 'locator-stage.ts',
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  globalName: 'LocatorStage',
  logLevel: 'silent',
})

const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 576, height: 332 }, deviceScaleFactor: 1 })
  page.setDefaultTimeout(120_000)
  await page.goto(new URL('garage.html', url).href, { waitUntil: 'domcontentloaded' })
  await page.setContent('<!doctype html><meta charset="utf-8"><canvas id="gl"></canvas><canvas id="ink"></canvas>')
  await page.evaluate(pathname => history.replaceState(null, '', pathname), url.pathname)
  await page.addScriptTag({ content: stageBundle.outputFiles[0].text })

  const encoded = await page.evaluate(async () => {
    const gl = document.querySelector('#gl')
    const ink = document.querySelector('#ink')
    const stage = await window.LocatorStage.studio(gl, ink, () => {}, () => {})
    stage.resize(576, 332, 1)
    stage.test({ center: [670, 381, 0], dir: [0, 0, 1], span: 1450 })
    const reduced = document.createElement('canvas')
    reduced.width = 288
    reduced.height = 166
    reduced.getContext('2d').drawImage(gl, 0, 0, 288, 166)
    return reduced.toDataURL('image/webp', .94)
  })
  assert.match(encoded, /^data:image\/webp;base64,/, 'stage must return WebP data')
  const bytes = Buffer.from(encoded.slice(encoded.indexOf(',') + 1), 'base64')
  assert.ok(bytes.length > 1000, 'locator thumbnail is unexpectedly small')
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
  await mkdir(path.dirname(output), { recursive: true })
  await writeFile(output, bytes)
  console.log(`Saved ${path.relative(project, output)} (${bytes.length} bytes, 288x166 WebP q=.94)`)
} finally {
  await browser.close()
}
