import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'

const url = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8055/triumph/daytona-675r/2014/side/')
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'chain player is restricted to loopback')
url.search = '?guide=chain'
const root = new URL('../', import.meta.url)
const procedures = JSON.parse(await readFile(new URL('vehicles/daytona-675r-2014/procedures.json', root), 'utf8'))
const films = JSON.parse(await readFile(new URL('render/guides/chain/chapters.json', root), 'utf8'))
const course = procedures.courses.find(row => row.key === 'chain')
const stepById = id => procedures.steps.find(step => step.id === id)
const expectedIds = {
  off: ['chain-off-fend-identify', 'chain-off-fend-chain', 'chain-off-clear'],
  on: ['chain-on-align', 'chain-on-start', 'chain-on-fend-chain-hole', 'chain-on-check'],
}
const expectedSeconds = {off: [7, 13, 7], on: [7, 9, 11, 6]}
assert(course, 'chain guide must exist')
assert.deepEqual(course.off, expectedIds.off, 'removal chapter IDs/order')
assert.deepEqual(course.on, expectedIds.on, 'installation chapter IDs/order')

const browser = await chromium.launch({channel: process.env.PITGUIDE_RENDER_CHROME === '1' ? 'chrome' : 'chromium'})
const act = (page, name) => page.locator(`[data-action="${name}"]:visible`).first()
try {
  const page = await browser.newPage({viewport: {width: 320, height: 568}, hasTouch: true, serviceWorkers: 'block'})
  await page.goto(url.href,{waitUntil:'domcontentloaded'})
  await act(page,'oem').click()
  for (const part of ['T2050400','T2050410','T3330727']){
    await page.locator('#number-search').fill(part)
    const first=page.locator('#oem-list article').first()
    assert.equal(await first.getAttribute('data-number'),part,'exact part number precedes references in notes')
    if(part==='T2050410'){
      assert.match(await first.innerText(),/車体に残す/)
      assert.equal(await first.locator('a[href*="cad.html"]').count(),0)
    }
  }
  await page.keyboard.press('Escape')
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url.href, {waitUntil: 'domcontentloaded'})
  await page.locator('#loading').waitFor({state: 'hidden', timeout: 90000})

  async function checkTray(keys, label, expectedValues) {
    await act(page, 'step-tray').click()
    const tray = page.locator('dialog[open]')
    const inputs = tray.locator('.tray-current input[data-key]')
    const actualKeys = await inputs.evaluateAll(nodes => nodes.map(node => node.dataset.key))
    assert.deepEqual(actualKeys, keys, `${label}: current tray fastener IDs/order`)
    if (expectedValues) {
      for (const [key, value] of Object.entries(expectedValues)) {
        assert.equal(await tray.locator(`.tray-current input[data-key="${key}"]`).inputValue(), value,
          `${label}: saved note for ${key}`)
      }
    } else {
      await tray.locator(`.tray-current input[data-key="${keys[0]}"]`).fill('chain310-test-rear')
      await tray.locator(`.tray-current input[data-key="${keys[1]}"]`).fill('chain310-test-front')
    }
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({state: 'hidden'})
  }

  for (const phase of ['off', 'on']) {
    if (phase === 'on') {
      // A direct phase link must land on installation chapter one.
      const direct = new URL(url)
      direct.search = '?guide=chain&phase=on'
      await page.goto(direct.href, {waitUntil: 'domcontentloaded'})
      await page.locator('#loading').waitFor({state: 'hidden', timeout: 90000})
      assert.equal((await page.locator('.text h2').innerText()).trim(), stepById(expectedIds.on[0]).title,
        'direct install link starts at chapter one')
    }

    const ids = expectedIds[phase]
    const chapterSet = films.phases[phase]
    assert.equal(chapterSet.chapters.length, ids.length, `${phase}: chapter count`)
    assert.equal(await page.locator('.segments i').count(), ids.length, `${phase}: visible work-step count`)

    for (let index = 0; index < ids.length; index++) {
      const id = ids[index]
      const expected = stepById(id)
      const chapter = chapterSet.chapters[index]
      assert(expected, `missing procedure step ${id}`)
      assert.equal(chapter.id, id, `${phase} chapter ${index + 1}: ID`)
      assert.equal(chapter.title, expected.title, `${id}: chapter title`)
      const duration = chapter.frameCount / films.fps
      assert(Math.abs(duration - expectedSeconds[phase][index]) <= 1 / films.fps,
        `${id}: chapter duration ${duration}s, expected ${expectedSeconds[phase][index]}s`)
      assert.equal((await page.locator('.text h2').innerText()).trim(), expected.title, `${id}: selected step`)
      assert.equal((await page.locator('.text .instruction').innerText()).trim(), expected.body,
        `${id}: displayed instruction`)
      assert.equal((await page.locator('.text .warning span').innerText()).trim(), expected.note,
        `${id}: displayed caution`)

      if (phase === 'off' && index === 1) {
        await checkTray(['ex-fend-chain-L-0', 'ex-fend-chain-L-1'], id)
      }
      if (phase === 'on' && (index === 1 || index === 2)) {
        await checkTray(['ex-fend-chain-L-0', 'ex-fend-chain-L-1'], id, {
          'ex-fend-chain-L-0': 'chain310-test-rear',
          'ex-fend-chain-L-1': 'chain310-test-front',
        })
      }

      // Exercise actual chapter playback for the requested representative steps.
      const shouldPlay = phase === 'off' ? index === 1 : index === 1 || index === 2
      if (shouldPlay) {
        await act(page, 'movie').click()
        const video = page.locator('dialog video')
        const start = chapter.startFrame / films.fps
        await page.waitForFunction(time => {
          const element = document.querySelector('dialog video')
          return element?.readyState >= 2 && !element.paused && !element.seeking &&
            element.currentTime >= time - 0.25 && element.currentTime < time + 2.5
        }, start, {timeout: 20000})
        const [path, position, videoDuration, error] = await video.evaluate(element => [
          new URL(element.currentSrc).pathname, element.currentTime, element.duration, element.error?.code ?? 0,
        ])
        assert(path.endsWith(`/media/guides/chain/${phase}.mp4`), `${id}: wrong MP4 ${path}`)
        assert(position >= start - 0.25 && position < start + 2.5, `${id}: wrong seek ${position}s near ${start}s`)
        assert.equal(error, 0, `${id}: media error`)
        assert(Math.abs(videoDuration - chapterSet.frames / films.fps) < 0.5,
          `${phase}: video duration ${videoDuration}s`)
        assert.equal(await page.locator('dialog select[aria-label="動画の工程"]').inputValue(), String(index),
          `${id}: selected video chapter`)
        assert.equal((await page.locator('dialog .film-action').innerText()).trim(), expected.body,
          `${id}: video body`)
        assert.equal((await page.locator('dialog .film-note').innerText()).trim(), expected.note,
          `${id}: video caution`)
        await page.keyboard.press('Escape')
        await page.locator('dialog[open]').waitFor({state: 'hidden'})
        assert.equal((await page.locator('.text h2').innerText()).trim(), expected.title,
          `${id}: selected step changed after closing video`)
        console.log(`PASS ${phase} ${index + 1}/${ids.length} ${id}: chapter playback at ${position.toFixed(2)}s`)
      }

      // The fourth step concerns the final check; the shared-joint sequence
      // belongs to chapter three, so inspect it before advancing.
      if (phase === 'on' && (index === 1 || index === 2)) {
        const step = expected
        const globalTimes = index === 1
          ? [[0.39, '1 / 2　後ろ・仮掛け'], [0.55, '2 / 2　前・仮掛け']]
          : [[0.71, '1 / 2　後ろ・本締め'], [0.87, '2 / 2　前・本締め']]
        const cueTexts = []
        for (const [globalTime, text] of globalTimes) {
          const localValue = Math.round((globalTime - step.clip.from) / (step.clip.to - step.clip.from) * 1000)
          await page.locator('#time').evaluate((input, value) => {
            input.value = String(value)
            input.dispatchEvent(new Event('input', {bubbles: true}))
          }, localValue)
          await page.waitForFunction(expected => document.querySelector('#joint-action')?.textContent?.trim() === expected, text)
          cueTexts.push((await page.locator('#joint-action').innerText()).trim())
          assert.equal(await page.locator('#time').inputValue(), String(localValue), `seek value ${localValue}`)
        }
        assert.notEqual(cueTexts[0], cueTexts[1], `${id}: each fastener must have its own action cue`)
        console.log(`PASS joint cues in ${id}: ${cueTexts.join(' → ')}`)
      }

      if (index + 1 < ids.length) await act(page, 'next').click()
    }
  }
  assert.deepEqual(errors, [], 'page errors')
} finally {
  await browser.close()
}
