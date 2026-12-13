import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
const browser = await chromium.launch({ channel: 'chromium', headless: true })
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
})

try {
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-action="start"]').waitFor({ state: 'visible' })

  // Prime and control the service worker in this disposable context, then prove
  // the route survives an offline reload and a return to the network.
  await page.waitForFunction(() => document.body.dataset.offline === 'ready', null, { timeout: 20_000 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller))
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-action="start"]').waitFor({ state: 'visible' })
  assert.match(await page.title(), /Daytona 675R/)
  await page.locator('#loading').waitFor({ state: 'hidden' })
  await page.locator('[data-action="oem"]').click()
  await page.locator('#number-search').fill('ｔ－２３０９４６２')
  const upperRight = page.locator('#oem-list article[data-number="T2309462"]')
  assert.equal(await upperRight.locator('a[href*="piece=radUpperR"]').count(),1)
  await page.locator('#number-search').fill('右 上側内板')
  assert.equal(await upperRight.count(),1)
  await page.locator('#number-search').fill('対象外品番')
  assert.equal(await page.locator('#oem-list article').count(),0)
  await page.locator('#sheet [data-action="close"]').click()
  await context.setOffline(false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-action="start"]').waitFor({ state: 'visible' })
  console.log('offline route and online recovery: passed')

  // Resume and tray notes persist inside this temporary browser context only.
  await page.locator('[data-action="start"]').click()
  await page.locator('[data-action="next"]').click()
  const resumedTitle = await page.locator('.text h2').textContent()
  assert.ok(resumedTitle)
  await page.reload({ waitUntil: 'domcontentloaded' })
  const resumeButton = page.locator('[data-action="resume"]')
  await resumeButton.waitFor({ state: 'visible' })
  assert.match(await resumeButton.innerText(), /02/)
  assert.ok((await resumeButton.innerText()).includes(resumedTitle),
    'menu should show the resumed step number and title before continuing')
  await resumeButton.click()
  assert.equal(await page.locator('.text h2').textContent(), resumedTitle)

  await page.locator('[data-action="tray"]').click()
  assert.equal(await page.locator('dialog .tray-current input[data-key]').count(), 2,
    'the battery step should show its two current terminals in the current-step section')
  const otherFasteners = page.locator('dialog details summary')
  assert.equal(await page.locator('dialog details[open]').count(), 0,
    'unrelated fasteners should stay collapsed by default')
  await otherFasteners.click()
  const fieldMarks = await page.locator('dialog .field-mark').allInnerTexts()
  await otherFasteners.click()
  const expectedFieldMarks = ['R-U1', 'R-U2', 'R-U3', 'L-U1', 'L-U2', 'L-U3', 'B-1', 'B-2', 'R-C1', 'L-C1']
  assert.equal(fieldMarks.length, expectedFieldMarks.length,
    'the tray should render exactly the ten mapped field-check labels')
  assert.deepEqual(fieldMarks.map(text => text.replace(/^\s*記録票\s*/, '').trim()).sort(),
    [...expectedFieldMarks].sort(), 'the tray should render each field-check ID exactly once')
  const ticket = await readFile(new URL('../tools/field-check/index.html', import.meta.url), 'utf8')
  const ticketTable = ticket.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]
  assert.ok(ticketTable, 'the printable field-check table should have a body')
  for (const id of expectedFieldMarks) {
    assert.equal(ticketTable.match(new RegExp(`\\b${id}\\b`, 'g'))?.length, 1,
      `the printable field-check table should include ${id} exactly once`)
  }
  assert.match(await page.locator('dialog details summary').innerText(), /その他の固定具/)
  assert.ok(await page.locator('dialog details input[data-key]').count() > 0,
    'other saved fastener notes should remain available in the collapsed section')
  assert.equal(await page.locator('dialog details[open]').count(), 0,
    'the other fastener list should close again')
  const note = page.locator('dialog input[data-key]').first()
  await note.waitFor({ state: 'visible' })
  await note.fill('workflow temp note — left pouch')
  const noteKey = await note.getAttribute('data-key')
  await page.locator('dialog [data-action="close"]').click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-action="resume"]').click()
  await page.locator('[data-action="tray"]').click()
  assert.equal(await page.locator(`dialog input[data-key="${noteKey}"]`).inputValue(), 'workflow temp note — left pouch')
  await page.locator('dialog [data-action="close"]').click()

  await page.locator('[data-action="done"]').click()
  const completedCount = await page.locator('.readout').innerText()
  assert.match(completedCount, /完了 1/)
  await page.locator('[data-action="steps"]').click()
  const undo = page.locator('dialog [data-action="undo"]').first()
  await undo.waitFor({ state: 'visible' })
  await undo.click()
  assert.match(await page.locator('.readout').innerText(), /完了 0/)

  const stepBeforeQuickUndo = await page.locator('.text h2').innerText()
  await page.locator('[data-action="done"]').click()
  assert.notEqual(await page.locator('.text h2').innerText(), stepBeforeQuickUndo,
    'completion should advance before the quick undo is offered')
  assert.match(await page.locator('.readout').innerText(), /完了 1/)
  await page.locator('.bottom [data-action="undo-last"]').click()
  assert.equal(await page.locator('.text h2').innerText(), stepBeforeQuickUndo,
    'quick undo should return to the step just completed')
  assert.match(await page.locator('.readout').innerText(), /完了 0/)
  assert.equal(await page.locator('.bottom [data-action="done"]').getAttribute('aria-label'), '確認して次へ')
  console.log('resume step label, tray note, completion, list undo and one-tap undo: passed')

  // Start installation directly from the phase selector, then inspect a step
  // with a documented torque value.
  await page.locator('[data-action="home"]').click()
  await page.locator('[data-action="phase"][data-value="on"]').click()
  await page.locator('[data-action="start"]').click()
  await page.locator('[data-action="next"]').click()
  await page.locator('[data-action="next"]').click()
  await page.locator('[data-action="next"]').click()
  assert.match(await page.locator('.text h2').innerText(), /ねじ3本/)
  assert.equal(await page.locator('.tools strong').innerText(), '3 N·m')

  await page.locator('#speed').selectOption('2')
  assert.equal(await page.locator('#speed').inputValue(), '2')
  const range = page.locator('#time')
  await range.evaluate(el => {
    el.value = '600'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  assert.equal(await range.inputValue(), '600')

  const play = page.locator('[data-action="play"]')
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 25_000 })
  await play.click()
  await page.waitForFunction(() => Number(document.querySelector('#time')?.value) > 600)
  await play.click()
  assert.equal(await page.locator('#speed').inputValue(), '2')

  const loop = page.locator('[data-action="loop"]')
  await loop.click()
  assert.equal((await loop.innerText()).trim(), '反復')
  await range.evaluate(el => {
    el.value = '995'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await play.click()
  await page.waitForFunction(() => Number(document.querySelector('#time')?.value) < 100)
  await play.click()

  await loop.click()
  assert.equal((await loop.innerText()).trim(), '連続')
  const title = page.locator('.text h2')
  const currentTitle = await title.innerText()
  await range.evaluate(el => {
    el.value = '995'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await play.click()
  await page.waitForFunction(previous => document.querySelector('.text h2')?.textContent !== previous, currentTitle)
  await play.click()
  console.log('direct install, torque, seek, speed, repeat and continuous playback: passed')
} finally {
  await context.close()
  await browser.close()
}
