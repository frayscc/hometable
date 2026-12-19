import { expect, test, type Page } from '@playwright/test'

async function draftCount(page: Page, minBytes = 0) {
  return page.evaluate(async (minBytes) => {
    if (!(await indexedDB.databases()).some((db) => db.name === 'hometable-editor')) return 0
    return new Promise<number>((resolve, reject) => {
      if (!sessionStorage.getItem('ht.editor.v1')) return resolve(0)
      const open = indexedDB.open('hometable-editor')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const req = db.transaction('drafts').objectStore('drafts').getAll()
        req.onsuccess = () =>
          resolve(req.result.filter((row) => row.ciphertext.byteLength > minBytes).length)
        db.close()
      }
    })
  }, minBytes)
}
test('含图草稿在同标签页刷新后恢复，明确放弃后清除', async ({ page }) => {
  await page.goto('/recipes/new')
  await page.getByLabel('菜名（必填）').fill('未完成的手记')
  await page.locator('input[type=file]').setInputFiles('public/demo/52945.jpg')
  await page.getByText('保存取景', { exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Leave via the navigation bar to exercise the unmount flush as well.
  await page.getByRole('link', { name: '我的家宴' }).first().click()
  await expect(page).toHaveURL(/\/feasts$/)
  await page.goBack()
  await expect(page.getByLabel('菜名（必填）')).toHaveValue('未完成的手记')
  await expect(page.locator('.upload-photo')).toHaveCount(1)
  await expect.poll(() => draftCount(page, 10000)).toBe(1)
  await page.reload()
  await expect(page.locator('.upload-photo')).toHaveCount(1)
  await expect(page.getByLabel('菜名（必填）')).toHaveValue('未完成的手记')
  await page.getByRole('button', { name: '回到菜谱' }).click()
  await page.getByRole('button', { name: '放弃编辑' }).click()
  await expect(page).toHaveURL(/\/recipes$/)
  expect(await draftCount(page)).toBe(0)
})
test('家宴草稿可恢复，保存后不会重复出现在新建页', async ({ page }) => {
  await page.goto('/feasts/new')
  const field = page.getByPlaceholder('比如：周六，来家里吃饭')
  await field.fill('未完成的家宴')
  await page.getByRole('button', { name: '宫保鸡丁 荤菜' }).click()
  await expect.poll(() => draftCount(page)).toBe(1)
  await page.reload()
  await expect(field).toHaveValue('未完成的家宴')
  await expect(page.locator('.dish-picker button.selected')).toHaveCount(1)
  await page.getByRole('button', { name: '准备邀请函' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.goto('/feasts/new')
  await expect(field).toHaveValue('')
  expect(await draftCount(page)).toBe(0)
})
