import { test, expect } from '@playwright/test'

test('拖动取景、缩放、复位、保存与重新裁切', async ({ page }) => {
  await page.goto('/recipes/new')
  await page.getByLabel('菜名（必填）').fill('取景测试')
  const input = page.locator('input[type=file]')
  await input.setInputFiles('public/demo/52945.jpg')
  const crop = page.locator('.crop-window')
  await expect(crop).toBeVisible()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await expect(page.locator('output')).toHaveText('110%')
  await page.getByRole('button', { name: '重置', exact: true }).click()
  await expect(page.locator('output')).toHaveText('100%')
  await page.getByLabel('缩放照片').press('End')
  const box = (await crop.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 12, box.y + 12, { steps: 6 })
  await page.mouse.up()
  await page.getByText('保存取景', { exact: true }).click()
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  const result = page.locator('.cover-button img')
  await expect(result).toBeVisible()
  const dimensions = await result.evaluate((i: HTMLImageElement) => [
    i.naturalWidth,
    i.naturalHeight,
  ])
  expect(dimensions[0] * 3).toBe(dimensions[1] * 4)
  await page.reload()
  await page.getByText('编辑手记').click()
  await page.getByLabel('裁剪封面').click()
  await expect(page.locator('output')).toHaveText('400%')
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('hometable.prototype.v1')!).recipes[0].photos[0].framing,
  )
  expect(saved.x).toBeGreaterThan(0.5)
  expect(saved.y).toBeGreaterThan(0.5)
  await page.getByText('重置', { exact: true }).click()
  await page.getByText('保存取景', { exact: true }).click()
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await expect(result).toHaveJSProperty('naturalWidth', 700)
  await page.getByLabel('查看封面大图').click()
  await expect(page.locator('.lightbox')).toHaveJSProperty('naturalHeight', 700)
})

test('手机上传合规照片免裁切，竖图取消后可重新选择', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/recipes/new')
  const file = page.locator('input[type=file]')
  const fixture = async (w: number, h: number) => {
    const data = await page.evaluate(
      ([width, height]) => {
        const c = document.createElement('canvas')
        c.width = width
        c.height = height
        return c.toDataURL().split(',')[1]
      },
      [w, h],
    )
    return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
  }
  await file.setInputFiles(await fixture(640, 480))
  await expect(page.locator('.upload-photo')).toHaveCount(1)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const vertical = await fixture(360, 720)
  await file.setInputFiles(vertical)
  await page.getByText('取消', { exact: true }).click()
  await expect(page.locator('.upload-photo')).toHaveCount(1)
  await file.setInputFiles(vertical)
  await expect(page.locator('.crop-window')).toBeVisible()
  await page.getByText('保存取景', { exact: true }).click()
  await expect(page.locator('.upload-photo')).toHaveCount(2)
})

test('双指缩放按两指距离等比变化', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', '通过 Chromium 触摸事件模拟双指操作')
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  })
  try {
    await page.goto('/recipes/new')
    await page.locator('input[type=file]').setInputFiles('public/demo/52945.jpg')
    await page.locator('.crop-window img').waitFor()
    const box = (await page.locator('.crop-window').boundingBox())!
    const client = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', d: number) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: d
          ? [-1, 1].map((sign, id) => ({
              x: box.x + box.width / 2 + sign * d,
              y: box.y + box.height / 2,
              id,
            }))
          : [],
      })
    await touch('touchStart', 50)
    for (const d of [55, 60, 65, 70]) await touch('touchMove', d)
    await touch('touchEnd', 0)
    await expect(page.locator('output')).toHaveText('140%')
  } finally {
    await page.close()
  }
})

test('透明餐盘居中保留盘沿与透明角，普通照片保留原样', async ({ page }) => {
  await page.goto('/recipes/new')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 400
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#dd6644'
    ctx.beginPath()
    ctx.arc(200, 200, 195, 0, Math.PI * 2)
    ctx.fill()
    return canvas.toDataURL().split(',')[1]
  })
  await page.getByLabel('菜名（必填）').fill('透明餐盘')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'plate.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.locator('.crop-window.paper img')).toBeVisible()
  await expect(page.locator('output')).toHaveText('75%')
  await page.getByText('保存取景', { exact: true }).click()
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await page.locator('.cover-button .plate').waitFor()
  await page.reload()
  const alpha = await page
    .locator('.cover-button img.plate')
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 400
      canvas.height = 300
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, 400, 300)
      return [
        [1, 1],
        [200, 1],
        [200, 150],
        [200, 290],
        [200, 299],
      ].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3])
    })
  expect(alpha).toEqual([0, 0, 255, 255, 0])
  await page.goto('/recipes')
  await expect(page.locator('.recipe-image img').first()).toHaveClass(/plate/)
  await expect(page.locator('.recipe-image img').nth(1)).not.toHaveClass(/plate/)
})
