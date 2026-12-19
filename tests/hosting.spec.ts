import { expect, test, type Page } from '@playwright/test'

async function checkLayout(page: Page) {
  const layout = await page.evaluate(() => {
    const small = Array.from(document.querySelectorAll<HTMLElement>('main :is(button,a,summary)'))
      .filter((el) => el.offsetWidth && (el.offsetWidth < 44 || el.offsetHeight < 44))
      .map((el) => el.getAttribute('aria-label') || el.textContent)
    const clipped = Array.from(
      document.querySelectorAll(
        '.feast-tabs,.host-filters,.feast-detail-hero,.host-dish,.host-controls,.order-note,.dish-picker',
      ),
    )
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className)
    return { small, clipped, overflow: document.documentElement.scrollWidth > innerWidth }
  })
  expect(layout).toEqual({ small: [], clipped: [], overflow: false })
}

test('家宴三个视图在窄屏完整展示菜名、长昵称与备注，手机份数独占一行', async ({ page }) => {
  await page.goto('/feasts/f1')
  await page.getByRole('button', { name: '最终家宴菜单' }).click()
  await page.getByLabel('增加宫保鸡丁份数').click()
  const note = '花生过敏，请单独装盘。\n' + 'allergy'.repeat(25)
  await page.evaluate((note) => {
    const key = 'hometable.prototype.v1'
    const data = JSON.parse(localStorage.getItem(key)!)
    data.orders[0].nickname = 'W'.repeat(20)
    data.orders[0].note = note
    data.recipes[0].name = '奶奶的拿手好菜' + 'Homemade'.repeat(7)
    data.feasts[0].name = '周末家宴' + 'Happy'.repeat(10)
    data.feasts[0].welcome = 'Welcome'.repeat(15)
    data.feasts[0].finalMenu.r1 = 10000
    localStorage.setItem(key, JSON.stringify(data))
  }, note)
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/feasts/f1')
    await expect(page.locator('.order-note p').first()).toHaveText(note)
    await expect(page.locator('.order-note p').first()).toHaveCSS('white-space', 'pre-wrap')
    await checkLayout(page)
    await page.getByText('按菜品汇总').click()
    await expect(page.locator('.host-controls strong').first()).toContainText('人想吃')
    await checkLayout(page)
    await page.getByText('最终家宴菜单').click()
    await expect(page.getByRole('button', { name: /^增加奶奶/ })).toBeDisabled()
    await checkLayout(page)
    const row = page.locator('.summary-list > div').filter({ hasText: '糖醋里脊' })
    const layout = await row.evaluate((el) => {
      const title = el.querySelector('h3')!
      const controls = el.querySelector('.host-controls')!.getBoundingClientRect()
      return {
        oneLine: title.clientHeight <= Math.ceil(parseFloat(getComputedStyle(title).lineHeight)),
        stacked: controls.top >= el.querySelector('.host-dish')!.getBoundingClientRect().bottom,
      }
    })
    expect(layout).toEqual({ oneLine: true, stacked: width <= 390 })
  }
})

test('移出最终菜单需要第二次操作，取消后保留份数，查看做法后可返回原标签', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 })
  await page.goto('/feasts/f1')
  await page.getByText('按菜品汇总').click()
  await page.getByRole('button', { name: '宫保鸡丁已加入，更多操作' }).click()
  const dialog = page.getByRole('dialog', { name: '宫保鸡丁' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByText('最终家宴菜单').click()
  await page.getByLabel('增加宫保鸡丁份数').click()
  const dish = page.locator('.summary-list > div').filter({ hasText: '宫保鸡丁' })
  await dish.getByRole('link').click()
  await expect(page).toHaveURL(/\/recipes\/r1$/)
  await page.goBack()
  await expect(dish.locator('.quantity')).toContainText('2 份')
  await expect(page.getByText('移出最终菜单')).toHaveCount(0)
  await dish.getByRole('button', { name: '宫保鸡丁更多操作' }).click()
  await dialog.getByRole('button', { name: '移出最终菜单' }).click()
  await expect(dish).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.quantity')).toHaveCount(2)
  await page.getByText('按菜品汇总').click()
  await page.getByRole('button', { name: '准备做宫保鸡丁' }).click()
  await page.getByText('最终家宴菜单').click()
  await expect(dish.locator('.quantity')).toContainText('1 份')
})

test('小屏家宴列表与编辑页可筛选，过期家宴延长后才能分享', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 })
  await page.goto('/feasts')
  await page.getByRole('button', { name: '往日相聚' }).click()
  await expect(page.locator('.feast-card')).toHaveCount(1)
  await checkLayout(page)
  await page.locator('.feast-card').click()
  await page.getByRole('button', { name: '管理邀请', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '邀请链接' })).toHaveCount(0)
  await page.getByRole('button', { name: '延长 1 天' }).click()
  await expect(page.getByRole('textbox', { name: '邀请链接' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: '编辑家宴' }).click()
  const search = page.getByRole('searchbox', { name: '搜索家宴菜品' })
  await search.fill('没有这道菜')
  await search.press('Enter')
  await page.getByRole('button', { name: '查看全部菜品' }).click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('button', { name: '宫保鸡丁 荤菜' })).toBeVisible()
  await checkLayout(page)
})
