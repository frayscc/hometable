import { test, expect } from '@playwright/test'

test('阅读字号：桌面与手机可见文字均不小于14px，正文与输入框为16px', async ({ page }) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of [
      '/',
      '/recipes',
      '/recipes/r1',
      '/recipes/new',
      '/feasts',
      '/feasts/new',
      '/feasts/f1',
      '/settings',
      '/invite/saturday-table',
    ]) {
      await page.goto(path)
      const tiny = await page.evaluate(() => {
        const result: string[] = []
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const node = walker.currentNode
          const el = node.parentElement
          if (!el || !node.textContent?.trim() || ['SCRIPT', 'STYLE'].includes(el.tagName)) continue
          const css = getComputedStyle(el)
          if (!el.getClientRects().length || css.visibility === 'hidden' || css.opacity === '0')
            continue
          const rect = document.createRange()
          rect.selectNodeContents(node)
          if (!rect.getBoundingClientRect().width) continue
          if (parseFloat(css.fontSize) < 14)
            result.push(`${node.textContent.trim()}: ${css.fontSize}`)
        }
        return result
      })
      expect(tiny, `${width} ${path}`).toEqual([])
    }
  }
  await page.goto('/recipes/new')
  await expect(page.getByLabel('食材及用量')).toHaveCSS('font-size', '16px')
  await page.goto('/invite/saturday-table')
  await expect(page.getByLabel('你的昵称')).toHaveCSS('font-size', '16px')
})
