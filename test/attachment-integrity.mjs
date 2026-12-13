import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

// The preview app is not used as the test harness: load a tiny static page at
// the same local origin, then assemble the real model directly without a
// WebGLRenderer. This keeps the check GPU-free and leaves product files alone.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const base = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/', 'http://127.0.0.1:8000/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'attachment test requires a local preview origin')
assert.ok(base.pathname.endsWith('/'), 'PITGUIDE_URL must be a directory URL ending in /')

const source = `
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { assemble } from './src/model.ts'

function signature(root) {
  let nodes = 0, meshes = 0, vertices = 0, indices = 0
  root.traverse(object => {
    nodes++
    if (!object.isMesh) return
    meshes++
    const position = object.geometry?.attributes?.position
    vertices += position?.count ?? 0
    indices += object.geometry?.index?.count ?? 0
  })
  const bounds = new T.Box3().setFromObject(root)
  const size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3())
  return { name: root.name, type: root.type, nodes, meshes, vertices, indices,
    matrix: root.matrixWorld.elements, bounds: { min: bounds.min.toArray(), max: bounds.max.toArray(),
      size: size.toArray(), center: center.toArray() } }
}

export async function inspect() {
  const response = await fetch('cad/detail.glb')
  if (!response.ok) throw new Error('detail.glb fetch failed: ' + response.status)
  const reference = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '')
  reference.scene.scale.setScalar(1000)
  reference.scene.updateMatrixWorld(true)
  const expected = reference.scene.children.map(signature)

  const scene = new T.Scene()
  const model = await assemble(scene, true)
  scene.updateMatrixWorld(true)
  const actual = []
  for (const piece of model.pieces) piece.mesh.traverse(object => actual.push(signature(object)))

  const used = new Set()
  const missing = [], outOfEnvelope = []
  const maxMatrixError = expected.map(want => {
    let best = -1, bestError = Infinity
    for (let i=0; i<actual.length; i++) {
      if (used.has(i)) continue
      const got = actual[i]
      if (want.name !== got.name || want.type !== got.type ||
          want.nodes !== got.nodes || want.meshes !== got.meshes ||
          want.vertices !== got.vertices || want.indices !== got.indices) continue
      const error = Math.max(...want.matrix.map((v,j) => Math.abs(v-got.matrix[j])))
      if (error < bestError) { best=i; bestError=error }
    }
    if (best < 0) { missing.push(want.name || '(unnamed)'); return null }
    used.add(best)
    const got = actual[best], { size, center } = got.bounds
    // This is an internal model-scale envelope, not an OEM dimension or
    // tolerance. The assembled wheelbase is about 1.375 m; a single detail
    // child over 3 m, or centered over 5 m from the rear-axle origin, points
    // to a unit/transform regression such as an unscaled annulus radius.
    if (Math.max(...size) > 3000 || Math.hypot(...center) > 5000)
      outOfEnvelope.push({ name: got.name || '(unnamed)', size, center })
    return bestError
  })
  return { expectedCount: expected.length, expectedMeshes: expected.reduce((n,x)=>n+x.meshes,0),
    matched: used.size, missing, outOfEnvelope,
    maxMatrixError: Math.max(0,...maxMatrixError.filter(Number.isFinite)) }
}
`

const bundle = await build({
  stdin: { contents: source, resolveDir: project, sourcefile: 'attachment-integrity.ts', loader: 'ts' },
  bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2020',
  globalName: 'AttachmentIntegrity', logLevel: 'silent',
})

const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(120_000)
  const staticPage = new URL('garage.html', base)
  await page.goto(staticPage.href, { waitUntil: 'domcontentloaded' })
  await page.setContent('<!doctype html><meta charset="utf-8"><title>Attachment check</title>')
  await page.evaluate(pathname => history.replaceState(null, '', pathname), base.pathname)
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(() => window.AttachmentIntegrity.inspect())

  assert.ok(result.expectedCount > 0, 'detail.glb must have root child nodes')
  assert.ok(result.expectedMeshes > 0, 'detail.glb must contain renderable meshes')
  assert.deepEqual(result.missing, [], `unattached or altered detail.glb children: ${result.missing.join(', ')}`)
  assert.equal(result.matched, result.expectedCount, 'every detail.glb root child must appear under an assembled piece')
  assert.ok(result.maxMatrixError < 1e-3, `detail child world matrix changed by ${result.maxMatrixError}`)
  assert.deepEqual(result.outOfEnvelope, [], `detail child bounds exceed the model-scale envelope: ${JSON.stringify(result.outOfEnvelope)}`)
  console.log(`PASS detail.glb attachment: ${result.matched}/${result.expectedCount} root children, ${result.expectedMeshes} meshes, max world-matrix error ${result.maxMatrixError}`)
} finally {
  await browser.close()
}
