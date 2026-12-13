import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url=process.env.PITGUIDE_URL??process.argv[2]??'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/'
const target=new URL(url)
assert.ok(['127.0.0.1','localhost','[::1]'].includes(target.hostname),'orbit tap test requires a local staged URL')

const browser=await chromium.launch({channel:'chromium',headless:true,args:[
  '--disable-gpu','--disable-gpu-compositing','--use-gl=angle','--use-angle=swiftshader',
]})
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true})
try{
  const page=await context.newPage()
  page.setDefaultTimeout(30000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url,{waitUntil:'domcontentloaded'})
  await page.locator('#loading').waitFor({state:'hidden',timeout:60000})
  await page.locator('[data-action="start"]').click()
  await page.locator('[data-action="steps"]').click()
  await page.locator('dialog [data-action="jump"]').filter({hasText:'右カウルのフレーム固定具2本を外す'}).click()
  const markers=page.locator('.targets [data-action="focus"]')
  assert.equal(await markers.count(),2,'fixture step should show two fastening targets')
  const canvas=page.locator('#gl')
  const rect=await canvas.boundingBox()
  assert.ok(rect&&rect.width>100&&rect.height>100,'interactive scene canvas is missing')

  // A real touchscreen tap on the second target selects that fixing.
  const secondMarker=await markers.nth(1).boundingBox()
  assert.ok(secondMarker)
  await page.touchscreen.tap(secondMarker.x+secondMarker.width/2,secondMarker.y+secondMarker.height/2)
  assert.equal(await markers.nth(1).getAttribute('aria-pressed'),'true','tap should select the second fixing')
  const cueAfterTap=Number(await page.locator('#time').inputValue())

  // A drag that returns to within 3 px of its start must remain an orbit and
  // must not change the selected fastener at pointerup.
  const first={x:rect.x+rect.width*.5,y:rect.y+rect.height*.5}
  await page.mouse.move(first.x,first.y)
  await page.mouse.down()
  await page.mouse.move(first.x+48,first.y+19,{steps:4})
  await page.mouse.move(first.x+2,first.y+1,{steps:4})
  await page.mouse.up()
  await page.waitForTimeout(250)
  assert.equal(await markers.nth(1).getAttribute('aria-pressed'),'true','returned drag must not select the starting badge')
  assert.equal(await markers.nth(0).getAttribute('aria-pressed'),'false')
  assert.equal(Number(await page.locator('#time').inputValue()),cueAfterTap,'returned drag must not seek to another fixing')

  // Use Chromium's real touch input path so OrbitControls receives native
  // pointer capture semantics for a two-contact pinch.
  await markers.nth(0).click()
  const second=await page.evaluate(()=>{
    const canvas=document.querySelector('#gl'),r=canvas.getBoundingClientRect()
    return {x:r.x+r.width*.5,y:r.y+r.height*.5}
  })
  const cdp=await context.newCDPSession(page)
  const contact=(id,x,y)=>({id,x,y,radiusX:8,radiusY:8,force:.8})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[
    contact(1,second.x-35,second.y),contact(2,second.x+35,second.y),
  ]})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[
    contact(1,second.x-45,second.y-4),contact(2,second.x+57,second.y+8),
  ]})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  assert.equal(await markers.nth(0).getAttribute('aria-pressed'),'true','pinch must not select a scene fixing')
  assert.equal(await markers.nth(1).getAttribute('aria-pressed'),'false')
  assert.deepEqual(errors,[],'page errors occurred')
  console.log('PASS: touch target tap selects; near-return drag and two-pointer pinch do not trigger unintended selection')
}finally{
  await context.close()
  await browser.close()
}
