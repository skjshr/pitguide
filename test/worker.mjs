import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync as read } from 'node:fs'
import worker from '../out/worker.mjs'

const chunk = 690000
const prefix = '/triumph/daytona-675r/2014/'
const source = read('cloudflare/worker.mjs', 'utf8')

async function testSmallStreamingUnit() {
  const bytes = Buffer.alloc(chunk + 19)
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251
  const manifest = {
    'media/test.mp4': { s: bytes.length, sha: 'unit', type: 'video/mp4', prefix: 'unit/' },
  }
  const moduleText = `const files = ${JSON.stringify(manifest)};\n${source}`
  const runtime = await import(`data:text/javascript;base64,${Buffer.from(moduleText).toString('base64')}`)
  const unitWorker = runtime.default
  const makeEnv = (missing = new Set()) => {
    let active = 0
    let maxActive = 0
    let calls = 0
    return {
      stats: () => ({ active, maxActive, calls }),
      ASSETS: {
        async get(key) {
          calls++
          active++
          maxActive = Math.max(active, maxActive)
          try {
            await Promise.resolve()
            const index = Number(key.split('~')[1] ?? 0)
            if (missing.has(index)) return null
            const start = index * chunk
            const end = Math.min(bytes.length, start + chunk)
            return bytes.buffer.slice(bytes.byteOffset + start, bytes.byteOffset + end)
          } finally {
            active--
          }
        },
      },
    }
  }
  const get = (env, range, method = 'GET') => unitWorker.fetch(
    new Request('https://pitguide.skjshr.com' + prefix + 'media/test.mp4', {
      method,
      headers: range ? { Range: range } : {},
    }), env,
  )

  const env = makeEnv()
  const response = await get(env)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-length'), String(bytes.length))
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(bytes))
  assert.equal(env.stats().maxActive, 1, 'asset chunks must be read sequentially')
  assert.equal(env.stats().calls, 2)

  const rangedEnv = makeEnv()
  const ranged = await get(rangedEnv, `bytes=${chunk - 3}-${chunk + 4}`)
  assert.equal(ranged.status, 206)
  assert.equal(ranged.headers.get('content-range'), `bytes ${chunk - 3}-${chunk + 4}/${bytes.length}`)
  assert.ok(Buffer.from(await ranged.arrayBuffer()).equals(bytes.subarray(chunk - 3, chunk + 5)))
  assert.equal(rangedEnv.stats().maxActive, 1)

  const headEnv = makeEnv()
  const head = await get(headEnv, undefined, 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-length'), String(bytes.length))
  assert.equal(headEnv.stats().calls, 0, 'HEAD must not fetch asset chunks')

  const missingFirst = await get(makeEnv(new Set([0])))
  assert.equal(missingFirst.status, 503, 'a missing initial asset chunk must retain the 503 response')
  const missingLater = await get(makeEnv(new Set([1])))
  assert.equal(missingLater.status, 200)
  const reader = missingLater.body.getReader()
  const first = await reader.read()
  assert.equal(first.value.byteLength, chunk)
  await assert.rejects(() => reader.read(), /missing or incomplete/,
    'a missing later chunk must fail the stream instead of buffering the full file')

  console.log('PASS: small streaming unit, range, HEAD, sequential chunks, and missing chunks')
}

