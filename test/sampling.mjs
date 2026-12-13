import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import esbuild from 'esbuild'
import { chromium } from 'playwright'

// QA-only paired capture. This script intentionally does not write bundles to
// disk: both variants are built in memory and differ only in drawingScale().
// Run separately from other GPU jobs.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(project, process.env.PITGUIDE_SAMPLING_OUT ?? '.local/qa/sampling')
const url = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'sampling URL must use the local preview')
assert.equal(url.pathname, '/triumph/daytona-675r/2014/')
const oldFunction = 'export function drawingScale(width:number,height:number,samples:number,moving=false){\n const native=window.devicePixelRatio||1\n return Math.min(native,1.8)\n}'
let legacyReplacements = 0
const legacyPlugin = {
  name: 'qa-legacy-drawing-scale-in-memory',
  setup(build) {
    build.onLoad({ filter: /[\\/]rendering\.ts$/ }, async args => {
      let source = await readFile(args.path, 'utf8')
      const before = source
      source = source.replace(/export function drawingScale\(width:number,height:number,samples:number,moving=false\)\{[\s\S]*?\n\}/, oldFunction)
      if (source !== before) legacyReplacements++
      return { contents: source, loader: 'ts', resolveDir: path.dirname(args.path) }
    })
  },
}

const buildOptions = {
  absWorkingDir: project,
  entryPoints: ['src/bench.ts'],
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  target: 'es2020',
  platform: 'browser',
  logLevel: 'silent',
}
const [currentBuild, legacyBuild] = await Promise.all([
  esbuild.build(buildOptions),
  esbuild.build({ ...buildOptions, plugins: [legacyPlugin] }),
])
assert.equal(legacyReplacements, 1, 'legacy QA bundle must replace drawingScale() exactly once')
const bundles = {
  current: currentBuild.outputFiles[0].text,
  legacy: legacyBuild.outputFiles[0].text,
}
assert.ok(bundles.current.length > 100_000 && bundles.legacy.length > 100_000, 'both in-memory bundles must be complete')
assert.notEqual(bundles.current, bundles.legacy, 'sampling functions must produce distinct QA bundles')

await mkdir(path.join(out, 'legacy'), { recursive: true })
await mkdir(path.join(out, 'current'), { recursive: true })
const browser = await chromium.launch({ channel: 'chromium', headless: true })
const captures = []
try {
  // Identical CSS viewport for both DPRs keeps camera framing and application
  // layout fixed while testing the real browser DPR values 1 and 3.
  for (const dpr of [1, 3]) {
    for (const variant of ['legacy', 'current']) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: dpr,
        serviceWorkers: 'block',
        colorScheme: 'light',
        reducedMotion: 'reduce',
      })
      const page = await context.newPage()
      page.setDefaultTimeout(30_000)
      let servedBundle = false
      await page.route(requestUrl => new URL(requestUrl).pathname.endsWith('/bench.js'), async route => {
        servedBundle = true
        await route.fulfill({
          status: 200,
          contentType: 'text/javascript; charset=utf-8',
          body: bundles[variant],
        })
      })
      await page.goto(url.href, { waitUntil: 'networkidle' })
      await page.locator('#loading').waitFor({ state: 'hidden' })
      const start = page.locator('[data-action="start"]')
      await start.waitFor({ state: 'visible' })
      await start.click()
      await page.locator('#gl').waitFor({ state: 'visible' })
      await page.waitForFunction(() => {
        const canvas = document.querySelector('#gl')
        return canvas instanceof HTMLCanvasElement && canvas.width > 0 && canvas.height > 0 && canvas.clientWidth > 0
      })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.ok(servedBundle, `${variant} DPR ${dpr}: page must use its QA-only in-memory bundle`)

      const metrics = await page.locator('#gl').evaluate(canvas => {
        const rect = canvas.getBoundingClientRect()
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
        return {
          devicePixelRatio: window.devicePixelRatio,
          cssViewport: { width: window.innerWidth, height: window.innerHeight },
          cssCanvas: { width: rect.width, height: rect.height },
          canvasBuffer: { width: canvas.width, height: canvas.height },
          glDrawingBuffer: gl ? { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight } : null,
          measuredScale: { x: gl ? gl.drawingBufferWidth / rect.width : null,
            y: gl ? gl.drawingBufferHeight / rect.height : null },
          samples: gl ? gl.getParameter(gl.SAMPLES) : null,
        }
      })
      assert.equal(metrics.devicePixelRatio, dpr, 'browser must report requested DPR')
      const expectedScale = variant === 'legacy' ? Math.min(dpr, 1.8) : dpr
      assert.ok(metrics.measuredScale.x >= expectedScale - .01, 'WebGL dropped below target sampling density')
      if (variant === 'current') assert.ok(metrics.measuredScale.x > Math.min(dpr, 1.8))
      const variantDir = path.join(out, variant)
      for (const view of ['seat', 'fairing']) {
        if (view === 'fairing') {
          await page.locator('[data-action="steps"]').click()
          await page.locator('[data-action="jump"][data-value="10"]').click()
          await page.locator('.text h2').filter({ hasText: '右カウル' }).waitFor()
        }
        const name = `sampling-${view}-dpr${dpr}`
        const domPath = path.join(variantDir, `${name}-dom-390.png`)
        const canvasPath = path.join(variantDir, `${name}-canvas-390.png`)
        await page.screenshot({ path: domPath, fullPage: true })
        // A locator screenshot includes painted siblings. Hide the HUD without
        // affecting layout so its razor-sharp text never enters the measurement.
        await page.locator('#gl').screenshot({
          path: canvasPath, animations: 'disabled',
          style: '#stage > :not(#gl), #stage > :not(#gl) * { visibility: hidden !important }',
        })
        captures.push({ variant, dpr, view, metrics, dom: path.relative(project, domPath), canvas: path.relative(project, canvasPath) })
      }
      await context.close()
    }
  }
} finally {
  await browser.close()
}

const report = {
  purpose: 'Compare only the sampling scale used by drawingScale() at browser DPR 1 and 3.',
  conditions: { cssViewport: [390, 844], route: url.href,
    legacy: 'QA-only replacement: Math.min(window.devicePixelRatio || 1, 1.8)',
    current: 'unchanged src/rendering.ts drawingScale()',
    shared: ['same esbuild source entry and options', 'same WebGL scene and materials', 'same page URL and step sequence',
      'same CSS viewport, color scheme and reduced-motion setting', 'separate fresh browser context for every capture'] },
  captures,
  limitations: ['The legacy result is an isolated drawingScale replacement, not a historical full application build.',
    'Playwright/Chromium and driver implementation can affect GPU sampling; the test records actual canvas drawing-buffer scale.',
    'Review matched canvas-only PNGs alongside DOM PNGs; screenshots from distinct DPRs have different raster dimensions.'],
}
await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8')
process.stdout.write(`Captured ${captures.length} matched previews under ${path.relative(project, out)}\n`)
