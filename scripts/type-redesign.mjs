import { chromium } from '@playwright/test'
const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: 1560, height: 1200 },
  deviceScaleFactor: 1.5,
})
await page.goto('http://localhost:5173/font-preview/hong-kong.html')
await page.evaluate(() => document.fonts.ready)
await page.screenshot({ path: 'artifacts/type-v2/hk-comparison.png', fullPage: true })
const c = await page.context().newCDPSession(page)
await c.send('DOM.enable')
await c.send('CSS.enable')
const { root } = await c.send('DOM.getDocument')
for (const s of ['.a h2', '.b h2', '.c h2', '.d h2']) {
  const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector: s })
  console.log(s, await c.send('CSS.getPlatformFontsForNode', { nodeId }))
}
for (const [width, name] of [
  [1440, 'desktop'],
  [390, 'mobile'],
]) {
  await page.setViewportSize({ width, height: width > 1000 ? 1080 : 844 })
  for (const [path, file] of [
    ['/', 'home'],
    ['/recipes', 'recipes'],
    ['/invite/saturday-table', 'invite'],
  ]) {
    await page.goto(`http://localhost:5173${path}`)
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `artifacts/type-v2/${file}-${name}.png`, fullPage: true })
  }
}
await browser.close()
