import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const vehicle = JSON.parse(await readFile(new URL('../vehicles/daytona-675r-2014/vehicle.json', import.meta.url), 'utf8'))
const procedures = JSON.parse(await readFile(new URL('../vehicles/daytona-675r-2014/procedures.json', import.meta.url), 'utf8'))
const lamp = procedures.courses.find(course => course.key === 'lamp')
const side = procedures.courses.find(course => course.key === 'side')
assert.ok(lamp && side, 'lamp and side courses are present')
assert.deepEqual(lamp.off.map(id => procedures.steps.find(step => step.id === id)?.side), ['R', 'L'])
assert.deepEqual(lamp.on.map(id => procedures.steps.find(step => step.id === id)?.side), ['R', 'L'])

const configured = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8033/')
const base = new URL(vehicle.route + 'side/', configured.origin)
const evidence = path.join(project, '.local', 'qa', 'lamp-flow')
await mkdir(evidence, { recursive: true })
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu'],
})
const errors = []

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(90_000)
    page.on('pageerror', error => errors.push(error.message))
    const lampUrl = new URL(base)
    lampUrl.searchParams.set('guide', 'lamp')
    lampUrl.searchParams.set('side', 'L')
    await page.goto(lampUrl.href, { waitUntil: 'domcontentloaded' })
    await page.locator('#loading').waitFor({ state: 'hidden' })
    await assertStep(page, vehicle.id, 'lamp', 'off', 'lamp-off-l', /左ウインカーを外す/)
    await page.screenshot({ path: path.join(evidence, 'lamp-off-left.png'), fullPage: true })

    // Undo the single left completion, then complete it again to enter the
    // left refit. The right lamp and the base fairing course must stay open.
    await page.locator('[data-action="done"]').click()
    const undo = page.locator('dialog[open] [data-action="undo-last"]')
    await undo.waitFor({ state: 'visible' })
    const afterLeftOff = await readProgress(page, vehicle.id)
    assert.equal(afterLeftOff.done['lamp/off/lamp-off-l'], true, 'left removal is recorded')
    assert.notEqual(afterLeftOff.done['lamp/off/lamp-off-r'], true, 'right removal remains incomplete')
    assert.equal(Object.keys(afterLeftOff.done).some(key => key.startsWith('side/')), false,
      'lamp work does not mark any base side-cowl work complete')
    await undo.click()
    assert.equal(await page.locator('.segments .ok').count(), 0, 'undo clears only the recent lamp completion')
    assert.notEqual((await readProgress(page, vehicle.id)).done['lamp/off/lamp-off-l'], true,
      'undo removes the left-only completion from saved progress')
    await assertStep(page, vehicle.id, 'lamp', 'off', 'lamp-off-l', /左ウインカーを外す/)
    await page.locator('[data-action="done"]').click()
    const refit = page.locator('dialog[open] [data-action="bench-refit"]')
    await refit.waitFor({ state: 'visible' })
    await refit.click()
    await assertStep(page, vehicle.id, 'lamp', 'on', 'lamp-on-l', /左ウインカーを取り付ける/)
    await page.screenshot({ path: path.join(evidence, 'lamp-on-left.png'), fullPage: true })

    await page.locator('[data-action="done"]').click()
    const baseOn = page.locator('dialog[open] [data-action="base-guide"][data-value="on"]')
    await baseOn.waitFor({ state: 'visible' })
    await baseOn.click()
    await assertStep(page, vehicle.id, 'side', 'on', side.on[0],
      new RegExp(escapeRegExp(procedures.steps.find(step => step.id === side.on[0]).title)))
    assert.equal(await page.locator('.segments').locator('i').count(), side.on.length,
      'return to the base guide opens its full installation sequence')
    assert.equal(await page.locator('.segments .ok').count(), 0,
      'lamp work does not complete the side-cowl course')
    assert.match(await page.locator('.readout').innerText(), /完了\s*0/,
      'the base guide starts with no completed steps')
    await page.screenshot({ path: path.join(evidence, 'side-on-first.png'), fullPage: true })

    // A direct film link must play the lamp clip without changing work state.
    const beforeFilm = await page.evaluate(() => localStorage.getItem('pitguide.progress.v1'))
    const filmPage = await context.newPage()
    filmPage.setDefaultTimeout(90_000)
    filmPage.on('pageerror', error => errors.push(error.message))
    const filmUrl = new URL(base)
    filmUrl.searchParams.set('film', 'lamp-off-l')
    await filmPage.goto(filmUrl.href, { waitUntil: 'domcontentloaded' })
    const video = filmPage.locator('dialog video')
    await video.waitFor({ state: 'visible' })
    await video.evaluate(el => el.readyState >= 1 ? Promise.resolve() : new Promise((resolve, reject) => {
      el.addEventListener('loadedmetadata', resolve, { once: true })
      el.addEventListener('error', () => reject(new Error(`lamp movie load failed: ${el.currentSrc}`)), { once: true })
    }))
    await filmPage.waitForFunction(() => {
      const el = document.querySelector('dialog video')
      return !!el && !el.paused && el.currentTime > 0.5
    }, undefined, { timeout: 15_000 }).catch(async () => {
      await video.evaluate(el => el.play())
      await filmPage.waitForFunction(() => {
        const el = document.querySelector('dialog video')
        return !!el && !el.paused && el.currentTime > 0.5
      })
    })
    const filmInfo = await video.evaluate(el => ({ src: el.currentSrc, time: el.currentTime, error: el.error?.code ?? 0 }))
    assert.match(filmInfo.src, /media\/guides\/lamp\/off\.mp4(?:$|[?#])/)
    assert.equal(filmInfo.error, 0)
    assert.equal(await filmPage.evaluate(() => localStorage.getItem('pitguide.progress.v1')), beforeFilm,
      'direct video playback alone does not mutate progress')
    await filmPage.screenshot({ path: path.join(evidence, 'lamp-off-film.png'), fullPage: true })

    // From the side course menu, the post-removal route must reach the lamp
    // follow-up through its visible action rather than a guessed URL.
    const menuPage = await context.newPage()
    menuPage.setDefaultTimeout(90_000)
    menuPage.on('pageerror', error => errors.push(error.message))
    const sideUrl = new URL(base)
    sideUrl.searchParams.set('guide', 'side')
    await menuPage.goto(sideUrl.href, { waitUntil: 'domcontentloaded' })
    await menuPage.locator('#loading').waitFor({ state: 'hidden' })
    await menuPage.locator('[data-action="home"]').click()
    await menuPage.locator('[data-action="open-bench"][data-value="lamp"]').waitFor({ state: 'visible' })
    await menuPage.locator('[data-action="open-bench"][data-value="lamp"]').click()
    await assertStep(menuPage, vehicle.id, 'lamp', 'off', 'lamp-off-r', /右ウインカーを外す/)
    await menuPage.screenshot({ path: path.join(evidence, 'side-menu-to-lamp.png'), fullPage: true })

    // OEM part search should expose the left installation step and select it
    // through the visible action control.
    const oemPage = await context.newPage()
    oemPage.setDefaultTimeout(90_000)
    oemPage.on('pageerror', error => errors.push(error.message))
    await oemPage.goto(base.href, { waitUntil: 'domcontentloaded' })
    await oemPage.locator('#loading').waitFor({ state: 'hidden' })
    await oemPage.locator('[data-action="oem"]').first().click()
    await oemPage.locator('#number-search').fill('T2701037')
    const card = oemPage.locator('#oem-list article[data-number="T2701037"]')
    await card.waitFor({ state: 'visible' })
    const leftInstall = card.locator('[data-action="oem-step"][data-phase="on"]')
    await leftInstall.waitFor({ state: 'visible' })
    assert.match(await leftInstall.innerText(), /左ウインカーを取り付ける（カウル取り外し後）/)
    await leftInstall.click()
    await assertStep(oemPage, vehicle.id, 'lamp', 'on', 'lamp-on-l', /左ウインカーを取り付ける/)
    await oemPage.screenshot({ path: path.join(evidence, 'oem-left-install.png'), fullPage: true })

    // Keep the both-side recovery branch isolated from the lamp-only checks
    // above. The opposite lamp must be the first remaining task before the
    // side fairing may be offered for refit.
    await checkBothSideRecovery()

    assert.deepEqual(errors, [], 'no uncaught page errors')
    console.log(`PASS lamp left flow; evidence: ${path.relative(project, evidence)}`)
  } finally {
    await context.close()
  }

  async function checkBothSideRecovery() {
    assert.equal(side.off.length, 19, 'the prerequisite removal sequence has 19 steps')
    const recoveryContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    try {
      const recovery = await recoveryContext.newPage()
      recovery.setDefaultTimeout(90_000)
      recovery.on('pageerror', error => errors.push(error.message))
      const route = new URL(base)
      route.searchParams.set('guide', 'side')
      await recovery.goto(route.href, { waitUntil: 'domcontentloaded' })
      await recovery.locator('#loading').waitFor({ state: 'hidden' })
      for (let i = 0; i < side.off.length; i++) await recovery.locator('[data-action="done"]').click()
      await recovery.locator('dialog[open] [data-action="open-bench"][data-value="lamp"]').click()
      await assertStep(recovery, vehicle.id, 'lamp', 'off', 'lamp-off-r', /右ウインカーを外す/)

      // Match the saved flow: record the first lamp, dismiss its intermediate
      // state, then finish the second removal and refit the left lamp.
      await recovery.locator('[data-action="done"]').click()
      await recovery.locator('dialog[open] [data-action="close"]').click()
      await recovery.locator('.nav [data-action="jump"]').click()
      await recovery.locator('[data-action="done"]').click()
      await recovery.locator('dialog[open] [data-action="bench-refit"]').click()
      await assertStep(recovery, vehicle.id, 'lamp', 'on', 'lamp-on-l', /左ウインカーを取り付ける/)

      await recovery.locator('[data-action="done"]').click()
      const pending = recovery.locator('dialog[open]')
      await pending.waitFor({ state: 'visible' })
      assert.equal(await pending.locator('[data-action="base-guide"]').count(), 0,
        'do not offer fairing refit while the opposite lamp is still out')
      assert.match(await pending.innerText(), /反対側の取り付けが未確認/)
      const firstMissing = pending.locator('[data-action="jump"]')
      assert.match(await firstMissing.innerText(), /右側の取り付けを確認/,
        'the completion sheet directs the user to the incomplete opposite side')
      await firstMissing.click()
      await assertStep(recovery, vehicle.id, 'lamp', 'on', 'lamp-on-r', /右ウインカーを取り付ける/)

      await recovery.locator('[data-action="done"]').click()
      await recovery.locator('dialog[open] [data-action="base-guide"][data-value="on"]').click()
      await assertStep(recovery, vehicle.id, 'side', 'on', side.on[0],
        new RegExp(escapeRegExp(procedures.steps.find(step => step.id === side.on[0]).title)))
      const saved = await readProgress(recovery, vehicle.id)
      assert.equal(Object.values(saved.done).filter(Boolean).length, 23,
        'nineteen cowl removals, two lamp removals and two lamp refits are recorded')
      assert.equal(saved.last.step, side.on[0], 'return at the first incomplete fairing installation step')
    } finally {
      await recoveryContext.close()
    }
  }
} finally {
  await browser.close()
}

async function assertStep(page, vehicleId, expectedGuide, expectedPhase, expectedId, title) {
  await page.locator('[data-action="play"]').waitFor({ state: 'visible' })
  await page.locator('.text h2').waitFor({ state: 'visible' })
  assert.match(await page.locator('.text h2').innerText(), title)
  const state = await readProgress(page, vehicleId)
  assert.equal(state.last?.guide, expectedGuide)
  assert.equal(state.last?.phase, expectedPhase)
  assert.equal(state.last?.step, expectedId)
}

async function readProgress(page, vehicleId) {
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('pitguide.progress.v1') || 'null'))
  return state?.vehicles?.[vehicleId] ?? { last: null, done: {} }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
