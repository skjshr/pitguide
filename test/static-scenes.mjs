import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {checkStaticScenes} from '../tools/static-scenes.mjs'

const {assets}=JSON.parse(await readFile('vehicles/daytona-675r-2014/vehicle.json','utf8'))
const files=await Promise.all([assets.panels,assets.detail].map(f=>readFile('public/'+f)))
assert.equal(await checkStaticScenes(files),true,'expected exact match with Three for both workshop GLBs')
// Replacing an existing key retains the binary chunk offset. A future asset
// with an unsupported top-level feature must select the general loader.
const changed=Buffer.from(files[0])
const i=changed.indexOf('"meshes"')
assert.ok(i>0)
changed.write('"images"',i)
assert.equal(await checkStaticScenes([files[1],changed]),false)
const nested=Buffer.from(files[1])
const j=nested.indexOf('"indices"')
assert.ok(j>0)
nested.write('"targets"',j)
assert.equal(await checkStaticScenes([nested]),false)
console.log('PASS GLB hierarchy, transforms, materials, bounds, attributes and fallback')
