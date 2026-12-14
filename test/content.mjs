import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readJson = filename => JSON.parse(readFileSync(path.join(root, filename), 'utf8'))
const vehicle = readJson('vehicles/daytona-675r-2014/vehicle.json')
const {courses: guides, steps} = readJson('vehicles/daytona-675r-2014/procedures.json')
const items = readJson('out/cad/index.json')
const ids = new Set(guides.map(guide => guide.key))

assert.equal(vehicle.id, 'triumph-daytona675r-2014-564948')
assert.equal(vehicle.year, 2014)
assert.equal(vehicle.vin, 564948)
assert.equal(vehicle.trim, '純正公道仕様')
assert.ok(Array.isArray(guides) && guides.length > 0, 'procedure catalog is nonempty')
assert.equal(ids.size, guides.length, 'procedure guide keys are unique')

const records = new Map(steps.map(s => [s.id,s]))
assert.equal(records.size,steps.length,'unique step ids')
const fairings=guides.find(g=>g.key==='side')
const tail=guides.find(g=>g.key==='tail')
const rear=guides.find(guide=>guide.key==='rear')
const chain=guides.find(guide=>guide.key==='chain')
const front=guides.find(guide=>guide.key==='front')
for(const id of [...fairings.off,...fairings.on,...tail.off,...tail.on,...rear.off,...rear.on,...chain.off,...chain.on,...front.off,...front.on]){
  const alert=records.get(id)?.alert
  assert.ok(alert&&alert.length<=12,id+' needs a short first-screen warning')
}
for(const id of ['fairing-stud-off-r','fairing-stud-off-l']){
  const step=records.get(id)
  assert.equal(step.alert,'動きは一例・抵抗で中止',id+' marks the stud animation as illustrative')
  assert.match(step.note,/方向や手の掛け方.*指定していない|方向.*指定がない/,id+' does not assert a removal direction')
  assert.match(step.note,/抵抗.*(止め|引かない)|無理に引かず/,id+' tells the user to stop instead of forcing the stud')
}
const referenced = new Set()
let stepCount = 0
for (const guide of guides) {
  assert.ok(guide.key?.trim() && guide.name?.trim(), 'guide key and name are present')
  for (const phase of ['off','on']) {
    const sequence = guide[phase]
    assert.ok(Array.isArray(sequence) && sequence.length)
    assert.equal(new Set(sequence).size, sequence.length, guide.key + ' duplicate phase entry')
    for (const id of sequence) {
      const step = records.get(id)
      assert.ok(step, 'unknown step ' + id)
      for (const key of ['title','loc','body','ref','note','check','motion','tool','confidence','side']) {
        assert.ok(typeof step[key] === 'string' && step[key].trim(), id + ' missing ' + key)
      }
      referenced.add(id)
      stepCount++
    }
  }
}
assert.equal(referenced.size,records.size,'unreferenced procedure')
for (const [name, relative] of Object.entries(vehicle.assets)) {
  assert.ok(statSync(path.join(root, 'out', relative)).isFile(), `vehicle asset ${name} exists: ${relative}`)
  assert.ok(readFileSync(path.join(root, 'public', relative)).equals(readFileSync(path.join(root, 'out', relative))),
    `rebuild after changing vehicle asset: ${relative}`)
}

let bytes = 0
const partKeys = new Set()
for (const part of items) {
  assert.ok(ids.has(part.g), `CAD group ${part.id} refers to known guide ${part.g}`)
  assert.ok(part.name?.trim() && ['R', 'L', 'B', 'C'].includes(part.side), `CAD part ${part.id} has a name and side`)
  assert.ok(Number.isInteger(part.n) && part.n >= 0 && Number.isInteger(part.t) && part.t >= 0,
    `CAD part ${part.id} has valid mesh ranges`)
  const key = `${part.id}:${part.side}`
  assert.ok(!partKeys.has(key), `CAD part key is unique: ${key}`)
  partKeys.add(key)
  bytes += (part.n + part.t) * 6
}
assert.ok(items.length > 0, 'CAD part index is nonempty')
assert.equal(readFileSync(path.join(root, 'out/cad/body.bin')).length, bytes,
  'packed CAD mesh size matches its index')

console.log('PASS', stepCount, 'procedure steps,', guides.length, 'guides,', items.length, 'CAD parts')
