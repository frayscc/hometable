import { expect, test } from '@playwright/test'
import { createSeed } from '../src/data/seed'

test('窄屏菜谱保留筛选与显示偏好，清除筛选后保留排序和列表视图', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 730 })
  await page.goto('/recipes')
  const search = page.getByLabel('搜索我的菜谱')
  const category = page.getByRole('button', { name: '荤菜', exact: true })
  const favorite = page.getByRole('button', { name: '我的收藏', exact: true })
  const tag = page.getByLabel('标签筛选')
  const sort = page.getByLabel('排序', { exact: true })
  await category.click()
  await favorite.click()
  await tag.selectOption('拿手菜')
  await sort.selectOption('name')
  await page.getByLabel('列表视图').click()
  await search.fill('宫保')
  await expect(page.locator('.recipe-list h3')).toHaveText(['宫保鸡丁'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.locator('.recipe-list h3').click()
  await page.getByText('回到菜谱').click()
  await expect(search).toHaveValue('宫保')
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await expect(favorite).toHaveAttribute('aria-pressed', 'true')
  await expect(tag).toHaveValue('拿手菜')
  await search.fill('查无此菜')
  await expect(page.getByRole('heading', { name: '还没找到这道味道' })).toBeVisible()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(search).toHaveValue('')
  await expect(tag).toHaveValue('')
  await expect(favorite).toHaveAttribute('aria-pressed', 'false')
  await page.reload()
  await expect(sort).toHaveValue('name')
  await expect(page.locator('.recipe-list h3')).toHaveCount(createSeed().recipes.length)
})

test('菜谱详情的返回链接和浏览器后退都回到原来读到的位置', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/recipes')
  const recipe = page.locator('.recipe-card h3 a').nth(14)
  await recipe.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const y = await page.evaluate(() => window.scrollY)
  expect(y).toBeGreaterThan(844)
  for (const browserBack of [false, true]) {
    await recipe.click()
    const link = page.getByText('回到菜谱')
    await expect(link).toBeInViewport()
    if (browserBack) await page.goBack()
    else await link.click()
    await expect(recipe).toBeInViewport()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(y, 0)
  }
})

test('看大图可以滑动换片、双击放大、平移、下滑关闭及使用方向键', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const seed = createSeed()
  seed.recipes[0].photos.push(...seed.recipes[1].photos)
  await page.addInitScript(
    (data) => localStorage.setItem('hometable.prototype.v1', JSON.stringify(data)),
    seed,
  )
  await page.goto('/recipes/r1')
  const cover = page.getByLabel('查看封面大图')
  // WebKit doesn't focus a button on mouse click. Start from keyboard focus
  // to check that closing the dialog restores it to the original control.
  await cover.press('Enter')
  const stage = page.locator('.gallery-stage')
  const photo = stage.locator('img')
  await expect(stage).toBeVisible()
  await photo.evaluate((el: HTMLImageElement) => el.decode())
  const drag = async (dx: number, dy: number) => {
    const box = (await stage.boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 5 })
    await page.mouse.up()
  }
  await drag(-115, 0)
  await expect(photo).toHaveAttribute('src', seed.recipes[1].photos[0].url)
  await photo.evaluate((el: HTMLImageElement) => el.decode())
  await stage.dblclick()
  await expect(stage).toHaveAttribute('data-zoom', 'true')
  await drag(80, 100)
  await expect(photo).toHaveAttribute('src', seed.recipes[1].photos[0].url)
  await expect(photo).toHaveAttribute('style', /translate3d\(80px/)
  await page.getByLabel('还原照片').click()
  await page.keyboard.press('ArrowLeft')
  await expect(photo).toHaveAttribute('src', seed.recipes[0].photos[0].url)
  await drag(0, 120)
  await expect(stage).toHaveCount(0)
  await expect(cover).toBeFocused()
})
