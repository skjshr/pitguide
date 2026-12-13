import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'

const configured = new URL(process.env.PITGUIDE_URL ?? 'https://pitguide.skjshr.com/')
const homeUrl = new URL('/', configured.origin).href
const vehicle = JSON.parse(await readFile('vehicles/daytona-675r-2014/vehicle.json', 'utf8'))
const sidePath = vehicle.route + 'side/'
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu'],
})
const summaries = []

try {
  const discover = await browser.newContext({ serviceWorkers: 'block' })
  let links
  try {
    const page = await discover.newPage()
    page.setDefaultTimeout(30_000)
    const response = await page.goto(homeUrl, { waitUntil: 'domcontentloaded' })
    assert.ok(response && response.status() < 400, `garage returned HTTP ${response?.status()}`)
    const locator = page.locator('a[href*="/side/?film="]')
    await locator.first().waitFor({ state: 'visible' })
    assert.equal(await locator.count(), 2, 'garage should expose exactly the removal and installation film links')
    links = await locator.evaluateAll(anchors => anchors.map(anchor => ({
      href: anchor.href,
      label: anchor.innerText.trim(),
    })))
    for (const link of links) {
      const url = new URL(link.href)
      assert.equal(url.pathname, sidePath, `${link.label}: link should enter the side guide`)
      assert.ok(url.searchParams.has('film'), `${link.label}: direct chapter id is required`)
    }
  } finally {
    await discover.close()
  }

  for (const link of links) {
    const linkUrl = new URL(link.href)
    const id = linkUrl.searchParams.get('film')
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
      serviceWorkers: 'block',
    })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(30_000)
      const pageErrors = []
      const resourceRequests = []
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('request', request => resourceRequests.push({
        url: request.url(), time: Date.now(),
      }))

      await page.goto(homeUrl, { waitUntil: 'domcontentloaded' })
      // An existing visit to another course must not override the link.
      await page.evaluate(id => {
        const record = { last: { guide: 'screen', phase: 'on', step: 'screen-on-glass' },
          done: { 'side/off/seat': true }, notes: { 'view:side': 'L' } }
        localStorage.setItem('pitguide.progress.v1', JSON.stringify({version: 1, vehicles: { [id]: record }}))
      }, vehicle.id)
      const progressBefore = await page.evaluate(() => JSON.stringify(localStorage))
      await page.getByRole('link', { name: link.label, exact: true }).click()
      await page.waitForURL(url => url.pathname === sidePath && url.searchParams.get('film') === id)

      const expected = await page.evaluate(chapterId => {
        const movie = window.pitMovies
        if (!movie) return null
        for (const phase of ['off', 'on']) {
          const chapters = movie.phases[phase].chapters
          const index = chapters.findIndex(chapter => chapter.id === chapterId)
          if (index >= 0) return { phase, index, time: chapters[index].startFrame / movie.fps, title: chapters[index].title }
        }
        return null
      }, id)
      assert.ok(expected, `${link.label}: direct film id exists in the chapter index`)
      assert.equal(expected.index, 0, `${link.label}: link should open the first step in its phase`)
      assert.match(link.label, expected.phase === 'off' ? /外し|取り外し/ : /取り付け/,
        `${link.label}: label should match the chapter phase`)

      const video = page.locator('#sheet video')
      await video.waitFor({ state: 'visible' })
      await page.waitForFunction(({ phase, index, time, title }) => {
        const select = document.querySelector('#sheet .film select')
        const element = document.querySelector('#sheet video')
        return select?.selectedIndex === index && select.selectedOptions[0]?.textContent?.includes(title) &&
          element?.readyState >= 1 && element.muted && Math.abs(element.currentTime - time) < 1.5
      }, expected)
      await page.waitForFunction(() => {
        const element = document.querySelector('#sheet video')
        return element && !element.paused && element.currentTime > 0
      })
      const playbackStart = await video.evaluate(element => element.currentTime)
      await page.waitForTimeout(700)
      assert.ok(await video.evaluate(element => element.currentTime) > playbackStart,
        `${link.label}: selected first-step video should play`)

      const requestsDuringVideo = resourceRequests.map(item => new URL(item.url).pathname)
        .filter(path => /\/cad\//.test(path) || /\/(?:studio|frame)-[^/]+\.js$/i.test(path))
      assert.deepEqual(requestsDuringVideo, [], `${link.label}: no CAD, studio, or frame-worker request before closing video`)
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), progressBefore,
        `${link.label}: direct video should not change saved progress`)

      const closedAt = Date.now()
      await page.locator('#sheet [data-action="close"]').click()
      await page.locator('#loading').waitFor({ state: 'hidden', timeout: 120_000 })
      await page.waitForFunction(() => {
        const canvas = document.querySelector('#gl')
        return canvas && canvas.width > 0 && canvas.height > 0 &&
          (canvas.getContext('webgl2') || canvas.getContext('webgl'))
      })
      const requestsAfterClose = resourceRequests.filter(item => item.time >= closedAt)
      const runtimeRequests = requestsAfterClose.filter(item => /\/(?:studio|frame)-[^/]+\.js$/i.test(new URL(item.url).pathname))
      const cadRequests = requestsAfterClose.filter(item => /\/cad\//.test(new URL(item.url).pathname))
      assert.ok(runtimeRequests.some(item => /\/studio-[^/]+\.js$/i.test(new URL(item.url).pathname)),
        `${link.label}: studio import should resume after video closes`)
      assert.ok(cadRequests.length > 0, `${link.label}: CAD requests should start after video closes`)
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), progressBefore,
        `${link.label}: closing the video and preparing 3D should not mark work complete`)
      assert.deepEqual(pageErrors, [], `${link.label}: no uncaught page errors`)

      summaries.push({ label: link.label, id, phase: expected.phase, chapter: expected.title,
        videoPlayed: true, requestsDuringVideo: requestsDuringVideo.length,
        runtimeRequestsAfterClose: runtimeRequests.length, cadRequestsAfterClose: cadRequests.length,
        progressUnchanged: true })
      console.log(`PASS garage film ${expected.phase}: ${expected.title}; video preempts 3D requests`)
    } finally {
      await context.close()
    }
  }
  assert.deepEqual([...new Set(summaries.map(row => row.phase))].sort(), ['off', 'on'],
    'garage should link to one first-step film in each phase')
  console.log(JSON.stringify(summaries, null, 2))
} finally {
  await browser.close()
}
