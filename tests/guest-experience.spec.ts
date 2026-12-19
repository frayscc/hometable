import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 810 })
  await page.goto('/invite/saturday-table')
  await expect(page.getByText('开饭时间')).toBeVisible()
  await expect(page.getByText('点菜截止')).toBeVisible()
  await page.getByLabel('你的昵称').fill('阿满')
  await page.getByRole('button', { name: '开始点菜' }).click()
  await expect(page.getByText(/截止点菜/)).toBeVisible()
})

test('手机选满后一键换菜，已选顺序与不可修改的回执一致', async ({ page }) => {
  await page.evaluate(() => {
    const key = 'hometable.prototype.v1'
    const data = JSON.parse(localStorage.getItem(key)!)
    data.feasts[0].max = 2
    data.feasts[0].allowEdit = false
    localStorage.setItem(key, JSON.stringify(data))
  })
  await page.reload()
  const summary = page.locator('.guest-summary')
  await expect(summary).toHaveText('已选 0 / 2 道')
  for (const name of ['宫保鸡丁', '糖醋里脊', '麻婆豆腐'])
    await page.getByRole('button', { name: `选择${name}` }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('已选满 2 道')
  await sheet.getByRole('button', { name: '用麻婆豆腐换掉宫保鸡丁' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(summary).toHaveText('已选 2 / 2 道')
  await expect(page.getByRole('button', { name: '取消麻婆豆腐' })).toBeVisible()
  await page.reload()
  await summary.click()
  const dishes = ['麻婆豆腐', '糖醋里脊']
  await expect(sheet.locator('.selected-list > div > span')).toHaveText(dishes)
  await sheet.getByRole('button', { name: '确认这些菜' }).click()
  await page.getByRole('textbox', { name: /忌口与叮嘱/ }).fill('请少放一些辣椒。')
  await page.getByRole('button', { name: '就这些，告诉主人' }).click()
  await expect(page.getByRole('heading', { name: '点好啦，等你来吃饭。' })).toHaveText(
    '点好啦，等你来吃饭。',
  )
  const receipt = page.getByRole('list', { name: '已提交的菜品' })
  await expect(receipt.getByRole('listitem')).toHaveText(dishes)
  await expect(page.getByText('小叮嘱：请少放一些辣椒。')).toBeVisible()
  await expect(page.getByRole('main').getByRole('link')).toHaveCount(1)
  await page.getByRole('link', { name: '回菜单看看' }).click()
  await expect(page.getByRole('button', { name: '修改昵称' })).toHaveCount(0)
  await expect(page.locator('.select-btn')).toHaveCount(0)
  await page.getByRole('link', { name: '查看我的点单' }).click()
  await expect(receipt.getByRole('listitem')).toHaveText(dishes)
})

test('已选清单跨搜索结果保留，移除最后一道后自动收起', async ({ page }) => {
  await page.getByRole('button', { name: '选择宫保鸡丁' }).click()
  const search = page.getByLabel('搜索菜单')
  await search.fill('菜单里没有的菜')
  await page.getByRole('button', { name: '已选 1 / 5 道' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: '取消宫保鸡丁' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('button', { name: '选好了，下一步' })).toBeDisabled()
  await page.getByRole('button', { name: '看全部菜品' }).click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('button', { name: '选择宫保鸡丁' })).toBeVisible()
})

test('手机菜品详情贴底，大图关闭后可以在原位点菜', async ({ page }) => {
  await page.getByRole('button', { name: '查看宫保鸡丁', exact: true }).click()
  const sheet = page.locator('.modal').first()
  await expect(sheet).toBeVisible()
  await expect
    .poll(async () => {
      const bounds = (await sheet.boundingBox())!
      return Math.round(bounds.y + bounds.height)
    })
    .toBe(810)
  const expand = page.getByRole('button', { name: '查看宫保鸡丁大图' })
  await expand.click()
  await expect(page.locator('dialog[open]')).toHaveCount(2)
  await expect(page.locator('.gallery-stage')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  await expect(expand).toBeVisible()
  await page.getByRole('button', { name: '想吃这道菜' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('.guest-summary')).toHaveText('已选 1 / 5 道')
})
