import { test, expect } from '@playwright/test'

test('设置目录可跳转，键盘保存的资料和分类在刷新后保留', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/settings')
  const index = page.getByRole('navigation', { name: '设置目录' })
  await page.getByLabel('厨房名称').fill(' 一粥一饭 ')
  await page.getByLabel('主人昵称').fill(' 小雨 ')
  await page.getByLabel('主人昵称').press('Enter')
  await expect(page.getByText('资料已保存')).toBeVisible()

  await index.getByRole('link', { name: '菜谱管理' }).click()
  await expect(page.getByRole('heading', { name: '菜谱管理' })).toBeInViewport()
  const add = page.getByLabel('添加一个分类')
  await add.fill('节气')
  await add.press('Enter')
  await page.getByRole('button', { name: '节气', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '修改分类名称' })
  await dialog.getByLabel('分类名称').fill('时令')
  await dialog.getByLabel('分类名称').press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: '时令', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('厨房名称')).toHaveValue('一粥一饭')
  await expect(page.getByLabel('主人昵称')).toHaveValue('小雨')
  await expect(page.getByRole('button', { name: '时令', exact: true })).toBeVisible()
})

test('分类和标签长名称在窄屏换行，删除已使用的标签前可取消', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/settings')
  for (const field of ['添加一个分类', '新标签']) {
    await page.getByLabel(field).fill('春天夏天秋天冬天一年四季的食材')
    await page.getByLabel(field).press('Enter')
    await expect(page.getByLabel(field)).toHaveValue('')
  }
  const tag = page.getByRole('button', { name: '删除标签拿手菜' })
  await tag.click()
  const dialog = page.getByRole('dialog', { name: '删除标签？' })
  await expect(dialog).toContainText('菜谱会保留')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(tag).toBeVisible()
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 840 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect((await tag.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  }
  await tag.click()
  await dialog.getByRole('button', { name: '删除标签' }).click()
  await expect(tag).toHaveCount(0)
})
