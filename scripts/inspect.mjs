import { chromium } from '@playwright/test'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } })
page.on('pageerror', (e) => console.log(e.message))
await page.goto('http://localhost:5173')
await page.screenshot({ path: 'artifacts/home-desktop.png', fullPage: true })
console.log(await page.title())
await browser.close()
