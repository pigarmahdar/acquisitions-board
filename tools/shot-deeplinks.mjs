// Usage: node tools/shot-deeplinks.mjs [baseUrl]
// Verifies the layered-on experiences: deep links (?haul=&theme=&card=&deck=,
// slugs ok), dossier auto-open, search fly-to (incl. cross-haul), copy-link
// URL contents, and the reset-board escape hatch. Screenshots: /tmp/board-x-*.png
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:5173/'
const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  permissions: ['clipboard-read', 'clipboard-write'],
})
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))

const editingName = () => page.evaluate(() => {
  const e = window.__editor
  const id = e.getEditingShapeId()
  return id ? e.getShape(id)?.props?.name : null
})
const pageName = () => page.evaluate(() => window.__editor.getCurrentPage().name)
const pillText = () => page.locator('.case-switch button').first().textContent()

// 1) deep link to a card (Dec haul): lands on that page, dossier open, URL kept
await page.goto(new URL('?haul=2026-12-13&card=Boil', base).toString(), { waitUntil: 'networkidle' })
await page.waitForTimeout(5000)
console.log('card link: page =', await pageName(), '(want 2026-12-13)')
console.log('card link: dossier =', await editingName(), "(want 'Boil')")
console.log('card link: url =', page.url())
await page.screenshot({ path: '/tmp/board-x-1-cardlink.png' })

// 2) slug form + date pill regression (was rendering 26 Nov west of UTC)
await page.goto(new URL('?card=boil', base).toString(), { waitUntil: 'networkidle' })
await page.waitForTimeout(5000)
console.log('slug link: dossier =', await editingName(), "(want 'Boil')")
console.log('date pill:', await pillText(), "(want '27 Nov')")

// 3) theme deep link dims non-matching cards and survives in the URL
await page.goto(new URL('?haul=2026-12-13&theme=' + encodeURIComponent('Lock pieces'), base).toString(), { waitUntil: 'networkidle' })
await page.waitForTimeout(5000)
const opacities = await page.evaluate(() => {
  const cs = window.__editor.getCurrentPageShapes().filter((s) => s.type === 'card')
  return {
    lock: cs.filter((s) => s.props.theme === 'Lock pieces').every((s) => s.opacity === 1),
    otherDimmed: cs.filter((s) => s.props.theme !== 'Lock pieces').every((s) => s.opacity === 0.12),
  }
})
console.log('theme link:', JSON.stringify(opacities), '(want lock=true otherDimmed=true)')
console.log('theme link: url =', page.url())
await page.screenshot({ path: '/tmp/board-x-2-theme.png' })

// 4) deck deep link flies to the deck frame
await page.goto(new URL('?deck=eluge', base).toString(), { waitUntil: 'networkidle' })
await page.waitForTimeout(5000)
const selected = await page.evaluate(() => {
  const sel = window.__editor.getSelectedShapes()
  return sel.map((s) => `${s.type}:${s.props.deckName ?? s.props.name}`)
})
console.log('deck link: selected =', JSON.stringify(selected), "(want deck:Island, Pass)")
await page.screenshot({ path: '/tmp/board-x-3-decklink.png' })

// 5) search: type a Dec-only card while on the Nov case -> flies + dossier
await page.goto(base, { waitUntil: 'networkidle' })
await page.waitForTimeout(5000)
await page.locator('.board-search input').fill('Back to Basics')
await page.waitForTimeout(400)
await page.locator('.search-results button').first().click()
await page.waitForTimeout(2500)
console.log('search: page =', await pageName(), '(want 2026-12-13)')
console.log('search: dossier =', await editingName(), "(want 'Back to Basics')")
await page.screenshot({ path: '/tmp/board-x-4-search.png' })

// 6) copy link to this view: after focusing a card, clipboard holds a card deep link
await page.getByRole('button', { name: 'copy link to this view' }).click()
await page.waitForTimeout(600)
const clip = await page.evaluate(() => navigator.clipboard.readText())
console.log('copy link to this view clipboard:', clip)
console.log('copy link to this view ok:', clip.includes('card=Back+to+Basics') || clip.includes('card=Back%20to%20Basics'))

// 7) reset board: drag a card far away, reset twice (confirm), shapes rebuilt
// and cards re-scattered in the middle (spread centre = ring centre 1800,1400)
await page.evaluate(() => {
  const e = window.__editor
  const s = e.getCurrentPageShapes().find((sh) => sh.props.name === 'Back to Basics')
  e.updateShape({ id: s.id, type: 'card', x: s.x + 900, y: s.y + 500 })
})
await page.waitForTimeout(400)
await page.getByRole('button', { name: 'reset board' }).click()
await page.getByRole('button', { name: /reset — sure/ }).click()
await page.waitForTimeout(2500)
const afterReset = await page.evaluate(() => {
  const shapes = window.__editor.getCurrentPageShapes()
  const cs = shapes.filter((s) => s.type === 'card')
  const ds = shapes.filter((s) => s.type === 'deck')
  const dists = cs.map((c) => Math.hypot(c.x + c.props.w / 2 - 1800, c.y + c.props.h / 2 - 1400))
  return {
    count: cs.length,
    decks: ds.length,
    strings: shapes.filter((s) => s.meta?.part === 'string').length,
    maxDistFromCentre: Math.round(Math.max(...dists)),
    allVerdictEmpty: cs.every((c) => !c.props.verdict),
  }
})
console.log('reset:', JSON.stringify(afterReset), '(want count=44, decks=12, strings=0, maxDist<600, allVerdictEmpty=true)')
await page.screenshot({ path: '/tmp/board-x-5-reset.png' })

// 8) intro card: fresh context shows it, dismiss sticks
const ctx2 = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
const page2 = await ctx2.newPage()
await page2.goto(base, { waitUntil: 'networkidle' })
await page2.waitForTimeout(5000)
console.log('intro visible:', await page2.locator('.intro-card').isVisible().catch(() => false), '(want true)')
await page2.screenshot({ path: '/tmp/board-x-6-intro.png' })

// 9) pre-CDN persisted board: old local image paths refresh to CDN urls on reload
await page2.evaluate(() => {
  const e = window.__editor
  const card = e.getCurrentPageShapes().find((s) => s.type === 'card')
  const deck = e.getCurrentPageShapes().find((s) => s.type === 'deck')
  e.updateShape({ id: card.id, type: 'card', props: { image: 'assets/cards/2026-11-27/old-local.jpg' } })
  e.updateShape({ id: deck.id, type: 'deck', props: { portrait: 'assets/commanders/old-local-art.jpg' } })
})
await page2.waitForTimeout(2500) // let tldraw flush to IndexedDB
await page2.reload({ waitUntil: 'networkidle' })
await page2.waitForTimeout(6000)
const migrated = await page2.evaluate(() => {
  const shapes = window.__editor.getCurrentPageShapes()
  const cards = shapes.filter((s) => s.type === 'card')
  const decks = shapes.filter((s) => s.type === 'deck')
  const broken = [...document.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth === 0).length
  return {
    allCardCdn: cards.every((s) => s.props.image.startsWith('https://cards.scryfall.io/')),
    allDeckCdn: decks.every((s) => s.props.portrait.startsWith('https://cards.scryfall.io/')),
    brokenImgs: broken,
  }
})
console.log('cdn migration:', JSON.stringify(migrated), '(want all true / 0)')

await browser.close()
console.log('done')
