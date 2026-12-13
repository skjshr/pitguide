import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const target = new URL(process.env.PITGUIDE_URL ??
  'http://127.0.0.1:8033/triumph/daytona-675r/2014/side/')
target.pathname = target.pathname.replace(/\/+$/, '')
if (!target.pathname.endsWith('/side')) target.pathname += '/side'
target.pathname += '/'
target.search = ''
const url = target.href
assert.ok(['localhost', '127.0.0.1', '[::1]', 'pitguide.skjshr.com'].includes(target.hostname),
  `initial-access test must use the local preview or PITGUIDE_URL: ${url}`)

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: process.env.PITGUIDE_SOFTWARE === '1'
    ? ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader']
    : [],
})

async function waitFor(promise, timeoutMs, label) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), timeoutMs) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function seekTo(page, fraction) {
  const slider = page.locator('#time')
  await slider.waitFor({ state: 'visible' })
  const box = await slider.boundingBox()
  assert.ok(box && box.width > 60, 'timeline should have a usable hit area before CAD is ready')
  const before = await slider.inputValue()
  await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2)
  await page.waitForFunction(previous => {
    const input = document.querySelector('#time')
    return input && input.value !== previous
  }, before)
  return Number(await slider.inputValue()) / 1000
}

function freshContext(viewport) {
  return browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
}

async function trackDrawCalls(page) {
  await page.addInitScript(() => {
    window.__pitguideDrawCalls = 0
    for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
      const type = window[name]
      if (!type) continue
      for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const original = type.prototype[method]
        if (typeof original !== 'function') continue
        type.prototype[method] = function (...args) {
          window.__pitguideDrawCalls++
          return original.apply(this, args)
        }
      }
    }
  })
}

function capturePageErrors(page, errors) {
  page.on('pageerror', error => errors.push(error.message))
}

