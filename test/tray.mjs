import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// Exercise the same published route locally or remotely using isolated browser storage.
const url = new URL(process.env.PITGUIDE_URL || 'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/')
const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  const page = await browser.newPage({ viewport: {width: 390, height: 844}, hasTouch: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const click = (action, value) => page.locator('[data-action="'+action+'"]'+
    (value === undefined ? '' : '[data-value="'+value+'"]')).click()
  const jump = async step => {
    await click('steps')
    await click('jump',step-1)
  }
  const close = async () => {
    await click('close')
    await page.locator('dialog').waitFor({state:'hidden'})
  }
  const notes = page.locator('.step-tray li span')
  const field = key => page.locator('dialog .tray-current [data-key="'+key+'"]')
  const flags = ['three-R-0','three-L-2','both-C-0','both-C-1','battery-C-0','battery-C-1']
  const literal = '<b>右前</b> & "袋1"'
  // Text and notes must work even while 3D is still loading.
  let ready
  const wait = new Promise(resolve => { ready = resolve })
  await page.route('**/cad/**', async route => { await wait; await route.continue() })
  await page.goto(new URL('?guide=side',url).href,{waitUntil:'domcontentloaded'})
  await jump(8)
  await click('step-tray')
  assert.equal(await page.locator('.tray-current input').count(),6)
  await field(flags[0]).fill(literal)
  await field(flags[1]).fill('左後・袋2')
  await close()
  await page.waitForFunction(() => document.querySelectorAll('.step-tray li').length === 2)
  assert.deepEqual(await notes.allTextContents(),[literal,'左後・袋2'])
  assert.equal(await page.locator('.step-tray li span b').count(),0)
  ready()
  await page.locator('#loading').waitFor({state:'hidden',timeout:60000})
  await jump(9)
  await click('step-tray')
  await field(flags[2]).fill('底の前')
  await field(flags[3]).fill('底の後')
  await click('tray-focus',1)
  assert.equal(await page.locator('.targets [aria-pressed=true]').getAttribute('data-value'),'1')
  assert.ok(await page.locator('.targets [aria-pressed=true]').evaluate(target => {
    const box = target.getBoundingClientRect(), panel = target.closest('.text').getBoundingClientRect()
    return box.top >= panel.top - 1 && box.bottom <= panel.bottom + 1
  }), 'return from tray reveals the matching numbered control')
  await jump(2)
  await click('step-tray')
  await field(flags[4]).fill('黒のメモ')
  await field(flags[5]).fill('赤のメモ')
  await close()
  await page.reload({waitUntil:'domcontentloaded'})
  await click('home')
  await click('tray')
  assert.equal(await page.locator('dialog .note:not(details .note) input').count(),6)
  await close()
  await click('phase','on')
  await click('start')
  for (const [step,labels,numbers] of [
    [4,[literal],['1']], [10,['左後・袋2'],['3']],
    [12,['底の前','底の後'],['1','2']], [18,['赤のメモ','黒のメモ'],['1','2']]
  ]) {
    await jump(step)
    assert.deepEqual(await notes.allTextContents(),labels)
    assert.deepEqual(await page.locator('.step-tray li b').allTextContents(),numbers)
  }
  await click('step-tray')
  await field(flags[4]).fill('')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelectorAll('.step-tray li').length === 1)
  assert.deepEqual(await notes.allTextContents(),['赤のメモ'])
  assert.deepEqual(errors,[])
  console.log('PASS tray before CAD, 3D focus, reload, split sides, bottom pair, terminal reversal, safe text and clearing')
} finally { await browser.close() }
