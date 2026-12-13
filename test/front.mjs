// Local, calibrated WebGL review. Never copy reference crops into public/.
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const url = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
url.searchParams.set('capture', '1')
const trace = JSON.parse(await readFile('vehicles/daytona-675r-2014/front.json'))
const [left, top, w, h] = trace.crop
const out = '.local/qa/front'
const ref = '.local/reference/2014-r-front-threequarter-dealer.jpg'
await mkdir(out, {recursive:true})
const browser = await chromium.launch({channel:'chromium'})
try {
  const p = await browser.newPage({viewport:{width:w*2,height:h*2},serviceWorkers:'block'})
  p.on('pageerror', error => console.error(error))
  await p.goto(url.href)
  await p.waitForFunction(() => !!window.capture)
  // Orthographic camera. The viewer applies a minimum vertical span.
  const height = trace.datum[1] + (h/2 - trace.datum[0])/trace.scale
  const span = w/trace.scale / Math.max(1,.79*w/h)
  for(const [key, dir, camera] of [
    ['face',[1,0,0],{center:[1090,height,0],span}],
    ['profile',[0,0,1],{center:[1080,208,0],span}],
    ['threequarter',[1,.14,1],{center:[1090,height,0],span:span*1.42}],
    ['cockpit',[1,.12,.04],{center:[1085,180,0],span:570}],
  ]) {
    const uri=await p.evaluate(({dir,camera})=>window.capture.view(dir,'','R',camera),{dir,camera})
    await writeFile(out+'/'+key+'.jpg',Buffer.from(uri.split(',')[1],'base64'))
  }
} finally { await browser.close() }
if(process.argv.includes('--compare')){
  const base = '[0]crop='+[w,h,left,top].join(':')+'[r];[1]scale='+w+':'+h+':flags=lanczos[m];'
  for(const [name,mode] of [['pair','hstack'],['overlay','blend=all_mode=average']]){
    execFileSync('ffmpeg',['-v','error','-y','-i',ref,'-i',out+'/face.jpg','-filter_complex',base+'[r][m]'+mode,
      '-frames:v','1',out+'/'+name+'.png'])
  }
}
console.log('Front review views saved to '+out)
