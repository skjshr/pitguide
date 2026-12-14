import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import {chromium} from 'playwright'

const url=new URL(process.env.PITGUIDE_URL??'http://127.0.0.1:8000/triumph/daytona-675r/2014/')
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const {courses,steps}=JSON.parse(await readFile('vehicles/daytona-675r-2014/procedures.json','utf8'))
const courseKey=process.env.PITGUIDE_ALERT_GUIDE??'side'
assert.ok(['side','tail','rear','chain','front','nose'].includes(courseKey))
const guide=courses.find(g=>g.key===courseKey)
if(courseKey!=='side')url.searchParams.set('course',courseKey)
const out='.local/qa/alerts/'+courseKey
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chromium',headless:true,
 args:process.env.PITGUIDE_SOFTWARE==='1'?['--use-angle=swiftshader','--disable-gpu']:[]})
try{
 for(const [width,height] of [[320,568],[844,390]]){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block',hasTouch:true})
  const page=await context.newPage()
  const button=a=>page.locator('[data-action="'+a+'"]')
  page.setDefaultTimeout(12000)
  // The numbered circles are drawn in WebGL's canvas overlay, outside the DOM.
  if(width===320)await page.addInitScript(()=>{
   const p=CanvasRenderingContext2D.prototype,arc=p.arc,fillText=p.fillText
   const badges=new WeakMap()
   window.__pinMarks=null
   p.arc=function(x,y,r,...rest){
    if(window.__pinMarks&&this.canvas.id==='overlay')badges.set(this,{x,y,r})
    return arc.call(this,x,y,r,...rest)
   }
   p.fillText=function(text,...args){
    const badge=badges.get(this)
    if(window.__pinMarks&&badge&&/^\d+$/.test(text)){
     const m=this.getTransform(),box=this.canvas.getBoundingClientRect()
     const sx=box.width/this.canvas.width,sy=box.height/this.canvas.height
     const {x,y}=m.transformPoint(badge),r=badge.r+this.lineWidth/2
     window.__pinMarks.push({text:String(text),cx:box.left+x*sx,cy:box.top+y*sy,
      rx:r*Math.hypot(m.a,m.c)*sx,ry:r*Math.hypot(m.b,m.d)*sy})
     badges.delete(this)
    }
    return fillText.call(this,text,...args)
   }
  })
  async function checkNumbers(time,expected,description){
   const marks=await page.locator('#time').evaluate(async(el,t)=>{
    window.__pinMarks=[]
    el.value=String(t*1000)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    const result=window.__pinMarks
    window.__pinMarks=null
    return result
   },time)
   const bar=await page.locator('#joint-action').boundingBox()
   assert.ok(bar&&bar.height>0,description+' action bar missing')
   assert.deepEqual([...new Set(marks.map(m=>m.text))].sort(),expected,description+' labels at '+time)
   for(const {text,cx,cy,rx,ry} of marks){
    assert.ok(cx+rx<=bar.x||cx-rx>=bar.x+bar.width||cy+ry<=bar.y||cy-ry>=bar.y+bar.height,
     description+' number '+text+' overlaps action bar at '+time)
   }
  }
  async function checkRegulatorCue(description){
   assert.equal(await page.locator('#time').inputValue(),'0',description+' cue checked at initial pose')
   const cue=await page.locator('#joint-action').evaluate(el=>{
    const box=el.getBoundingClientRect(),stage=document.querySelector('#stage').getBoundingClientRect()
    const style=getComputedStyle(el),range=document.createRange()
    range.selectNodeContents(el)
    const lines=Array.from(range.getClientRects()).map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}))
    return {text:el.textContent.trim(),display:style.display,visibility:style.visibility,
     box:{left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height},
     stage:{left:stage.left,right:stage.right,top:stage.top,bottom:stage.bottom},lines}
   })
   assert.match(cue.text,/中止/,description+' initial action cue contains a stop condition')
   assert.notEqual(cue.display,'none',description+' action cue is rendered')
   assert.equal(cue.visibility,'visible',description+' action cue is visible')
   assert.ok(cue.box.width>0&&cue.box.height>0,description+' action cue has a visible box')
   assert.ok(cue.box.left>=cue.stage.left&&cue.box.right<=cue.stage.right&&
    cue.box.top>=cue.stage.top&&cue.box.bottom<=cue.stage.bottom,
    description+' action cue stays inside the 3D stage')
   assert.ok(cue.lines.length>0&&cue.lines.every(line=>line.left>=cue.box.left&&line.right<=cue.box.right&&
    line.top>=cue.box.top&&line.bottom<=cue.box.bottom),
    description+' stop-condition text lines fit inside the action cue')
  }
  await page.goto(url.href,{waitUntil:'networkidle'})
  await page.locator('#loading').waitFor({state:'hidden'})
  for(const phase of ['off','on']){
   await page.locator('[data-action="phase"][data-value="'+phase+'"]').click()
   await button('start').click()
   for(const [i,id] of guide[phase].entries()){
    const s=steps.find(x=>x.id===id)
    const read=button('read')
    const description=width+' '+id
    assert.equal(await page.locator('.text h2').textContent(),s.title,description)
    if(['regulator-off-l','regulator-on-l'].includes(id))await checkRegulatorCue(description)
    const label=await read.evaluate(b=>{
     const box=b.getBoundingClientRect()
     const l=b.querySelector('span').getBoundingClientRect()
      const range=document.createRange();range.selectNodeContents(b.querySelector('span'))
      const lines=Array.from(range.getClientRects()).map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}))
      return {text:b.innerText, width:box.width, height:box.height,
       visible:box.top>=0&&box.bottom<=innerHeight&&l.left>=box.left&&l.right<=box.right&&l.bottom<=box.bottom,
       lines,
       tap:document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('button')===b}
    })
    assert.ok(label.visible&&label.tap&&label.width>=44&&label.height>=44&&label.text.includes(s.alert),description+' one-tap visible alert '+JSON.stringify(label))
    if(courseKey==='nose'){
     const bounds=await read.boundingBox()
     assert.ok(bounds,description+' warning target has a layout box')
     assert.ok(label.lines.length>0&&label.lines.every(line=>line.left>=0&&line.right<=width&&line.top>=0&&line.bottom<=height),
      description+' warning text wraps within the visible control '+JSON.stringify(label.lines))
     assert.ok(label.lines.every(line=>line.left>=bounds.x&&line.right<=bounds.x+bounds.width&&line.top>=bounds.y&&line.bottom<=bounds.y+bounds.height),
      description+' wrapped warning lines stay inside the tap target')
    }
    const noticeTorque=read.locator('small b')
    if(s.torque){
     const visibleTorque=await noticeTorque.evaluate(el=>{
      const r=el.getBoundingClientRect(),b=el.closest('button').getBoundingClientRect()
      const range=document.createRange();range.selectNodeContents(el)
      const lines=Array.from(range.getClientRects())
      return getComputedStyle(el).visibility!=='hidden'&&r.width>0&&r.height>0&&
       r.left>=b.left&&r.right<=b.right&&r.top>=b.top&&r.bottom<=b.bottom&&
       lines.length>0&&lines.every(line=>line.left>=b.left&&line.right<=b.right&&line.top>=b.top&&line.bottom<=b.bottom)
     })
     assert.equal(await noticeTorque.textContent(),s.torque,description+' torque in tool/caution control')
     assert.ok(visibleTorque,description+' torque is readable inside the tool/caution control')
    }else{
     assert.equal(await noticeTorque.count(),0,description+' no stale torque in tool/caution control')
    }
    if(s.motion==='both')assert.match(await page.locator('#status').innerText(),/底面図.+作業は横から/,description)
    if(['hook','hookin'].includes(s.motion)){
     assert.match(s.legend,/赤いフック.*青い受け/,description+' separate colour key')
     assert.equal(await page.locator('.legend').textContent(),s.legend)
     if(s.motion==='hook')assert.match(await page.locator('.instruction').textContent(),/配線が張る前に止める/,description+' stop before cable tension')
    }
    const sample=['both','hook','hookin'].includes(s.motion)||[0,5,6,10,12,13,16,17].includes(i)
    if(sample)await page.screenshot({path:out+'/'+width+'-'+phase+'-'+String(i+1).padStart(2,'0')+'.png'})
    if(width===320&&['regulator-off-l','regulator-on-l'].includes(id)){
     if(phase==='off'){
      for(const t of [.35,.75])await checkNumbers(t,['1','2'],description)
     }else{
      const pins=page.locator('.targets [data-action="focus"]')
      assert.equal(await pins.count(),2,description+' plug selectors')
      for(const [n,t] of [[0,.4],[1,.7]]){
       await pins.nth(n).click()
       assert.equal(await pins.nth(n).getAttribute('aria-pressed'),'true',description)
       await checkNumbers(t,[String(n+1)],description)
      }
     }
     await page.locator('#time').evaluate(el=>{el.value='0';el.dispatchEvent(new Event('input',{bubbles:true}))})
    }
    if(width===320&&['both','hook','hookin'].includes(s.motion)){
     const visible=await page.evaluate(()=>{
      const box=document.querySelector('.text').getBoundingClientRect()
      const copy=document.querySelector('.instruction').getBoundingClientRect()
      return copy.y>=box.y&&copy.bottom<=box.bottom
     })
     assert.ok(visible,description+' first action and stopping point fit before scrolling')
    }
    if(width===320&&phase==='on'&&s.motion==='both'){
     const label=page.locator('#joint-action')
     const screws=page.locator('.targets [data-action="focus"]')
     await screws.nth(1).click()
     assert.equal(await label.textContent(),'2 後　手で掛ける',description+' tap the second screw before either is tight')
     await page.locator('#time').evaluate(async el=>{
      el.value='500'
      el.dispatchEvent(new Event('input',{bubbles:true}))
      // Seeking is coalesced to one render per animation frame.
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
     })
     assert.match(await label.textContent(),/2本の掛かりを確認/)
     await screws.nth(0).click()
     assert.equal(await label.textContent(),'1 前　本締め',description+' return to first screw for final tightening')
     await button('rewind').click()
    }
    if(i===0){
     const body=page.locator('.text'),cue=page.locator('.more-content')
     await cue.waitFor({state:'visible'})
     const r=await cue.boundingBox()
     assert.ok(r&&r.width>=44&&r.height>=44,description+' continue reading touch target')
     const h=await body.evaluate(el=>el.clientHeight)
     for(let n=0;n<20&&await cue.isVisible();n++){
      const prev=await body.evaluate(el=>el.scrollTop)
      await cue.tap()
      const delta=await body.evaluate(el=>el.scrollTop)-prev
      assert.ok(delta>0&&delta<h,description+' scrolls with overlap')
     }
     await cue.waitFor({state:'hidden'})
     assert.equal(await body.evaluate(el=>el.clientHeight),h,description+' no layout jump')
     await body.evaluate(el=>el.scrollTop=0)
     await cue.waitFor({state:'visible'})
    }
    await read.tap()
    assert.ok(await page.locator('body').evaluate(el=>el.classList.contains('reading')),description+' tool/caution opens by touch')
    assert.equal(await page.locator('.warning').textContent(),s.note,description)
    assert.equal(await page.locator('.tools span').textContent(),s.tool,description)
    assert.equal(await page.locator('.check').textContent(),s.check,description)
    if(s.torque)assert.equal(await page.locator('.tools strong').textContent(),s.torque,description)
    else assert.equal(await page.locator('.tools strong').count(),0,description+' no stale torque in instructions')
    const reachable=await page.locator('.text').evaluate(body=>{
     for(const el of body.querySelectorAll('.warning,.tools,.check')){
      body.scrollTop+=el.getBoundingClientRect().bottom-body.getBoundingClientRect().bottom+2
      if(el.getBoundingClientRect().bottom>body.getBoundingClientRect().bottom+1)return false
     }
     return true
    })
    assert.ok(reachable,description+' scroll to end of each callout')
    await read.tap()
    assert.ok(await page.locator('.instruction').evaluate(p=>p.parentElement.scrollTop===0&&p.parentElement.querySelector('.tools').compareDocumentPosition(p)===Node.DOCUMENT_POSITION_PRECEDING),description+' restored controls')
    if(i+1<guide[phase].length)await button('next').click()
   }
   console.log(width+'x'+height,phase,guide[phase].length,'warnings, tool requirements and completion checks passed')
   await button('home').click()
  }
  await context.close()
 }
}finally{await browser.close()}
