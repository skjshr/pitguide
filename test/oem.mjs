import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
const catalog=JSON.parse(await readFile('vehicles/daytona-675r-2014/oem.json','utf8'))
assert.equal(new Set(catalog.map(record=>record.number)).size,catalog.length)
await mkdir('.local/qa/oem',{recursive:true})

const url = process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
const base = new URL(url)
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'OEM UI test must target local preview')

const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, deviceScaleFactor: 1 })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-action="oem"]').first().waitFor({ state: 'visible' })
    await page.locator('[data-action="oem"]').first().click()
    const search = page.locator('#number-search')
    await search.waitFor({ state: 'visible' })

    await page.locator('#loading').waitFor({state:'hidden'})
    const cards=page.locator('#oem-list article')
    assert.equal(await cards.count(),catalog.length)
    for(const record of catalog){
      const item=page.locator('#oem-list article[data-number="'+record.number+'"]')
      assert.equal(await item.locator('a[href*="cad.html"]').count(),record.pieces.length,record.number+' link count')
      assert.equal(await item.locator('button[data-action="oem-guide"]').count(),record.guide===null?0:1)
      assert.match(record.source,/^https:\/\//)
    }
    await search.fill('テール')
    assert.equal(await cards.count(),8)
    const serial=page.locator('#oem-vin')
    await serial.fill('601622')
    assert.equal(await cards.count(),6)
    await serial.fill('601623')
    assert.equal(await cards.count(),8)
    await search.fill('2309446')
    assert.equal(await cards.count(),1)
    assert.equal(await cards.first().getAttribute('data-number'),'T2309584NW')
    assert.match(await page.locator('.moulding-note').innerText(),/成形|刻印/)
    await serial.fill('713761')
    assert.equal(await cards.count(),0)
    await serial.fill('')
    await search.fill('T2309585-NW')
    assert.equal(await cards.count(),1)
    assert.equal(await cards.first().locator('[data-action="oem-guide"]').getAttribute('data-value'),'tail')
    // A catalog reference can be useful even before it has a repair guide.
    await search.fill('マフラー')
    assert.equal(await cards.count(),2)
    const vin=page.locator('#oem-vin')
    await vin.fill('636141')
    assert.equal(await cards.count(),1)
    assert.equal(await cards.first().getAttribute('data-number'),'T2202081')
    await vin.fill('636142')
    assert.equal(await cards.count(),2)
    const jp=cards.filter({hasText:'日本仕様専用図'})
    assert.equal(await jp.getAttribute('data-number'),'T2203068')
    assert.match(await jp.innerText(),/仕向地/)
    assert.equal(await cards.locator('[data-action="oem-guide"],a[href*="cad.html"]').count(),0)
    await search.fill('上側カウル 右 White')
    await vin.fill('564947')
    assert.equal(await cards.count(),0)
    await vin.fill('６５７１３６')
    assert.equal(await cards.count(),1)
    assert.equal(await cards.first().getAttribute('data-number'),'T2309574-NW')
    await vin.fill('657137')
    assert.equal(await cards.count(),1)
    assert.equal(await cards.first().getAttribute('data-number'),'T2309644-NW')
    await page.screenshot({path:'.local/qa/oem/vin-320.png'})
    await vin.fill('')

    await search.fill('Ｔ２３０９４５８')
    assert.match(await page.locator('.moulding-note').innerText(),/注文品番は刻印だけでは確定できません/)
    assert.equal(await cards.count(),3)
    assert.equal(await cards.locator('a[href*="piece=upperR"]').count(),3)
    await vin.fill('657136')
    assert.equal(await cards.count(),1)
    assert.equal(await cards.first().getAttribute('data-number'),'T2309574-NW')
    await page.screenshot({path:'.local/qa/oem/marking-320.png'})
    await vin.fill('657137')
    await search.fill('2309458 White')
    assert.equal(await cards.count(),1)
    assert.equal(await cards.first().getAttribute('data-number'),'T2309644-NW')
    await search.fill('2309458 左')
    assert.equal(await cards.count(),0)
    await vin.fill('')

    // The four-stem repair kit is not a complete indicator assembly and has
    // no verified one-to-one front-side anchor. Switching to T2701036 must
    // lead to the mapped right-front indicator instead.
    await search.fill('T2701039')
    const stemKit = page.locator('#oem-list article[data-number="T2701039"]')
    await stemKit.waitFor({ state: 'visible' })
    assert.equal(await page.locator('#oem-list article').count(), 1)
    assert.equal(await stemKit.locator('.oem-number small').innerText(), '位置未確認')
    assert.match(await stemKit.locator('p').innerText(), /4本入り/)
    assert.equal(await stemKit.locator('a[href*="cad.html"]').count(), 0,
      'the four-stem kit must not point at a complete lamp or guessed side')

    await search.fill('T2701036')
    const rightIndicator = page.locator('#oem-list article[data-number="T2701036"]')
    await rightIndicator.waitFor({ state: 'visible' })
    assert.equal(await rightIndicator.locator('.oem-number small').innerText(), '右')
    assert.match(await rightIndicator.locator('p').innerText(), /後左の交換はこのガイド対象外/)
    assert.match(await rightIndicator.locator('[data-action="oem-step"][data-phase="off"]').innerText(), /前右灯体/)
    const rightIndicatorLink = rightIndicator.locator('a[href*="cad.html"]')
    assert.equal(await rightIndicatorLink.count(), 1)
    const rightIndicatorTarget = new URL(await rightIndicatorLink.getAttribute('href'), url)
    assert.equal(rightIndicatorTarget.searchParams.get('side'), 'R')
    assert.equal(rightIndicatorTarget.searchParams.get('piece'), 'blinkerR')
    await Promise.all([
      page.waitForURL(/cad\.html\?/),
      rightIndicatorLink.click(),
    ])
    await page.locator('#loading').waitFor({ state: 'hidden' })
    assert.equal(new URL(page.url()).searchParams.get('side'), 'R')
    assert.equal(new URL(page.url()).searchParams.get('piece'), 'blinkerR')
    assert.equal(await page.locator('#piece').inputValue(), 'blinkerR',
      'T2701036 should select the right-front indicator piece')

    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-action="oem"]').first().click()
    await page.locator('#number-search').fill('T2701037')
    const leftIndicator = page.locator('#oem-list article[data-number="T2701037"]')
    await leftIndicator.waitFor({ state: 'visible' })
    assert.match(await leftIndicator.locator('p').innerText(), /後右の交換はこのガイド対象外/)
    assert.match(await leftIndicator.locator('[data-action="oem-step"][data-phase="on"]').innerText(), /前左灯体/)

    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-action="oem"]').first().click()
    await page.locator('#number-search').waitFor({ state: 'visible' })
    // NFKC search should find a part number entered with full-width characters.
    await search.fill('Ｔ３７０１１７０')
    const rivet = page.locator('#oem-list article[data-number="T3701170"]')
    await rivet.waitFor({ state: 'visible' })
    assert.equal(await page.locator('#oem-list article').count(), 1,
      'the normalized exact number should narrow the results')
    const source = rivet.locator('a[target="_blank"]')
    assert.match(await source.getAttribute('href'), /^https:\/\//,
      'each result should link to a public HTTPS source')
    await rivet.locator('a[href*="cad.html"]').first().waitFor({state:'attached'})
    const cadLinks = await rivet.locator('a[href*="cad.html"]').evaluateAll(links =>
      links.map(link => Object.fromEntries(new URL(link.href).searchParams)))
    assert.deepEqual(cadLinks.map(link => [link.piece, link.side]).sort(),
      [['low-R-0', 'R'], ['low-R-1', 'R'], ['high-R-0', 'R'], ['high-R-1', 'R'],
        ['low-L-0', 'L'], ['low-L-1', 'L'], ['high-L-0', 'L'], ['high-L-1', 'L']].sort(),
      'the 3D shortcuts should preserve each mapped side and piece')
    await page.screenshot({path:'.local/qa/oem/rivet-320.png'})
    assert.ok(await page.locator('#sheet').evaluate(el=>el.scrollWidth<=el.clientWidth))

    // The left regulator/rectifier is a catalogued assembly, but the service
    // procedure's two multiplugs are not separately identified part numbers.
    await search.fill('T1305123')
    const regulator = page.locator('#oem-list article[data-number="T1305123"]')
    await regulator.waitFor({ state: 'visible' })
    assert.equal(await page.locator('#oem-list article').count(), 1)
    assert.match(await regulator.locator('.oem-number small').innerText(), /左/)
    assert.deepEqual(await regulator.locator('a[href*="cad.html"]').evaluateAll(links =>
      links.map(link => Object.fromEntries(new URL(link.href).searchParams))),
      [{part:'side',side:'L',piece:'regL'}], 'map only the left regulator body, never the two plugs')
    assert.match(await regulator.locator('p').innerText(), /マルチプラグ2個は別売部品番号として確認できません/)

    await search.fill('T1300048')
    const bracket = page.locator('#oem-list article[data-number="T1300048"]')
    await bracket.waitFor({ state: 'visible' })
    assert.equal(await cards.count(), 1)
    assert.match(await bracket.locator('p').innerText(), /金具を残す.*推定/)
    assert.deepEqual(await bracket.locator('a[href*="cad.html"]').evaluateAll(links =>
      links.map(link => Object.fromEntries(new URL(link.href).searchParams))),
      [{part:'side',side:'L',piece:'regulatorBracketL'}])

    const frameScrews = page.locator('#oem-list article[data-number="T3330726"]')
    await search.fill('T3330726')
    await frameScrews.waitFor({ state: 'visible' })
    const frameLinks = await frameScrews.locator('a[href*="cad.html"]').evaluateAll(links =>
      links.map(link => Object.fromEntries(new URL(link.href).searchParams)))
    assert.deepEqual(frameLinks.map(link => [link.piece, link.side]).sort(),
      [['two-R-0', 'R'], ['two-R-1', 'R'], ['two-L-0', 'L'], ['two-L-1', 'L']].sort(),
      'frame screw anchors should be mapped to the four EPC locations')
    const refs = page.locator('.oem-steps')
    await refs.locator('summary').click()
    assert.deepEqual(await refs.locator('b').allInnerTexts(), ['取り外し 11','取り外し 15','取り付け 5','取り付け 11'])
    assert.match(await refs.locator('div').first().innerText(), /右カウル/)
    await search.fill('T3330955')
    assert.equal(await refs.count(), 0, 'unlocated screw must not inherit nearby instructions')
    await search.fill('T3701170')
    await refs.locator('summary').click()
    assert.deepEqual(await refs.locator('b').allInnerTexts(), ['取り外し 6','取り外し 7','取り付け 14','取り付け 15'])
    await refs.evaluate(el=>el.scrollIntoView({block:'center'}))
    await page.screenshot({path:'.local/qa/oem/steps-320.png'})

    // Open an actual mapped piece at the smallest supported viewport.
    await Promise.all([
      page.waitForURL(/cad\.html\?/),
      rivet.locator('a[href*="piece=low-R-0"]').click(),
    ])
    await page.locator('#loading').waitFor({ state: 'hidden' })
    assert.equal(new URL(page.url()).searchParams.get('part'), 'rad')
    assert.equal(new URL(page.url()).searchParams.get('side'), 'R')
    assert.equal(new URL(page.url()).searchParams.get('piece'), 'low-R-0')
    assert.equal(await page.locator('#region').inputValue(), 'rad')
    assert.equal(await page.locator('#piece').inputValue(), 'low-R-0',
      'the destination CAD view should select the linked piece')

    // The guide shortcut selects a course from its start menu, never a mid-step.
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-action="oem"]').first().click()
    await page.locator('#number-search').fill('T3701170')
    await page.locator('#oem-list article[data-number="T3701170"] [data-action="oem-guide"]').click()
    await page.locator('[data-action="start"]').waitFor({ state: 'visible' })
    assert.match(await page.locator('[data-action="start"]').innerText(), /サイド・アンダー/)
    assert.equal(await page.locator('.text h2').count(), 0,
      'the OEM guide shortcut should not enter a procedure step')

    // A procedure part number should open the same search with that exact query.
    await page.locator('[data-action="start"]').click()
    for (let i = 0; i < 25; i++) {
      const number = page.locator('.partno[data-action="oem"]')
      if (await number.count()) break
      await page.locator('[data-action="next"]').click()
    }
    const stepPart = page.locator('.partno[data-action="oem"]')
    await stepPart.waitFor({ state: 'visible' })
    assert.match(await stepPart.innerText(), /T3701170/)
    await stepPart.click()
    await page.locator('#number-search').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#number-search').inputValue(), 'T3701170',
      'the procedure shortcut should search for its complete specified number')
    assert.ok(errors.length === 0, `browser errors: ${errors.join('; ')}`)
    console.log('OEM lookup, 320px mapped CAD selection, course shortcut and procedure shortcut: passed')
  } finally {
    await context.close()
  }
} finally {
  await browser.close()
}