async function testParallelStaticUnit() {
  const bytes = Buffer.alloc(chunk * 7 + 19)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7) % 251
  const manifest = {
    'cad/test.glb': { s: bytes.length, sha: 'static-unit', type: 'model/gltf-binary', prefix: 'unit/' },
  }
  const moduleText = `const files = ${JSON.stringify(manifest)};\n${source}`
  const runtime = await import(`data:text/javascript;base64,${Buffer.from(moduleText).toString('base64')}`)
  const unitWorker = runtime.default
  const makeEnv = (missing = new Set()) => {
    let active = 0
    let maxActive = 0
    let calls = 0
    return {
      stats: () => ({ active, maxActive, calls }),
      ASSETS: {
        async get(key) {
          calls++
          active++
          maxActive = Math.max(maxActive, active)
          try {
            await new Promise(resolve => setTimeout(resolve, 8))
            const index = Number(key.split('~')[1] ?? 0)
            if (missing.has(index)) return null
            const start = index * chunk
            const end = Math.min(bytes.length, start + chunk)
            return bytes.buffer.slice(bytes.byteOffset + start, bytes.byteOffset + end)
          } finally {
            active--
          }
        },
      },
    }
  }
  const get = (env, range, method = 'GET') => unitWorker.fetch(
    new Request('https://pitguide.skjshr.com' + prefix + 'cad/test.glb', {
      method,
      headers: range ? { Range: range } : {},
    }), env,
  )

  const env = makeEnv()
  const response = await get(env)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-length'), String(bytes.length))
  const reader = response.body.getReader()
  const first = await reader.read()
  assert.equal(first.value.byteLength, chunk)
  assert.equal(env.stats().calls, 3, 'static response should prefetch only its first three chunks')
  assert.equal(env.stats().maxActive, 3, 'static chunk reads should use three concurrent KV reads')
  const received = [Buffer.from(first.value)]
  while (true) {
    const item = await reader.read()
    if (item.done) break
    received.push(Buffer.from(item.value))
  }
  assert.ok(Buffer.concat(received).equals(bytes), 'parallel static chunks must stream in order without gaps')
  assert.equal(env.stats().maxActive, 3, 'static chunk concurrency must never exceed three')

  const rangedEnv = makeEnv()
  const rangeStart = chunk - 3
  const rangeEnd = chunk * 5 + 4
  const ranged = await get(rangedEnv, `bytes=${rangeStart}-${rangeEnd}`)
  assert.equal(ranged.status, 206)
  assert.equal(ranged.headers.get('content-range'), `bytes ${rangeStart}-${rangeEnd}/${bytes.length}`)
  assert.ok(Buffer.from(await ranged.arrayBuffer()).equals(bytes.subarray(rangeStart, rangeEnd + 1)))
  assert.ok(rangedEnv.stats().maxActive <= 3)

  const missingInitialEnv = makeEnv(new Set([1]))
  const missingInitial = await get(missingInitialEnv)
  assert.equal(missingInitial.status, 503, 'a missing chunk in the initial static window must retain the 503 response')

  const missingLaterEnv = makeEnv(new Set([4]))
  const missingLater = await get(missingLaterEnv)
  assert.equal(missingLater.status, 200)
  const laterReader = missingLater.body.getReader()
  const prefixParts = []
  await assert.rejects(async () => {
    while (true) {
      const item = await laterReader.read()
      if (item.done) break
      prefixParts.push(Buffer.from(item.value))
    }
  }, /missing or incomplete/, 'a later missing static chunk must terminate the stream')
  assert.ok(Buffer.concat(prefixParts).equals(bytes.subarray(0, chunk * 3)),
    'on later failure, only already-complete ordered chunks may be emitted')
  assert.ok(missingLaterEnv.stats().maxActive <= 3)

  const headEnv = makeEnv()
  const head = await get(headEnv, undefined, 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-length'), String(bytes.length))
  assert.equal(headEnv.stats().calls, 0, 'HEAD must not fetch static asset chunks')

  console.log('PASS: non-video static assets prefetch at most three chunks in parallel, preserve order/ranges, and fail safely')
}

