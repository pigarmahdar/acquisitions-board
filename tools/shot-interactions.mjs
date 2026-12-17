// Usage: node tools/shot-interactions.mjs [baseUrl]
// Walks the main interactions and saves screenshots to /tmp/board-i-*.png
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:5173/'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.goto(base, { waitUntil: 'networkidle' })
await page.waitForTimeout(6000)

// dismiss the onboarding legend (fresh profiles) so its buttons don't
// shadow the HUD controls in role-based locators
const intro = page.locator('.intro-card .intro-close')
if (await intro.isVisible().catch(() => false)) await intro.click()

await page.screenshot({ path: '/tmp/board-i-1-nov.png' })

await page.getByRole('button', { name: '13 Dec' }).click()
await page.waitForTimeout(2500)
await page.screenshot({ path: '/tmp/board-i-2-dec.png' })

const spot = page.locator('.board-spotlight button').first()
console.log('spotlight:', await spot.textContent())
await spot.click()
await page.waitForTimeout(1200)
await page.screenshot({ path: '/tmp/board-i-3-spotlight.png' })

await page.getByRole('button', { name: 'slot-first queue' }).click()
await page.waitForTimeout(800)
await page.screenshot({ path: '/tmp/board-i-4-queue.png' })

await page.getByRole('button', { name: /noir|daylight/ }).click()
await page.waitForTimeout(1200)
await page.screenshot({ path: '/tmp/board-i-5-day.png' })

await browser.close()
console.log('done')
