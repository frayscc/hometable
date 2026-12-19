import { expect, test } from '@playwright/test'

test('编辑中会话过期，重新登录后恢复未保存内容', async ({ page }) => {
  const state = {
    version: 1,
    revision: 0,
    host: '测试厨房',
    categories: [],
    tags: [],
    recipes: [],
    feasts: [],
    orders: [],
    guests: {},
  }
  await page.route('**/api/owner/**', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: state })
      : route.fulfill({ status: 401, json: { error: '登录过期' } }),
  )
  await page.route('**/api/auth/status', (route) =>
    route.fulfill({
      json: {
        initialized: true,
        hasPasskey: false,
        passwordEnabled: true,
        hasPassword: true,
        canPasswordLogin: true,
      },
    }),
  )
  await page.route('**/api/auth/login', (route) => route.fulfill({ json: { ok: true } }))
  await page.goto('/recipes/new')
  await page.getByLabel('菜名（必填）').fill('排骨冬瓜汤')
  await page.getByLabel('个人心得').fill('记得加盐')
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await page.getByLabel('厨房登录密码').fill('test-password')
  await page.getByRole('button', { name: '密码登录' }).click()
  await expect(page.getByLabel('菜名（必填）')).toHaveValue('排骨冬瓜汤')
  await expect(page.getByLabel('个人心得')).toHaveValue('记得加盐')
})

test('切换版本后编辑页模块加载失败可重新加载', async ({ page }) => {
  await page.route('**/api/owner/kitchen', (route) =>
    route.fulfill({
      json: {
        version: 1,
        revision: 0,
        host: '测试厨房',
        categories: [],
        tags: [],
        recipes: [],
        feasts: [],
        orders: [],
        guests: {},
      },
    }),
  )
  await page.route('**/assets/RecipeEditor-*.js', (route) => route.abort('connectionfailed'), {
    times: 1,
  })
  await page.goto('/recipes/new')
  await page.getByRole('button', { name: '重新加载', exact: true }).click()
  await expect(page.getByLabel('菜名（必填）')).toBeVisible()
})
