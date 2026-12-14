import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const path = new URL('../vehicles/daytona-675r-2014/procedures.json', import.meta.url)
const procedures = JSON.parse(await readFile(path, 'utf8'))
const byId = new Map(procedures.steps.map(step => [step.id, step]))
const required = id => {
  const step = byId.get(id)
  assert.ok(step, `missing procedure step: ${id}`)
  return step
}

const indicatorOff = required('indicator-off-indy')
const indicatorOn = required('indicator-on-indy')
for (const step of [indicatorOff, indicatorOn]) {
  const text = `${step.body} ${step.note}`
  assert.doesNotMatch(text, /配線を穴から抜く|配線を元の穴に通す/,
    `${step.id}: Daytona wire-hole routing must not be stated as fact`)
  assert.match(text, /図.{0,12}(穴|通し方).{0,8}推定/,
    `${step.id}: diagram routing must be marked as an estimate`)
  assert.match(text, /引っ掛かり|抵抗/,
    `${step.id}: snag or resistance must stop the operation`)
}
assert.match(indicatorOff.body, /通り道と接続位置を記録/)
assert.match(indicatorOff.body, /左は.*レギュレーター.*ステー.*共締め/)
assert.match(indicatorOff.body, /重ね順を撮影/)
assert.match(indicatorOff.note, /本体の取付ねじは緩めない/)
assert.match(indicatorOn.body, /記録した経路/)
assert.match(indicatorOn.body, /左は.*レギュレーター.*ステー.*共締め/)
assert.equal(indicatorOn.torque, '3 N·m')

const tailOff = required('tail-off-tail-05')
const tailOn = required('tail-on-tail-05')
const combined = procedures.courses.find(course => course.key === 'all')
for (const [phase,step] of [['off',tailOff], ['on',tailOn]]) {
  const text = `${step.body} ${step.note}`
  assert.ok(combined[phase].includes(step.id), 'combined guide shares the VIN-specific tail step')
  assert.match(text, /VIN 601623以降/, `${step.id}: use the VIN threshold, not a suffix`)
  assert.doesNotMatch(text, /VIN末尾601623/)
}
assert.match(tailOff.body, /現車で有無/)
assert.match(tailOn.note, /装着されている場合のみ/)
assert.equal(tailOn.torque, '3 N·m')

console.log('PASS indicator routing uncertainty, stop conditions, shared bracket, and VIN 601623 wording')
