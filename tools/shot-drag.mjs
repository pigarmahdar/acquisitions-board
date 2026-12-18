// Usage: node tools/shot-drag.mjs [baseUrl]
// Verifies the curatorial drag model (there is no grading anymore):
// a card dropped onto/near a deck stays where it was dropped — even a
// colour-illegal pairing — can be dragged away again, and double-click
// still peeks the dossier. Deck positions are read from the editor so the
// test survives layout changes. Screenshots: /tmp/board-d-*.png
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:5173/'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.goto(base, { waitUntil: 'networkidle' })
await page.waitForTimeout(6000)

await page.getByRole('button', { name: '13 Dec' }).click()
await page.waitForTimeout(2500)

const read = (name) => page.evaluate((name) => {
  const s = window.__editor.getCurrentPageShapes().find((sh) => sh.props.name === name)
  return { x: Math.round(s.x), y: Math.round(s.y), v: s.props.verdict }
}, name)

const deckBox = (key) => page.evaluate((key) => {
  const e = window.__editor
  const s = e.getCurrentPageShapes().find((sh) => sh.type === 'deck' && sh.props.key === key)
  return { x: s.x, y: s.y, w: s.props.w, h: s.props.h }
}, key)

const centreInDeck = (name, key) => page.evaluate(([name, key]) => {
  const e = window.__editor
  const c = e.getCurrentPageShapes().find((sh) => sh.props.name === name)
  const d = e.getCurrentPageShapes().find((sh) => sh.type === 'deck' && sh.props.key === key)
  const cx = c.x + c.props.w / 2, cy = c.y + c.props.h / 2
  return cx >= d.x && cx <= d.x + d.props.w && cy >= d.y && cy <= d.y + d.props.h
}, [name, key])

// place a card at a page point, then frame a camera target at zoom 1
const stage = (name, x, y, frame) => page.evaluate(([name, x, y, frame]) => {
  const e = window.__editor
  const s = e.getCurrentPageShapes().find((sh) => sh.props.name === name)
  e.updateShape({ id: s.id, type: 'card', x, y })
  const f = frame ?? { x: x + 75, y: y + 105 }
  e.zoomToBounds({ x: f.x - 300, y: f.y - 300, w: 600, h: 600 }, {
    targetZoom: 1,
    animation: { duration: 200 },
  })
}, [name, x, y, frame])

const dragTo = async (cardName, deckKey) => {
  await page.waitForTimeout(700)
  const card = page.locator(`img[alt="${cardName}"]`).first()
  const deck = page.locator(`img[alt="${(await page.evaluate((k) => {
    const s = window.__editor.getCurrentPageShapes().find((sh) => sh.type === 'deck' && sh.props.key === k)
    return s.props.commander
  }, deckKey))}"]`).first()
  const cb = await card.boundingBox()
  const db = await deck.boundingBox()
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2)
  await page.mouse.down()
  await page.mouse.move(db.x + db.width / 2, db.y + db.height / 2, { steps: 25 })
  await page.mouse.up()
  await page.waitForTimeout(600)
}

const eluge = await deckBox('eluge')
const morophon = await deckBox('morophon')

// 1) no grading: Boil (R) dropped onto Eluge (mono-U) simply stays there
await stage('Boil', eluge.x + 10, eluge.y - 290,
  { x: eluge.x + eluge.w / 2, y: eluge.y + eluge.h / 2 })
await dragTo('Boil', 'eluge')
console.log('drop on eluge:', JSON.stringify(await read('Boil')),
  'centre in deck:', await centreInDeck('Boil', 'eluge'), "(want centre=true, v:'')")
await page.screenshot({ path: '/tmp/board-d-1-stays.png' })

// 2) the visitor's call can change: drag it away again, onto Morophon
await stage('Boil', morophon.x + 10, morophon.y - 290,
  { x: morophon.x + morophon.w / 2, y: morophon.y + morophon.h / 2 })
await dragTo('Boil', 'morophon')
console.log('moved to morophon:', JSON.stringify(await read('Boil')),
  'centre in deck:', await centreInDeck('Boil', 'morophon'), "(want centre=true, v:'')")
await page.screenshot({ path: '/tmp/board-d-2-moved.png' })

// 3) double-click peek (dossier renders while editing). Stage the card clear
// of the pile first: in a random jumble it may sit under a neighbour, and a
// buried card's img can't receive the dblclick.
await stage('Back to Basics', 1800, 350, { x: 1875, y: 455 })
await page.waitForTimeout(700)
await page.locator('img[alt="Back to Basics"]').dblclick()
await page.waitForTimeout(500)
console.log('editing after dblclick:', await page.evaluate(() => {
  const e = window.__editor
  const id = e.getEditingShapeId()
  return id ? e.getShape(id)?.props?.name : null
}), "(want 'Back to Basics')")
await page.screenshot({ path: '/tmp/board-d-3-flip.png' })

await browser.close()
console.log('done')