try {
  {
    const context = await freshContext({ width: 390, height: 844 })
    let releaseCad
    let released = false
    const cadGate = new Promise(resolve => { releaseCad = resolve })
    const heldCad = []
    const errors = []

    try {
      const page = await context.newPage()
      page.setDefaultTimeout(20_000)
      await trackDrawCalls(page)
      capturePageErrors(page, errors)
      await page.route('**/cad/**', async route => {
        heldCad.push(route.request().url())
        if (heldCad.length === 1) signalFirstCad()
        if (!released) await cadGate
        await route.continue()
      })

      let signalFirstCad
      const sawCad = new Promise(resolve => { signalFirstCad = resolve })
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await page.locator('[data-action="start"]').waitFor({ state: 'visible' })
      await waitFor(sawCad, 30_000, 'initial CAD request')
      await page.locator('#loading').waitFor({ state: 'visible' })
      assert.ok(heldCad.some(file => /\/cad\//.test(new URL(file).pathname)),
        `${url}: CAD requests should remain held before the 3D model is assembled`)
      assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), false,
        'the test context must not be controlled by a service worker')

      const initialTitle = await page.title()
      await page.locator('[data-action="prepare"]').click()
      assert.equal(await page.locator('#sheet h2').innerText(), '作業前の準備',
        `${url}: preparation dialog should open while CAD is pending`)
      assert.ok((await page.locator('#sheet').innerText()).includes('サイド・アンダー'),
        `${url}: preparation should describe the selected side guide`)
      await page.locator('#sheet [data-action="close"]').click()
      assert.equal(await page.title(), initialTitle)

      await page.locator('[data-action="start"]').click()
      const firstStep = await page.locator('.text h2').innerText()
      const nextStepButton = page.locator('[data-action="next"]')
      await nextStepButton.focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(title => document.querySelector('.text h2')?.textContent !== title, firstStep)
      const selectedStep = await page.locator('.text h2').innerText()
      assert.notEqual(selectedStep, firstStep, `${url}: step navigation should work before model load`)
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.text h2')), true,
        `${url}: keyboard next should focus the new step heading`)

      const backStepButton = page.locator('[data-action="back"]')
      await backStepButton.focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(title => document.querySelector('.text h2')?.textContent !== title, selectedStep)
      assert.equal(await page.locator('.text h2').innerText(), firstStep,
        `${url}: keyboard back should restore the previous step`)
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.text h2')), true,
        `${url}: keyboard back should focus the restored step heading`)

      await page.locator('[data-action="steps"]').click()
      const stepDialog = page.getByRole('dialog', { name: '工程一覧' })
      await stepDialog.waitFor({ state: 'visible' })
      const currentStep = page.locator('#sheet [data-action="jump"][aria-current="step"]')
      assert.equal(await currentStep.count(), 1,
        `${url}: step list should expose exactly one current step`)
      assert.equal(await currentStep.getAttribute('data-value'), '0',
        `${url}: current step in the list should match the first procedure`)
      const jumpSecondStep = page.locator('#sheet [data-action="jump"][data-value="1"]')
      await jumpSecondStep.focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(title => document.querySelector('.text h2')?.textContent !== title, firstStep)
      assert.equal(await page.locator('.text h2').innerText(), selectedStep,
        `${url}: Enter on a step-list item should open its procedure`)
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.text h2')), true,
        `${url}: step-list navigation should focus the new step heading`)
      await page.locator('#step-preview').waitFor({ state: 'visible' })
      const priorSeek = await seekTo(page, 0.62)
      assert.ok(priorSeek > 0.1 && priorSeek < 0.9,
        `${url}: pending-model seek should move to an intermediate position`)
      await page.locator('#speed').click()
      await page.locator('#speed').selectOption('2')
      assert.equal(await page.locator('#speed').inputValue(), '2',
        `${url}: playback speed should be selectable before model load`)
      assert.equal(Number(await page.locator('#time').inputValue()) / 1000, priorSeek,
        `${url}: selected seek position should remain while CAD is pending`)

      await page.locator('[data-action="next"]').click()
      const movieStep = await page.locator('.text h2').innerText()
      assert.notEqual(movieStep, selectedStep, `${url}: changing step should select a new procedure`)
      assert.equal(await page.locator('#time').inputValue(), '0',
        `${url}: a new step must not inherit the previous step's seek position`)
      assert.equal(await page.locator('#speed').inputValue(), '2',
        `${url}: selected speed should persist across steps`)
      const preparedTime = await seekTo(page, 0.4)
      const preparedTimeValue = await page.locator('#time').inputValue()
      assert.ok(preparedTime > 0.1 && preparedTime < 0.9,
        `${url}: current step should retain its own pending-model seek`)
      assert.equal(await page.locator('[data-action="preview-movie"]').innerText()
        .then(text => text.includes('この工程から動画を再生')), true,
      `${url}: the pending-model step should offer a separate current-step movie action`)

      const expectedChapter = await page.evaluate(title => {
        const movie = window.pitMovies
        const chapters = movie?.phases?.off?.chapters ?? []
        const index = chapters.findIndex(chapter => chapter.title === title)
        return index < 0 ? null : { index, time: chapters[index].startFrame / movie.fps }
      }, movieStep)
      assert.ok(expectedChapter, `${url}: selected step should exist in the off-video chapter list`)

      // Keep the original whole-movie action available while adding the
      // per-step shortcut.
      const videoButton = page.locator('[data-action="movie"]')
      await videoButton.waitFor({ state: 'visible' })
      const fullMovieResponse = page.waitForResponse(response =>
        new URL(response.url()).pathname.endsWith('/media/off.mp4'), { timeout: 30_000 })
      await videoButton.click()
      const fullMovieStatus = (await fullMovieResponse).status()
      assert.ok([200, 206].includes(fullMovieStatus),
        `${url}: full MP4 should remain accessible while CAD requests remain pending, got ${fullMovieStatus}`)
      assert.equal(await page.locator('#sheet video').count(), 1)
      await page.locator('#sheet [data-action="close"]').click()
      assert.equal(await page.locator('#sheet').evaluate(dialog => dialog.open), false)
      assert.equal(await page.locator('.text h2').innerText(), movieStep,
        `${url}: closing the full MP4 dialog should preserve the selected step`)
      assert.equal(await page.locator('#time').inputValue(), preparedTimeValue,
        `${url}: closing the full MP4 dialog should preserve the prepared seek position`)

      const stepMovie = page.locator('[data-action="preview-movie"]')
      await stepMovie.focus()
      await stepMovie.click()
      const video = page.locator('#sheet video')
      await video.waitFor({ state: 'visible' })
      await page.waitForFunction(({ index, time, title }) => {
        const select = document.querySelector('#sheet .film select')
        const element = document.querySelector('#sheet video')
        return select && select.selectedIndex === index &&
          select.selectedOptions[0]?.textContent?.includes(title) && element && element.readyState >= 1 &&
          Math.abs(element.currentTime - time) < 1.5
      }, { ...expectedChapter, title: movieStep })
      await page.waitForFunction(() => {
        const element = document.querySelector('#sheet video')
        return element && !element.paused && element.currentTime > 0
      }, null, { timeout: 30_000 })
      assert.equal(await page.locator('#sheet .film-action').innerText(),
        await page.locator('.text .instruction').innerText(),
      `${url}: per-step movie should show the selected procedure body`)

      const drawsBeforeRelease = await page.evaluate(() => window.__pitguideDrawCalls)
      const videoTimeBeforeRelease = await video.evaluate(element => element.currentTime)

      released = true
      releaseCad()
      await page.waitForTimeout(1_000)
      await page.locator('#loading').waitFor({ state: 'visible' })
      assert.equal(await page.locator('#sheet').evaluate(dialog => dialog.open), true,
        `${url}: movie dialog should remain open while playback has priority`)
      assert.equal(await page.locator('.text h2').innerText(), movieStep,
        `${url}: procedure behind the movie should remain on the chosen step`)
      assert.ok(await video.evaluate(element => element.currentTime) > videoTimeBeforeRelease + 0.5,
        `${url}: video should keep progressing while CAD is released`)
      await page.locator('#sheet [data-action="close"]').click()
      assert.equal(await page.locator('#sheet').evaluate(dialog => dialog.open), false)
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('[data-action="preview-movie"]')), true,
        `${url}: closing the step movie should return focus to its invocation button while CAD is pending`)
      await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90_000 })
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('[data-action="movie"]')), true,
        `${url}: focus on the current-step movie action should move to the MP4 control when CAD is ready`)
      await page.waitForFunction(before => window.__pitguideDrawCalls > before, drawsBeforeRelease,
        { timeout: 30_000 })
      const canvas = await page.locator('#gl').evaluate(element => ({
        width: element.width,
        height: element.height,
        webgl: Boolean(element.getContext('webgl2') || element.getContext('webgl')),
      }))
      assert.ok(canvas.width > 0 && canvas.height > 0 && canvas.webgl,
        `${url}: the released model should leave a usable WebGL canvas`)
      assert.equal(await page.locator('.text h2').innerText(), movieStep,
        `${url}: loading the model must not reset the user's selected step`)
      assert.equal(await page.locator('#time').inputValue(), preparedTimeValue,
        `${url}: loading and closing the movie must preserve the selected paused pose`)
      assert.equal(await page.locator('#speed').inputValue(), '2',
        `${url}: loading CAD must preserve the selected playback speed`)
      assert.equal(await page.locator('[data-action="play"]').getAttribute('aria-label'), '再生',
        `${url}: CAD completion must not start 3D playback without a new user action`)
      await page.waitForTimeout(200)
      assert.equal(await page.locator('#time').inputValue(), preparedTimeValue,
        `${url}: prepared time should remain paused after model completion`)
      assert.deepEqual(errors, [], `${url}: browser page errors occurred`)
      console.log('PASS initial access:', url, `${heldCad.length} CAD request(s) held`,
        'pre-ready seek/speed, step reset, full and step MP4, CAD release during video, paused pose restored')
    } finally {
      if (!released) {
        released = true
        releaseCad()
      }
      await context.close()
    }
  }

  {
    const directContext = await freshContext({ width: 390, height: 844 })
    const pageErrors = []
    const cadRequests = []
    const studioRequests = []
    let signalCad
    const sawCad = new Promise(resolve => { signalCad = resolve })

    try {
      const page = await directContext.newPage()
      page.setDefaultTimeout(30_000)
      await trackDrawCalls(page)
      capturePageErrors(page, pageErrors)
      page.on('request', request => {
        const pathname = new URL(request.url()).pathname
        if (/\/cad\//.test(pathname)) { cadRequests.push(request.url()); signalCad() }
        if (/(?:^|\/)(?:studio|frame)-[^/]*\.js(?:$|[?#])/i.test(request.url())) studioRequests.push(request.url())
      })

      const directUrl = new URL(url)
      directUrl.searchParams.set('film', 'fairing-hook-off-l')
      await page.goto(directUrl.href, { waitUntil: 'domcontentloaded' })
      const video = page.locator('#sheet video')
      await video.waitFor({ state: 'visible' })
      await page.locator('#sheet').waitFor({ state: 'visible' })
      const expectedChapter = await page.evaluate(() => {
        const movie = window.pitMovies
        const chapters = movie?.phases?.off?.chapters ?? []
        const index = chapters.findIndex(chapter => chapter.id === 'fairing-hook-off-l')
        return index < 0 ? null : { index, time: chapters[index].startFrame / movie.fps }
      })
      assert.ok(expectedChapter, `${directUrl.href}: direct video chapter must exist`)
      await page.waitForFunction(({ index, time }) => {
        const select = document.querySelector('#sheet .film select')
        const element = document.querySelector('#sheet video')
        return select && select.selectedIndex === index && element && element.readyState >= 1 &&
          Math.abs(element.currentTime - time) < 1.5
      }, expectedChapter)
      // Setting currentTime jumps the clock to the chapter before the first
      // frame is decoded. Measure that wait separately from playback.
      await page.waitForFunction(start => {
        const element = document.querySelector('#sheet video')
        return element && !element.paused && !element.seeking &&
          element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA && element.currentTime > start
      }, expectedChapter.time, { timeout: 30_000 })
      const { playingAt, startedMs } = await video.evaluate(element =>
        ({ playingAt:element.currentTime, startedMs:Math.round(performance.now()) }))
      console.log('Direct chapter playback observed at', startedMs, 'ms from navigation')
      await page.waitForTimeout(600)
      assert.ok(await video.evaluate(element => element.currentTime) > playingAt,
        `${directUrl.href}: direct video should advance before CAD starts`)
      assert.deepEqual(cadRequests, [], `${directUrl.href}: CAD requests should wait until the movie closes`)
      assert.deepEqual(studioRequests, [], `${directUrl.href}: studio chunk should wait until the movie closes`)

      const drawsBeforeStudio = await page.evaluate(() => window.__pitguideDrawCalls)
      await page.locator('#sheet [data-action="close"]').click()
      await waitFor(sawCad, 30_000, 'CAD request after direct movie closes')
      assert.ok(cadRequests.length > 0, `${directUrl.href}: closing video should start CAD requests`)
      await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90_000 })
      await page.waitForFunction(before => window.__pitguideDrawCalls > before, drawsBeforeStudio,
        { timeout: 30_000 })
      const canvas = await page.locator('#gl').evaluate(element => ({
        width: element.width,
        height: element.height,
        webgl: Boolean(element.getContext('webgl2') || element.getContext('webgl')),
      }))
      assert.ok(canvas.width > 0 && canvas.height > 0 && canvas.webgl,
        `${directUrl.href}: CAD and WebGL should be ready after closing the movie`)
      assert.deepEqual(pageErrors, [], `${directUrl.href}: browser page errors occurred`)
      console.log('PASS direct film priority:', directUrl.href,
        'video advanced with no CAD/studio request; closing it then loaded and drew CAD')
    } finally {
      await directContext.close()
    }
  }
} finally {
  await browser.close()
}