async function testGuideHints() {
  const assets = ['body.bin','chassis.bin','fairing.glb','detail.glb'].map(name => 'cad/'+name+'.0123456789abcdef.gz')
  const requests = ['index.html','studio-ABCD1234.js','media/open-off.webp',...assets]
  const files = Object.fromEntries(requests.map(file => [file, { s: 1, sha: 'test', type: 'text/html' }]))
  const text = 'const files = '+JSON.stringify(files)+';\n'+source.replace("const openingGuide = ''","const openingGuide = 'side'")
  const { default: handler } = await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'))
  const link = async (query, headers={}) => {
    const request = new Request('https://pitguide.skjshr.com'+prefix+query,
      {method:'HEAD', headers:{'Sec-Fetch-Mode':'navigate',...headers}})
    return (await handler.fetch(request, {})).headers.get('Link') || ''
  }
  const first = await link('?guide=side')
  assert.match(first, /open-off\.webp/)
  assert.match(first, /studio-ABCD1234\.js/)
  for(const file of assets.slice(0,2))assert.ok(first.includes(file+'>; rel=preload; as=fetch; crossorigin=anonymous; fetchpriority=low'))
  assert.doesNotMatch(first, /\.glb\./)
  assert.doesNotMatch(await link(''), /open-off\.webp/)
  assert.equal(await link('?guide=side&film=seat'), '')
  assert.equal(await link('?guide=side', {'Sec-Fetch-Mode':'cors'}), '')
  assert.equal(await link('?guide=side', {Range:'bytes=0-0'}), '')
  console.log('PASS guide resource hints: opening step, menu, direct film, offline install and range')
}

await testGuideHints()
await testSmallStreamingUnit()
await testParallelStaticUnit()
if (process.argv.includes('--unit-only')) process.exit(0)

const files = JSON.parse(read('out/files.json', 'utf8'))
const assetData = new Map()
function dataFor(file) {
  if (!assetData.has(file)) assetData.set(file, read('out/' + file))
  return assetData.get(file)
}
const env = { ASSETS: { async get(key) {
  const [file, index] = key.slice(key.indexOf('/') + 1).split('~')
  assert.ok(key.startsWith(files[file].prefix))
  assert.ok(files[file].prefix === 'v1/' || files[file].prefix === 'bench-' + files[file].sha.slice(0, 12) + '/')
  const raw = dataFor(file)
  const start = Number(index || 0) * chunk
  return raw.buffer.slice(raw.byteOffset + start, raw.byteOffset + Math.min(raw.length, start + chunk))
} } }
const get = (path, headers = {}, method = 'GET') => worker.fetch(
  new Request('https://pitguide.skjshr.com' + path, { method, headers }), env,
)
async function digestResponse(response) {
  const hash = createHash('sha256')
  const reader = response.body.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    hash.update(value)
  }
  return hash.digest('hex')
}

assert.equal((await get('/unknown')).status, 404)
assert.equal((await get('/', {}, 'POST')).status, 405)
assert.equal((await get(prefix.slice(0, -1))).status, 308)
for (const file in files) {
  const path = file === 'garage.html' ? '/' : prefix + (file === 'index.html' ? '' : file)
  const raw = dataFor(file)
  const response = await get(path)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('etag'), '"' + files[file].sha + '"')
  assert.equal(await digestResponse(response), createHash('sha256').update(raw).digest('hex'), file)
  assetData.delete(file)
}
assert.equal((await get(prefix + 'side-guide.mp4')).status, 404, 'legacy slideshow is not deployed')
const rangedFile = files['media/off.mp4'] ? 'media/off.mp4' : 'cad/Daytona675R-reference.zip'
const rangedBytes = dataFor(rangedFile)
const ranged = await get(prefix + rangedFile, { range: 'bytes=689970-690100' })
assert.equal(ranged.status, 206)
assert.ok(rangedBytes.subarray(689970, 690101).equals(Buffer.from(await ranged.arrayBuffer())))
assert.equal((await get(prefix + rangedFile, { range: 'bytes=' + files[rangedFile].s + '-' })).status, 416)
assetData.delete(rangedFile)
console.log('PASS', Object.keys(files).length, 'full files, redirects, and integration ranges')

for (const path of ['/v1/fig/three.png', prefix + 'v1/app.js', prefix + '../fig/three.png', prefix + '__proto__']) {
  assert.equal((await get(path)).status, 404)
}
