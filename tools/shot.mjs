// Usage: node tools/shot.mjs <url> <out.png> [waitMs]
// Dev-verification helper: screenshots a page with headless Chromium.
import { chromium } from 'playwright'

const [url, out, waitMs = '6000'] = process.argv.slice(2)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('console', (m) => console.log('[console]', m.type(), m.text()))
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.goto(url, { waitUntil: 'networkidle' })
await page.waitForTimeout(Number(waitMs))
await page.screenshot({ path: out })
await browser.close()
console.log('saved', out)
