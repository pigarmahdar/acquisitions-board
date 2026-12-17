// Usage: node tools/shot-mobile.mjs [baseUrl]
// Mobile audit: portrait phone (390x844), small phone (360x640), landscape
// (844x390). Screenshots /tmp/board-m-*.png; prints panel rects + overlap
// checks and exercises tap interactions (spotlight, queue, search, case).
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:5173/'
const browser = await chromium.launch()

async function load({ width, height }, name, interact = false) {
  const ctx = await browser.newContext({
    viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.waitForTimeout(6000)

  const rects = await page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }
    }
    return {
      vw: innerWidth, vh: innerHeight,
      docOverflowX: document.documentElement.scrollWidth - innerWidth,
      top: pick('.board-top'), share: pick('.board-share'),
      spot: pick('.board-spotlight'), intro: pick('.intro-card'),
      shareBtns: [...document.querySelectorAll('.board-share button')].map((b) => Math.round(b.getBoundingClientRect().height)),
      spotScrollW: document.querySelector('.board-spotlight')?.scrollWidth,
      spotClientW: document.querySelector('.board-spotlight')?.clientWidth,
      toolbars: [...document.querySelectorAll('[class*="toolbar"], [class*="actions-menu"]')]
        .filter((el) => el.getBoundingClientRect().height > 0)
        .slice(0, 4)
        .map((el) => { const r = el.getBoundingClientRect(); return { cls: el.className.split(' ')[0], y: Math.round(r.y), bottom: Math.round(r.bottom), h: Math.round(r.height) } }),
    }
  })
  console.log(`\n== ${name} ${width}x${height} ==`)
  console.log(JSON.stringify(rects))
  const overlap = rects.top && rects.share &&
    rects.top.x < rects.share.right && rects.share.x < rects.top.right &&
    rects.top.y < rects.share.bottom && rects.share.y < rects.top.bottom
  console.log('top/share overlap:', overlap)
  await page.screenshot({ path: `/tmp/board-m-1-${name}.png` })

  if (interact) {
    const intro = page.locator('.intro-card .intro-close')
    if (await intro.isVisible().catch(() => false)) { await intro.tap(); await page.waitForTimeout(500) }
    await page.screenshot({ path: `/tmp/board-m-2-${name}-board.png` })

    // spotlight tap (second pill = first theme after search+label)
    const spotBtn = page.locator('.board-spotlight button').nth(1)
    console.log('spotlight btn:', await spotBtn.textContent())
    await spotBtn.tap().catch((e) => console.log('spotlight tap failed:', e.message.split('\n')[0]))
    await page.waitForTimeout(800)
    await page.screenshot({ path: `/tmp/board-m-3-${name}-spotlight.png` })

    // queue open
    await page.getByRole('button', { name: 'slot-first queue' }).tap()
    await page.waitForTimeout(600)
    const q = await page.locator('.board-queue').boundingBox().catch(() => null)
    console.log('queue rect:', q && { w: Math.round(q.width), h: Math.round(q.height), x: Math.round(q.x), y: Math.round(q.y) })
    await page.screenshot({ path: `/tmp/board-m-4-${name}-queue.png` })
    await page.getByRole('button', { name: 'slot-first queue' }).tap()
    await page.waitForTimeout(400)

    // search + tap result -> dossier should open on Dec page
    await page.locator('.board-search input').fill('Boil')
    await page.waitForTimeout(600)
    await page.screenshot({ path: `/tmp/board-m-5-${name}-search.png` })
    await page.locator('.search-results button').first().tap().catch((e) => console.log('search tap failed:', e.message.split('\n')[0]))
    await page.waitForTimeout(2500)
    const editing = await page.evaluate(() => {
      const e = window.__editor; const id = e.getEditingShapeId()
      return id ? e.getShape(id)?.props?.name : null
    })
    console.log('search result dossier:', editing, "(want 'Boil')")
    await page.screenshot({ path: `/tmp/board-m-6-${name}-dossier.png` })
  }
  await ctx.close()
}

await load({ width: 390, height: 844 }, 'iphone', true)
await load({ width: 360, height: 640 }, 'small')
await load({ width: 844, height: 390 }, 'landscape')

await browser.close()
console.log('done')
