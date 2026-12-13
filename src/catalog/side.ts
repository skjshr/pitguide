import type { Guide, Step } from '../types'
import source from '../../vehicles/daytona-675r-2014/procedures.json'

// Every course references stable step IDs. The same prerequisite may appear
// in several guides, with one source of text and one animation definition.
const steps = new Map<string, Step>()
for (const row of source.steps) {
  const { side, confidence } = row
  if (side !== 'L' && side !== 'R' && side !== 'B' && side !== 'C') throw Error('Invalid side for ' + row.id)
  if (confidence !== 'manual' && confidence !== 'unverified') throw Error('Missing provenance for ' + row.id)
  if (steps.has(row.id)) throw Error('Duplicate step ' + row.id)
  steps.set(row.id, { ...row, side, confidence })
}
function resolve(id: string) {
  const step = steps.get(id)
  if (!step) throw Error('Unknown step ' + id)
  return step
}
export const guides: Guide[] = source.courses.map(({key,name,off,on,benchAfter,highlightGroup}) => ({
  key, name, benchAfter, highlightGroup, off: off.map(resolve), on: on.map(resolve),
}))
const primary = guides.find(guide => guide.key === 'side')
if (!primary) throw Error('Side fairing course missing')
export const side = primary
