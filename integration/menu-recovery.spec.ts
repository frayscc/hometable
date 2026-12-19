import { test, expect } from '@playwright/test'

test('公开列表图片过期时合并请求并换用新签名', async ({ page }) => {
  let count = 0
  const url = (id: number, epoch: number) =>
    '/api/media/' + String(id).repeat(64) + '.jpeg?pub=' + epoch + '&sig=test'
  const menu = (epoch: number) => ({
    host: '厨房',
    dishes: [1, 2].map((id) => ({
      id: String(id),
      name: '家常菜' + id,
      category: '蔬菜',
      cover: url(id, epoch),
      versions: { width: 480, thumb: url(id, epoch), standard: url(id, epoch), plate: false },
    })),
  })
  await page.route('**/api/menu', (route) => route.fulfill({ json: menu(++count) }))
  await page.route('**/api/media/**', (route) =>
    route.request().url().includes('pub=1')
      ? route.fulfill({ status: 404, body: '' })
      : route.fulfill({ path: 'public/demo/52945.jpg', contentType: 'image/jpeg' }),
  )
  await page.goto('/menu')
  await expect(page.locator('.menu-dish img[src*="pub=2"]')).toHaveCount(2)
  expect(count).toBe(2)
})
