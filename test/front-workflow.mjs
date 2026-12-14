import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'
import {webkit} from 'playwright'

const here=dirname(fileURLToPath(import.meta.url))
const project=resolve(here,'..')
const base=new URL(process.env.PITGUIDE_URL||'http://127.0.0.1:8056/triumph/daytona-675r/2014/')
base.search='';base.searchParams.set('guide','front')
const source=JSON.parse(await readFile(resolve(project,'vehicles/daytona-675r-2014/procedures.json'),'utf8'))
const sourceCourse=source.courses.find(course=>course.key==='front')
assert.ok(sourceCourse,'procedures.json contains the front guide')

const browser=await webkit.launch({headless:true})
const action=(page,name)=>page.locator(`[data-action="${name}"]:visible`).first()
try{
 for(const [width,height] of [[390,844],[844,390]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:width<600,serviceWorkers:'block'})
  const page=await context.newPage();page.setDefaultTimeout(90000)
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  const response=await page.goto(base.href,{waitUntil:'domcontentloaded'})
  assert.equal(response?.status(),200,`${width}: direct guide response`)
  await page.locator('.working .text h2').waitFor({state:'visible'})
  const title=()=>page.locator('.working .text h2').innerText()
  const segmentCount=async()=>page.locator('.working .segments > i').count()
  const count=await segmentCount()
  assert.ok(count>0,`${width}: direct link opens a procedure`)
  assert.equal(count,sourceCourse.off.length,`${width}: off count comes from procedures.json`)
  const first=await title()
  assert.match(first,/前輪|フェンダー|支持/)
  const openingText=await page.locator('.working .text').innerText()
  for(const term of ['前輪','キャリパー','支持','中止'])
   assert.ok(openingText.includes(term),`${width}: opening safety text includes ${term}`)
  const readout=await page.locator('.working .readout').innerText()
  const shownOff=Number(readout.match(/\/\s*(\d+)/)?.[1])
  assert.equal(shownOff,count,`${width}: readout agrees with off segments`)

  // Verify next/back selection without recording progress.
  await action(page,'next').click()
  const second=await title();assert.notEqual(second,first,`${width}: next changes step`)
  await action(page,'back').click()
  assert.equal(await title(),first,`${width}: previous returns to the first step`)
  for(let i=1;i<count;i++)await action(page,'next').click()
  const finalOff=await title();assert.notEqual(finalOff,first,`${width}: final off step is reachable`)
  for(let i=1;i<count;i++)await action(page,'back').click()
  assert.equal(await title(),first,`${width}: can return to first step before completion`)

  // Complete the removal sequence in order; finishing should offer installation.
  for(let i=0;i<count;i++){
   const before=await title()
   await action(page,'done').click()
   if(i<count-1)await page.waitForFunction(prev=>document.querySelector('.working .text h2')?.textContent?.trim()!==prev,before)
  }
  const offModal=page.locator('dialog[open]');await offModal.waitFor({state:'visible'})
  const offModalText=await offModal.innerText()
  assert.match(offModalText,/取り付け|完了/)
  await offModal.locator('[data-action="finish"]').click()
  await page.locator('.working .text h2').waitFor()
  const onCount=await segmentCount()
  assert.ok(onCount>0,`${width}: installation starts after removal`)
  assert.equal(onCount,sourceCourse.on.length,`${width}: on count comes from procedures.json`)
  assert.equal(Number((await page.locator('.working .readout').innerText()).match(/\/\s*(\d+)/)?.[1]),onCount,`${width}: install readout agrees with segments`)
  const firstOn=await title()
  await action(page,'next').click()
  const secondOn=await title();assert.notEqual(secondOn,firstOn,`${width}: on next step is reachable`)
  await action(page,'back').click()
  assert.equal(await title(),firstOn,`${width}: on previous returns`)
  for(let i=1;i<onCount;i++)await action(page,'next').click()

  const safety=await page.locator('.working .text').textContent()||''
  assert.match(safety,/走行不可|走行しない/,`${width}: final installation step states the vehicle is not ready to ride`)
  for(let i=1;i<onCount;i++)await action(page,'back').click()
  for(let i=0;i<onCount;i++){
   const before=await title();await action(page,'done').click()
   if(i<onCount-1)await page.waitForFunction(prev=>document.querySelector('.working .text h2')?.textContent?.trim()!==prev,before)
  }
  const finalModal=page.locator('dialog[open]');await finalModal.waitFor({state:'visible'})
  const finalText=await finalModal.innerText()
  assert.match(finalText,/走行不可|走行しない/,`${width}: final handoff repeats no-ride condition`)
  const handoff=finalModal.locator('[data-action="handoff"]')
  assert(await handoff.isVisible(),`${width}: recovery details action is visible`)
  await handoff.click()
  const reopened=await page.locator('.working .text').innerText()
  assert.match(reopened,/走行不可|走行しない/)
  assert.match(reopened,/前輪|キャリパー|ブレーキ/)
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}: no horizontal overflow`)
  assert.deepEqual(errors,[],`${width}: no uncaught errors`)
  console.log(`PASS WebKit ${width}x${height}: direct guide, ${count} off/${onCount} on, prev/next, no-ride handoff`)
  await context.close()
 }
}finally{await browser.close()}
