import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const read = path => JSON.parse(readFileSync('out/' + path, 'utf8'))
const guides = read('parts.json')
const items = read('cad/index.json')
const ids = new Set(guides.map(g => g.key))
assert.equal(ids.size, guides.length)
const figures = new Set()
let count = 0
for (const guide of guides) {
  figures.add(guide.img)
  for (const phase of ['off', 'on']) {
    assert.ok(guide[phase].length)
    for (const step of guide[phase]) {
      for (const key of ['img', 'title', 'loc', 'body', 'ref', 'check']) {
        assert.ok(step[key]?.trim(), guide.key + '/' + phase + ' missing ' + key)
      }
      figures.add(step.img)
      count++
    }
  }
}
let bytes = 0
for (const part of items) {
  assert.ok(ids.has(part.g), part.g)
  figures.add(part.img + '.png')
  bytes += (part.n + part.t) * 6
}
assert.equal(readFileSync('out/cad/body.bin').length, bytes)
assert.deepEqual(figures, new Set(readdirSync('out/fig')))
console.log('PASS', count, 'steps,', figures.size, 'figures,', items.length, 'groups')
