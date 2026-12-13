import { test, expect } from '@playwright/test'
import fs from 'node:fs'
type Shard = { file: string; bytes: number; unicodes: number[] }
const manifest = JSON.parse(fs.readFileSync('public/fonts/open/manifest.json', 'utf8')) as {
  mappedCharacters: number
  sourceBytes: number
  shards: Shard[]
}
test('字体分包：完整且不重叠，首屏仅加载所需包，新文字自动追加对应包', async ({ page }) => {
  const points = manifest.shards.flatMap((s) => s.unicodes)
  expect(new Set(points).size).toBe(points.length)
  expect(points.length).toBe(manifest.mappedCharacters)
  await page.goto('/')
  await page.locator('.dish-title h1').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const loaded = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .filter((n) => n.includes('/fonts/open/') && n.endsWith('.woff2'))
        .map((n) => n.split('/').pop()!),
    )
  const first = await loaded()
  expect(first).toContain(manifest.shards[0].file)
  expect(first.length).toBeLessThan(manifest.shards.length / 4)
  const bytes = first.reduce(
    (n, file) => n + manifest.shards.find((s) => s.file === file)!.bytes,
    0,
  )
  expect(bytes).toBeLessThan(manifest.sourceBytes * 0.05)
  const shard = manifest.shards.find(
    (s) => !first.includes(s.file) && s.unicodes.some((c) => c >= 0x4e00 && c <= 0x9fff),
  )!
  const char = shard.unicodes.find((c) => c >= 0x4e00 && c <= 0x9fff)!
  await page.evaluate(async (cp) => {
    const span = document.createElement('h1')
    span.textContent = String.fromCodePoint(cp)
    document.body.append(span)
    await document.fonts.load("40px 'HomeTable Jiangang'", span.textContent)
    await document.fonts.ready
  }, char)
  expect(await loaded()).toContain(shard.file)
})
