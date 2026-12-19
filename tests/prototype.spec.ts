import { test, expect } from '@playwright/test'
test('菜谱：上传两张图片、设置封面、保存、编辑并刷新恢复', async ({ page }) => {
  await page.goto('/recipes/new')
  await page.getByLabel('菜名（必填）').fill('测试：妈妈的家常小炒')
  await page.getByLabel('菜品简介').fill('周末的厨房记录')
  await page
    .locator('input[type=file]')
    .setInputFiles(['public/demo/52945.jpg', 'public/demo/52949.jpg'])
  await page.getByRole('button', { name: '保存并继续' }).click()
  await page.getByRole('button', { name: '保存取景' }).click()
  await expect(page.locator('.upload-photo')).toHaveCount(2)
  await page.getByLabel('设为封面').nth(1).click()
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await expect(page.getByRole('heading', { name: '测试：妈妈的家常小炒' })).toBeVisible()
  await page.getByRole('link', { name: '编辑手记' }).click()
  await page.getByLabel('个人心得').fill('下一次少放一点盐。')
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await page.reload()
  await expect(page.getByText('下一次少放一点盐。')).toBeVisible()
  await expect(page.locator('.cover-button img')).toHaveAttribute('src', /^data:image/)
})
test('家宴：创建、邀请、好友选择备注提交、主人汇总与最终菜单、关闭失效', async ({ page }) => {
  await page.goto('/feasts/new')
  await page.getByPlaceholder('比如：周六，来家里吃饭').fill('测试：今晚来吃饭')
  await page.getByRole('button', { name: '宫保鸡丁 荤菜' }).click()
  await page.getByRole('button', { name: '糖醋里脊 荤菜' }).click()
  await page.getByRole('button', { name: '准备邀请函' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const ownerUrl = page.url().split('?')[0]
  const invite = await page.getByRole('textbox', { name: '邀请链接', exact: true }).inputValue()
  await page.getByRole('link', { name: '预览好友端' }).click()
  await expect(page.getByRole('heading', { name: '测试：今晚来吃饭' })).toBeVisible()
  await page.getByLabel('你的昵称').fill('  测试小林  ')
  await page.getByRole('button', { name: '开始点菜' }).click()
  await page.getByRole('button', { name: '选择宫保鸡丁', exact: true }).click()
  await page.getByRole('button', { name: '选择糖醋里脊', exact: true }).click()
  await page.reload()
  await expect(page.locator('.selected-count')).toHaveText('2')
  await page.getByRole('button', { name: '选好了，下一步' }).click()
  await page
    .getByPlaceholder('不吃辣、不吃香菜，或是食材过敏…都可以告诉我。')
    .fill('不吃香菜，花生过敏。')
  await page.getByRole('button', { name: '就这些，告诉主人' }).click()
  await expect(page.getByRole('heading', { name: '点好啦，等你来吃饭。' })).toBeVisible()
  await page.goto(ownerUrl)
  await expect(page.getByRole('heading', { name: '测试小林' })).toBeVisible()
  await expect(page.getByText('不吃香菜，花生过敏。')).toBeVisible()
  await page.getByRole('button', { name: '按菜品汇总' }).click()
  await expect(page.getByText('人想吃')).toHaveCount(2)
  await page.getByRole('button', { name: '准备做' }).first().click()
  await page.getByRole('button', { name: '最终家宴菜单' }).click()
  await expect(page.getByRole('button', { name: '确认最终菜单' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '复制最终菜单' })).toBeEnabled()
  await expect(page.locator('.summary-list h3')).toHaveCount(1)
  await page.getByLabel('增加宫保鸡丁份数').click()
  await expect(page.getByText('2 份')).toBeVisible()
  await page.getByRole('button', { name: '邀请朋友', exact: true }).click()
  await page.getByRole('button', { name: '延长 1 天', exact: true }).click()
  await expect(page.locator('.toast')).toContainText('有效期已延长 1 天')
  await page.getByRole('button', { name: '关闭邀请链接', exact: true }).click()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await page.goto(invite + '/menu')
  await expect(page.getByRole('heading', { name: '这次家宴的点菜时间已经结束。' })).toBeVisible()
  await expect(page.getByRole('button', { name: '选好了，下一步' })).toHaveCount(0)
  await page.goto(ownerUrl)
  await expect(page.getByRole('heading', { name: '测试小林' })).toBeVisible()
})
test('链接：重新生成让旧令牌失效；过期与不存在页面完整', async ({ page }) => {
  await page.goto('/feasts/f1')
  await page.getByRole('button', { name: '邀请朋友', exact: true }).click()
  await page.getByRole('button', { name: '重新生成链接', exact: true }).click()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await page.goto('/invite/saturday-table')
  await expect(page.getByRole('heading', { name: '这封邀请，暂时找不到了。' })).toBeVisible()
  await page.goto('/invite/expired-table')
  await expect(page.getByRole('heading', { name: '这次家宴的点菜时间已经结束。' })).toBeVisible()
})
test('访客：昵称必填、最多选菜数、同名访客独立与禁止修改', async ({ page }) => {
  await page.goto('/invite/saturday-table')
  await page.getByRole('button', { name: '开始点菜' }).click()
  await expect(page.getByRole('alert')).toContainText('1–20')
  await page.getByLabel('你的昵称').fill('小林')
  await page.getByRole('button', { name: '开始点菜' }).click()
  for (const name of ['宫保鸡丁', '糖醋里脊', '麻婆豆腐', '宫保鲜虾', '紫菜蛋花汤', '香菇鸡肉粥'])
    await page.getByRole('button', { name: `选择${name}`, exact: true }).click()
  await expect(page.locator('.selected-count')).toHaveText('5')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '选好了，下一步' }).click()
  await page.getByRole('button', { name: '就这些，告诉主人' }).click()
  await page.goto('/feasts/f1')
  await expect(page.getByRole('heading', { name: '小林', exact: true })).toHaveCount(2)
  await page.goto('/feasts/f1/edit')
  await page.getByLabel('允许朋友修改点菜单').uncheck()
  await page.getByRole('button', { name: '保存家宴', exact: true }).click()
  await page.goto('/invite/saturday-table/menu')
  await expect(page.getByRole('link', { name: '查看我的点单' })).toBeVisible()
  await expect(page.getByRole('button', { name: '选好了，下一步' })).toHaveCount(0)
})
test('响应式：各核心页面无横向溢出，摄影正常加载；保存桌面与手机截图', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const width of [1920, 1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width > 1000 ? 1080 : 844 })
    for (const route of [
      '/',
      '/recipes',
      '/recipes/r1',
      '/recipes/new',
      '/feasts',
      '/feasts/new',
      '/feasts/f1',
      '/settings',
      '/invite/saturday-table',
      '/invite/expired-table',
    ]) {
      await page.goto(route)
      await page.waitForTimeout(100)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${width} ${route}`,
      ).toBe(true)
    }
  }
  await page.setViewportSize({ width: 1440, height: 1080 })
  await page.goto('/')
  await page.locator('.hero-photo img').waitFor()
  const capture = async (name: string) => {
    await page.locator('main img, .guest-menu img').first().waitFor()
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(
        Array.from(document.images, (img) => {
          img.loading = 'eager'
          return img.decode()
        }),
      )
    })
    await page.screenshot({ animations: 'disabled', path: `artifacts/${name}.png`, fullPage: true })
  }
  await capture('home-desktop')
  await page.goto('/recipes')
  await capture('recipes-desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/invite/saturday-table')
  await capture('invite-mobile')
  await page.getByLabel('你的昵称').fill('看图小林')
  await page.getByRole('button', { name: '开始点菜' }).click()
  await capture('menu-mobile')
  await page.goto('/')
  await capture('home-mobile')
  expect(errors).toEqual([])
  await expect(page.locator('.hero-photo img')).toHaveJSProperty('complete', true)
})

test('阅读边界：长菜名、长做法、100道菜、60份点单与空列表', async ({ page }) => {
  await page.goto('/invite/saturday-table')
  await page.getByLabel('你的昵称').fill('准备边界数据')
  await page.getByRole('button', { name: '开始点菜' }).click()
  await page.evaluate(() => {
    const key = 'hometable.prototype.v1'
    const s = JSON.parse(localStorage.getItem(key)!)
    const r = s.recipes[0]
    r.name = '奶奶教我的花生葱香宫保鸡丁与冬日里慢慢熬出来的一餐一饭'
    r.method = Array.from(
      { length: 25 },
      (_, i) =>
        `${i + 1}. 小火慢慢来，认真观察食材的颜色和香气。烹饪之前把食材处理妥当，和家人分享这一餐。`,
    ).join('\n')
    for (let i = 0; i < 74; i++) s.recipes.push({ ...r, id: 'edge' + i, name: '家常料理 ' + i })
    for (let i = 0; i < 52; i++)
      s.orders.push({ ...s.orders[0], id: 'extra' + i, nickname: '朋友' + i })
    localStorage.setItem(key, JSON.stringify(s))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  for (const route of ['/recipes', '/recipes/r1', '/feasts/f1']) {
    await page.goto(route)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      route,
    ).toBe(true)
  }
  await page.evaluate(() => {
    const key = 'hometable.prototype.v1'
    const s = JSON.parse(localStorage.getItem(key)!)
    s.recipes = []
    s.orders = []
    localStorage.setItem(key, JSON.stringify(s))
  })
  await page.goto('/recipes')
  await expect(page.getByRole('heading', { name: '从第一道拿手菜开始' })).toBeVisible()
  await expect(page.getByRole('link', { name: '写第一篇手记' })).toHaveAttribute(
    'href',
    '/recipes/new',
  )
  await page.goto('/feasts/f1')
  await expect(page.getByRole('heading', { name: '邀请已经备好，等朋友来点菜。' })).toBeVisible()
})

test('手记：Markdown标题、收藏、删菜清理家宴与大小写去空格搜索', async ({ page }) => {
  await page.goto('/recipes/new')
  await page.getByLabel('菜名（必填）').fill('Test Burger Soup')
  await page.getByLabel('烹饪做法').fill('## 准备食材\n1. 先切配料\n## 开始下锅\n2. 大火快炒')
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await expect(page.locator('.method h3')).toHaveText(['准备食材', '开始下锅'])
  await expect(page.locator('.method > div > span')).toHaveText(['01', '02'])
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await expect(page.getByRole('button', { name: '已收藏', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: '已收藏', exact: true })).toBeVisible()
  await page.goto('/recipes')
  await page.getByPlaceholder('找一道菜，或一种味道…').fill('  test burger  ')
  await expect(page.getByRole('heading', { name: 'Test Burger Soup' })).toBeVisible()
  await page.getByRole('heading', { name: 'Test Burger Soup' }).click()
  const recipeId = page.url().split('/').pop()!
  await page.evaluate((rid) => {
    const key = 'hometable.prototype.v1'
    const s = JSON.parse(localStorage.getItem(key)!)
    s.feasts[0].recipeIds.push(rid)
    s.feasts[0].finalMenu[rid] = 1
    localStorage.setItem(key, JSON.stringify(s))
  }, recipeId)
  await page.getByRole('button', { name: '删除菜谱', exact: true }).click()
  await page.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(page).toHaveURL(/\/recipes$/)
  const cleaned = await page.evaluate((rid) => {
    const s = JSON.parse(localStorage.getItem('hometable.prototype.v1')!)
    return !s.feasts[0].recipeIds.includes(rid) && !(rid in s.feasts[0].finalMenu)
  }, recipeId)
  expect(cleaned).toBe(true)
  await page.goto('/feasts/f3/edit')
  await page.getByRole('button', { name: '保存家宴', exact: true }).click()
  await expect(page).toHaveURL(/\/feasts\/f3(\?|$)/)
})
