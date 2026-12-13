import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = process.cwd()
const temp = path.join(root, '.local/qa/mask-pair')
await mkdir(temp, { recursive: true })
const bundle = path.join(temp, 'mask.mjs')
await build({
  stdin: {
    resolveDir: root,
    sourcefile: 'mask-pair-entry.ts',
    contents: "export {mask} from './src/mask.ts'"
  },
  outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent'
})
const { mask } = await import(pathToFileURL(bundle).href + '?v=' + Date.now())

const baseline = [mask(1), mask(-1)]
const cache = new Map()
const reused = [mask(1, cache), mask(-1, cache)]
assert.ok(cache.size>0,'the right mask must provide reusable surface patterns')

function bufferEqual(a, b) {
  return a.constructor === b.constructor && a.byteLength === b.byteLength &&
    Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength))
}

function materialPattern(group) {
  const ids = new Map()
  return group.children.map(mesh => {
    const material = mesh.material
    assert.ok(material?.isMaterial, `${mesh.name}: expected one material`)
    if (!ids.has(material.uuid)) ids.set(material.uuid, ids.size)
    return ids.get(material.uuid)
  })
}

for (let side = 0; side < 2; side++) {
  const expected = baseline[side], actual = reused[side]
  assert.equal(actual.name, expected.name, `side ${side}: group name`)
  assert.deepEqual(materialPattern(actual), materialPattern(expected), `side ${side}: material IDs/sharing`)
  assert.equal(actual.children.length, expected.children.length, `side ${side}: child count`)

  for (let i = 0; i < expected.children.length; i++) {
    const a = expected.children[i], b = actual.children[i]
    const label = `side ${side} child ${i} (${a.name})`
    assert.equal(b.type, a.type, `${label}: object type`)
    assert.equal(b.name, a.name, `${label}: child name/order`)
    assert.deepEqual(b.position.toArray(), a.position.toArray(), `${label}: position`)
    assert.deepEqual(b.rotation.toArray(), a.rotation.toArray(), `${label}: rotation`)
    assert.deepEqual(b.scale.toArray(), a.scale.toArray(), `${label}: scale`)

    const ga = a.geometry, gb = b.geometry
    assert.deepEqual(Object.keys(gb.attributes).sort(), Object.keys(ga.attributes).sort(), `${label}: attribute keys`)
    for (const key of Object.keys(ga.attributes)) {
      const aa = ga.getAttribute(key), ab = gb.getAttribute(key)
      assert.equal(ab.itemSize, aa.itemSize, `${label}: ${key} itemSize`)
      assert.equal(ab.normalized, aa.normalized, `${label}: ${key} normalized`)
      assert.ok(bufferEqual(ab.array, aa.array), `${label}: ${key} values`)
    }
    assert.equal(!!gb.index, !!ga.index, `${label}: index presence`)
    if (ga.index) assert.ok(bufferEqual(gb.index.array, ga.index.array), `${label}: index values`)
    assert.deepEqual(gb.groups, ga.groups, `${label}: geometry groups`)
    assert.deepEqual(gb.drawRange, ga.drawRange, `${label}: draw range`)

    const ma = a.material, mb = b.material
    assert.equal(mb.type, ma.type, `${label}: material type`)
    assert.equal(mb.name, ma.name, `${label}: material name`)
    assert.equal(mb.side, ma.side, `${label}: material side`)
    assert.equal(mb.color?.getHex(), ma.color?.getHex(), `${label}: material color`)
    for (const key of ['roughness','metalness','transparent','opacity','depthWrite','vertexColors','transmission','ior','envMapIntensity']) {
      assert.equal(mb[key], ma[key], `${label}: material ${key}`)
    }
  }
}

console.log('PASS cached and independent mask pairs match: names, transforms, materials, attributes, normals, and indices')
