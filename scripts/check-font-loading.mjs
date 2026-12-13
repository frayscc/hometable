import { chromium } from '@playwright/test'
import fs from 'node:fs/promises'
const manifest = JSON.parse(await fs.readFile('public/fonts/open/manifest.json', 'utf8'))
const browser = await chromium.launch()
const results = []
try {
  for (const path of ['/', '/recipes', '/invite/saturday-table']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1080 } })
    const page = await context.newPage()
    const failed = []
    page.on('requestfailed', (r) => failed.push(r.url()))
    await page.goto(`http://localhost:5173${path}`)
    await page.locator('h1').first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    const resources = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((r) => r.name.includes('/fonts/open/') && r.name.endsWith('.woff2'))
        .map((r) => ({ file: r.name.split('/').pop(), bytes: r.encodedBodySize })),
    )
    const bytes = resources.reduce(
      (n, r) => n + (r.bytes || manifest.shards.find((s) => s.file === r.file)?.bytes || 0),
      0,
    )
    const c = await context.newCDPSession(page)
    await c.send('DOM.enable')
    await c.send('CSS.enable')
    const { root } = await c.send('DOM.getDocument')
    const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'h1' })
    const rendered = await c.send('CSS.getPlatformFontsForNode', { nodeId })
    results.push({ path, files: resources.map((r) => r.file), bytes, rendered, failed })
    if (path === '/') {
      await page.screenshot({ path: 'artifacts/open-home-desktop.png', fullPage: true })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: 'artifacts/open-home-mobile.png', fullPage: true })
    }
    await context.close()
  }
  console.log(
    JSON.stringify(
      {
        sourceBytes: manifest.sourceBytes,
        totalBytes: manifest.totalWoff2Bytes,
        shards: manifest.shards.length,
        pages: results,
      },
      null,
      2,
    ),
  )
  await fs.writeFile(
    'artifacts/font-loading.json',
    JSON.stringify(
      {
        sourceBytes: manifest.sourceBytes,
        totalBytes: manifest.totalWoff2Bytes,
        shards: manifest.shards.length,
        pages: results,
      },
      null,
      2,
    ) + '\n',
  )
} finally {
  await browser.close()
}
