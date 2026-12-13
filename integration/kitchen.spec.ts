import { test, expect, type Page, type Locator } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createSeed } from '../src/data/seed'
const password = readFileSync('.dev.vars', 'utf8')
  .match(/^ADMIN_PASSWORD=(.+)$/m)![1]
  .trim()
const kitchenPassword = 'kitchen-pass-123'
// Width descriptors adjust HTMLImageElement.naturalWidth for display density.
async function pixelWidth(locator: Locator) {
  await locator.waitFor()
  return locator.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const original = new Image()
    original.src = img.currentSrc
    await original.decode()
    return original.naturalWidth
  })
}
async function credentials({ session, authenticatorId }: Awaited<ReturnType<typeof device>>) {
  return (await session.send('WebAuthn.getCredentials', { authenticatorId })).credentials
}
let credential: Awaited<ReturnType<typeof credentials>>[number]
async function device(p: Page) {
  const session = await p.context().newCDPSession(p)
  await session.send('WebAuthn.enable')
  const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  return { session, authenticatorId }
}
async function login(p: Page) {
  await p.goto('/settings')
  const status = await p.evaluate(async () => (await fetch('/api/auth/status')).json())
  if (!status.initialized) {
    await p.getByLabel('初始化密码').fill(password)
    await p.getByLabel('设置厨房登录密码').fill(kitchenPassword)
    await p.getByRole('button', { name: '开启厨房' }).click()
  } else if (status.canPasswordLogin) {
    await p.getByLabel('厨房登录密码').fill(kitchenPassword)
    await p.getByRole('button', { name: '密码登录' }).click()
  } else {
    const { session, authenticatorId } = await device(p)
    await session.send('WebAuthn.addCredential', { authenticatorId, credential })
    await p.getByRole('button', { name: '使用通行密钥登录' }).click()
  }
  await expect(p.locator('nav').first()).toBeVisible()
}
test('独立会话：登录、上传、家宴、同名访客、汇总、关闭、备份和注销', async ({
  page,
  browser,
  baseURL,
}) => {
  const p = page
  p.on('pageerror', (e) => console.log('UI', e.message))

  await login(p)
  await p.goto('/settings')
  const legacy = createSeed()
  legacy.host = '迁移厨房'
  const file = {
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(legacy)),
  }
  await p.locator('input[accept=".json"]').setInputFiles(file)
  await expect(p.getByLabel('主人昵称')).toHaveValue('迁移厨房')
  const restored = await (await p.request.get(baseURL + '/api/owner/kitchen')).json()
  expect(restored.recipes.length).toBe(26)
  expect(restored.orders.length).toBe(8)
  expect(restored.feasts[0].token).not.toEqual('saturday-table')
  await p.locator('input[accept=".json"]').setInputFiles(file)
  await expect(p.getByRole('dialog', { name: '覆盖当前厨房数据？' })).toBeVisible()
  await p.getByRole('button', { name: '取消', exact: true }).click()
  await p.locator('input[accept=".json"]').setInputFiles(file)
  await p.getByRole('button', { name: '确认覆盖', exact: true }).click()
  await expect(p.getByText('备份已导入')).toBeVisible()
  await p.goto('/recipes/new')
  await p.getByLabel('菜名（必填）').fill('试菜')
  await p.getByLabel('个人心得').fill('仅主人可见的笔记')
  await p.locator('input[type=file]').setInputFiles('public/demo/52945.jpg')
  await p.getByText('保存取景', { exact: true }).click()
  await p.getByRole('button', { name: '保存手记', exact: true }).click()
  const img = p.locator('.cover-button img')
  await expect(img).toHaveAttribute('src', /^\/api\/media\//)
  const url = (await img.getAttribute('src'))!
  await p.reload()
  expect(await pixelWidth(img)).toBe(700)
  await expect(img).not.toHaveClass(/plate/)
  await p.goto('/feasts/new')
  await p.getByPlaceholder('比如：周六，来家里吃饭').fill('周末见')
  await p.locator('.dish-picker button').first().click()
  await p.getByRole('button', { name: '准备邀请函' }).click()
  const link = await p.getByRole('textbox', { name: '邀请链接', exact: true }).inputValue()
  const owner = p.url().split('?')[0]
  await p.getByRole('button', { name: '延长 1 天', exact: true }).click()
  await expect(p.getByText('有效期已延长 1 天')).toBeVisible()
  const guests = await Promise.all([browser.newPage(), browser.newPage()])
  const api = link.replace('/invite/', '/api/invite/')
  let signedGuestThumb = ''
  for (const [i, g] of guests.entries()) {
    await g.goto(link)
    expect((await g.request.get(baseURL + '/api/owner/kitchen')).status()).toBe(401)
    expect((await g.request.get(baseURL + url)).status()).toBe(404)
    const inviteRes = await g.request.get(api)
    const data = await inviteRes.text()
    expect(data).not.toContain('仅主人可见')
    expect(data).not.toContain('朋友0的备注')
    const inviteJson = JSON.parse(data)
    expect(inviteJson.categories).toEqual(
      restored.categories.filter((c: string) =>
        inviteJson.recipes.some((r: { category: string }) => r.category === c),
      ),
    )
    await g.getByLabel('你的昵称').fill('小林')
    await g.getByText('开始点菜').click()
    const guestImage = g.locator('.guest-dish-photo img').first()
    await expect(guestImage).toHaveAttribute('srcset', /invite=.*exp=.*sig=.*480w/)
    await expect(guestImage).not.toHaveAttribute('srcset', /800w|700w/)
    expect(await pixelWidth(guestImage)).toBe(480)
    signedGuestThumb = (await guestImage.getAttribute('src'))!
    await g.getByLabel('选择试菜', { exact: true }).click()
    await g.reload()
    await expect(g.locator('.selected-count')).toHaveText('1')
    await g.getByText('选好了，下一步').click()
    await g.locator('textarea').fill('朋友' + i + '的备注')
    await g.getByText('就这些，告诉主人').click()
    await expect(g.getByText('点好啦，等你来吃饭。')).toBeVisible()
    await g.reload()
    await expect(g.getByText('小叮嘱：朋友' + i + '的备注')).toBeVisible()
    if (i === 0) {
      await g.getByRole('link', { name: '再调整一下' }).click()
      await g.getByRole('button', { name: '修改昵称' }).click()
      await g.getByLabel('你的昵称').fill('小林改')
      await g.getByRole('button', { name: '保存昵称' }).click()
      await expect(g.getByText('昵称已更新')).toBeVisible()
      await g.reload()
      await expect(g.locator('.guest-menu-heading')).toContainText('小林改')
      await g.getByRole('button', { name: '修改昵称' }).click()
      await g.getByLabel('你的昵称').fill('小林')
      await g.getByRole('button', { name: '保存昵称' }).click()
      await expect(g.getByText('昵称已更新')).toBeVisible()
    }
  }
  await p.goto(owner)
  await expect(p.locator('.friend-order')).toHaveCount(2)
  await p.getByText('按菜品汇总').click()
  await p.getByText('准备做', { exact: true }).click()
  await p.getByText('最终家宴菜单').click()
  await expect(p.getByRole('button', { name: '确认最终菜单' })).toHaveCount(0)
  await expect(p.getByRole('button', { name: '复制最终菜单' })).toBeEnabled()
  await p.getByLabel('增加试菜份数').click()
  await expect(p.getByText('2 份')).toBeVisible()
  await p.reload()
  await p.getByText('最终家宴菜单').click()
  await expect(p.getByText('2 份')).toBeVisible()
  await p.getByRole('button', { name: '邀请朋友', exact: true }).click()
  await p.getByText('重新生成链接').click()
  await p.getByRole('button', { name: '确认', exact: true }).click()
  const address = p.getByRole('textbox', { name: '邀请链接', exact: true })
  await expect(address).not.toHaveValue(link)
  const expiredPhoto = url + '?invite=' + link.split('/').pop()
  expect((await guests[0].request.get(expiredPhoto)).status()).toBe(404)
  expect((await guests[0].request.get(signedGuestThumb)).status()).toBe(404)
  const newInvite = await address.inputValue()
  await guests[0].goto(link)
  await expect(guests[0].getByText('这封邀请，暂时找不到了。')).toBeVisible()
  await guests[0].goto(newInvite)
  await expect(guests[0].getByLabel('你的昵称')).toHaveValue('小林')
  await p.getByRole('button', { name: '关闭邀请链接', exact: true }).click()
  await p.getByRole('button', { name: '确认', exact: true }).click()
  await expect(p.getByText('邀请状态已更新')).toBeVisible()
  const guest = guests[0]
  await guest.goto(newInvite)
  await expect(guest.getByText('这次家宴的点菜时间已经结束。')).toBeVisible()
  expect(
    (
      await guest.request.post(newInvite.replace('/invite/', '/api/invite/') + '/orders', {
        headers: { Origin: baseURL! },
        data: { nickname: '林', recipeIds: ['r1'], note: '' },
      })
    ).status(),
  ).toBe(409)
  await p.goto('/settings')
  const dl = p.waitForEvent('download')
  await p.getByText('导出备份').click()
  const backup = JSON.parse(readFileSync(await (await dl).path(), 'utf8'))
  expect(backup.recipes[0].photos[0].url).toMatch(/^data:image/)
  expect(backup.orders.length).toBe(10)
  await p.getByText('检查闲置照片').click()
  await expect(p.getByText('没有可清理的照片')).toBeVisible()
  await p.getByText('退出登录').click()
  await expect(p.getByRole('button', { name: '密码登录' })).toBeVisible()
  for (const g of guests) await g.close()
})

test('服务端限制、有效期、版本冲突及访客隔离', async ({ page, baseURL, browser }) => {
  await login(page)
  const headers = { Origin: baseURL! }
  const api = baseURL + '/api'
  const admin = api + '/owner/kitchen'
  const data = await (await page.request.get(admin)).json()
  const seed = createSeed()
  const feast = {
    ...seed.feasts[0],
    id: crypto.randomUUID(),
    token: crypto.randomUUID(),
    date: '',
    deadline: new Date(Date.now() + 3600000).toISOString(),
    max: 1,
    recipeIds: ['r1', 'r2'],
    allowEdit: false,
  }
  data.feasts.unshift(feast)
  if (!data.recipes.some((r: { id: string }) => r.id === 'r1')) data.recipes.push(...seed.recipes)
  const save = () => page.request.put(admin, { data, headers })
  const first = await save()
  expect(first.ok()).toBeTruthy()
  expect((await save()).status()).toBe(409)
  data.revision = (await first.json()).revision
  const guest = await browser.newPage()
  const link = api + '/invite/' + feast.token
  const invitation = await (await guest.request.get(link)).json()
  expect(invitation.recipes.length).toBe(2)
  expect(invitation.recipes[0]).not.toHaveProperty('method')
  const send = (recipeIds: string[]) =>
    guest.request.post(link + '/orders', { headers, data: { recipeIds, note: '', nickname: '林' } })
  expect((await send(['r2', 'r2'])).status()).toBe(400)
  expect((await send(['r1', 'r2'])).status()).toBe(409)
  expect((await send(['r3'])).status()).toBe(409)
  expect((await send(['r1'])).status()).toBe(200)
  expect((await send(['r2'])).status()).toBe(409)
  feast.allowEdit = true
  const modified = await save()
  expect(modified.status()).toBe(200)
  data.revision = (await modified.json()).revision
  expect((await send(['r2'])).status()).toBe(200)
  feast.deadline = new Date(Date.now() - 3600000).toISOString()
  expect((await save()).status()).toBe(200)
  expect((await send(['r1'])).status()).toBe(409)
  expect((await (await guest.request.get(link)).json()).recipes).toEqual([])
  const snapshot = await (await page.request.get(admin)).json()
  const orders = snapshot.orders.filter((o: { feastId: string }) => o.feastId === feast.id)
  expect(orders.length).toBe(1)
  expect(orders[0].recipeIds).toEqual(['r2'])
  await page.goto('/recipes/r1')
  await expect(page.locator('.detail-copy h1')).toBeVisible()
  const staleSnap = await (await page.request.get(admin)).json()
  expect((await page.request.put(admin, { headers, data: staleSnap })).status()).toBe(200)
  const favBtn = page.locator('.detail-toolbar button.subtle')
  const beforeFav = (await favBtn.textContent())!.trim()
  await favBtn.click()
  await expect(page.locator('.toast')).toContainText('厨房已在其他设备更新，已为你同步最新内容')
  await favBtn.click()
  await expect(favBtn).toHaveText(beforeFav === '已收藏' ? '收藏' : '已收藏')
  await guest.close()
})

test('透明照片通过 R2 保存，重新取景后保留透明边角', async ({ page }) => {
  await login(page)
  await page.goto('/recipes/new')
  await page.getByLabel('菜名（必填）').fill('透明封面')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ce7735'
    ctx.beginPath()
    ctx.arc(320, 240, 215, 0, Math.PI * 2)
    ctx.fill()
    return canvas.toDataURL().split(',')[1]
  })
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'plate.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  const img = page.locator('.cover-button .plate')
  await expect(img).toHaveAttribute('src', /^\/api\/media\/.+\.webp$/)
  await page.getByText('编辑手记').click()
  await page.getByLabel('裁剪封面').click()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await page.getByText('保存取景', { exact: true }).click()
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  expect(await pixelWidth(img)).toBe(580)
  await page.reload()
  const alpha = await img.evaluate(async (im: HTMLImageElement) => {
    await im.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(im, 0, 0, 100, 75)
    return [ctx.getImageData(1, 1, 1, 1).data[3], ctx.getImageData(50, 38, 1, 1).data[3]]
  })
  expect(alpha).toEqual([0, 255])
})

test('公开菜单仅展示选定菜品和头像，撤销后原地址不可访问', async ({ page, browser }) => {
  await login(page)
  await page.getByLabel('选择头像').setInputFiles('public/demo/52945.jpg')
  await expect(page.getByText('头像已保存')).toBeVisible()
  await page.reload()
  await expect(page.locator('.portrait-row img')).toHaveJSProperty('naturalWidth', 384)
  const guest = await browser.newPage()
  await guest.goto('/')
  await expect(guest.getByText('菜单还在准备中，改天再来看看。')).toBeVisible()
  const kitchen = await (await page.request.get('/api/owner/kitchen')).json()
  const dish = kitchen.recipes.find((r: { name: string }) => r.name === '透明封面')
  const edit = '/recipes/' + dish.id + '/edit'
  await page.goto(edit)
  await page.locator('.intro-input').fill('一碟家常滋味')
  await page.getByLabel('个人心得').fill('不公开的调料')
  await page.getByLabel('公开这道菜').check()
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await expect(page.locator('.detail-copy h1')).toBeVisible()
  const menu = await (await guest.request.get('/api/menu')).json()
  expect(menu.dishes).toHaveLength(1)
  const thumb = menu.dishes[0].versions.thumb
  expect(thumb).toMatch(/^\/api\/media\/.+\?pub=\d+&sig=[0-9a-f]{64}$/)
  expect(menu.avatar).toMatch(/^\/api\/media\/.+\?pub=\d+&sig=[0-9a-f]{64}$/)
  const photo = await guest.request.get(thumb)
  expect(photo.status()).toBe(200)
  expect(photo.headers()['cache-control']).toContain('private')
  const headers = { 'If-None-Match': photo.headers().etag }
  expect((await guest.request.get(thumb, { headers })).status()).toBe(304)
  const repeat = await guest.request.get(thumb)
  console.log('media timings', photo.headers()['server-timing'], repeat.headers()['server-timing'])
  expect(repeat.status()).toBe(200)
  expect(Object.keys(menu.dishes[0])).toEqual(expect.arrayContaining(['name', 'cover', 'intro']))
  expect(JSON.stringify(menu)).not.toMatch(
    /notes|ingredients|method|source|feasts|orders|不公开的调料/,
  )
  expect((await guest.request.get(dish.photos[0].source)).status()).toBe(404)
  expect((await guest.request.get(menu.avatar)).status()).toBe(200)
  for (const width of [1440, 390]) {
    await guest.setViewportSize({ width, height: 844 })
    await guest.goto('/')
    const cardImg = guest.locator('.menu-dish img')
    await expect(cardImg).toHaveAttribute('srcset', /pub=.*sig=.*480w$/)
    expect(await pixelWidth(cardImg)).toBe(480)
    await guest.evaluate(() => document.fonts.ready)
    expect(await guest.evaluate(() => document.body.scrollWidth)).toBe(width)
    await guest.screenshot({ path: 'test-results/menu-' + width + '.png' })
    await guest.getByText('透明封面').click()
    await expect(guest.getByText('一碟家常滋味')).toBeVisible()
    await expect(guest.locator('.modal .recipe-image img')).toHaveAttribute(
      'srcset',
      /480w, .*580w/,
    )
    await guest.getByRole('button', { name: '关闭', exact: true }).click()
  }
  let aborted = false
  await guest.route(
    (u) => u.pathname + u.search === thumb,
    async (route) => {
      if (aborted) return route.continue()
      aborted = true
      await route.abort('connectionfailed')
    },
  )
  await guest.goto('/')
  await expect(guest.locator('.menu-dish img')).toHaveJSProperty('complete', true)
  await expect
    .poll(() => guest.locator('.menu-dish img').evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0)
  expect(aborted).toBe(true)
  await page.goto(edit)
  await page.getByLabel('公开这道菜').uncheck()
  await page.getByRole('button', { name: '保存手记', exact: true }).click()
  await expect(page.locator('.detail-copy h1')).toBeVisible()
  expect((await guest.request.get(thumb, { headers })).status()).toBe(404)
  expect((await guest.request.get(menu.dishes[0].cover)).status()).toBe(404)
  await page.goto('/settings')
  await page.getByText('移除头像').click()
  await expect(page.locator('.portrait-row img')).toHaveCount(0)
  expect((await guest.request.get(menu.avatar)).status()).toBe(404)
  await guest.close()
})

test('旧照片批量补图且保留原图、取景与登录，家宴到期后拒绝缓存重验证', async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page)
  const headers = { Origin: baseURL! }
  const kitchen = '/api/owner/kitchen'
  const data = await (await page.request.get(kitchen)).json()
  const dish = data.recipes.find((r: { name: string }) => r.name === '透明封面')
  const photo = dish.photos[0]
  delete photo.versions
  const feast = {
    ...data.feasts[0],
    id: crypto.randomUUID(),
    token: crypto.randomUUID(),
    status: 'open',
    deadline: new Date(Date.now() + 3600000).toISOString(),
    recipeIds: [dish.id],
  }
  data.feasts.unshift(feast)
  expect((await page.request.put(kitchen, { headers, data })).status()).toBe(200)
  await page.reload()
  await page.getByText('优化旧照片').click()
  await expect(page.locator('.toast')).toContainText('已优化')
  const saved = await (await page.request.get(kitchen)).json()
  const after = saved.recipes.find((r: { id: string }) => r.id === dish.id).photos[0]
  expect(after).toMatchObject(photo)
  expect(after.versions.plate).toBe(true)
  expect(saved.orders).toEqual(data.orders)
  const guest = await browser.newPage()
  const url = after.versions.thumb + '?invite=' + feast.token
  const response = await guest.request.get(url)
  expect(response.status()).toBe(200)
  saved.feasts.find((f: { id: string }) => f.id === feast.id).deadline = new Date(
    Date.now() - 60000,
  ).toISOString()
  expect((await page.request.put(kitchen, { headers, data: saved })).status()).toBe(200)
  expect(
    (
      await guest.request.get(url, { headers: { 'If-None-Match': response.headers().etag } })
    ).status(),
  ).toBe(404)
  await guest.close()
})

test('认证生命周期：初始化密码不可复用、绑定通行密钥、改密与仅限通行密钥登录', async ({
  page,
  baseURL,
}) => {
  await login(page)
  const headers = { Origin: baseURL! }
  const options = (purpose: string) =>
    page.request.post('/api/auth/options', {
      headers,
      data: { purpose, password },
    })
  expect(
    (
      await page.request.post('/api/auth/setup', {
        headers,
        data: { initialPassword: password, newPassword: kitchenPassword },
      })
    ).status(),
  ).toBe(409)
  expect((await options('first')).status()).toBe(409)
  expect((await page.request.post('/api/login', { headers, data: { password } })).status()).toBe(
    404,
  )

  await page.goto('/settings')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `settings-auth ${width}`,
    ).toBe(true)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(
    page.getByRole('button', { name: '仅允许通行密钥登录（关闭密码登录）' }),
  ).toBeDisabled()
  expect(
    (
      await page.request.post('/api/owner/password-policy', {
        headers,
        data: { passwordEnabled: false },
      })
    ).status(),
  ).toBe(409)

  const { session, authenticatorId } = await device(page)
  await page.getByRole('button', { name: '绑定通行密钥', exact: true }).click()
  await expect(page.getByText('通行密钥已绑定')).toBeVisible()
  credential = (await credentials({ session, authenticatorId }))[0]

  await page.getByLabel('新登录密码').fill('new-kitchen-pass-456')
  await page.getByRole('button', { name: '修改登录密码', exact: true }).click()
  await expect(page.getByText('登录密码已更新')).toBeVisible()

  await page.getByRole('button', { name: '仅允许通行密钥登录（关闭密码登录）' }).click()
  await expect(page.getByText('已关闭密码登录，仅允许通行密钥登录')).toBeVisible()

  await page.getByText('退出登录').click()
  await expect(page.getByRole('button', { name: '使用通行密钥登录' })).toBeVisible()
  await expect(page.getByRole('button', { name: '密码登录' })).toHaveCount(0)
  expect(
    (
      await page.request.post('/api/auth/login', {
        headers,
        data: { password: 'new-kitchen-pass-456' },
      })
    ).status(),
  ).toBe(409)
  expect((await options('add')).status()).toBe(401)
  expect((await page.request.get('/api/owner/kitchen')).status()).toBe(401)
  await page.getByRole('button', { name: '使用通行密钥登录' }).click()
  await expect(page.locator('nav').first()).toBeVisible()

  await page.goto('/settings')
  await page.getByRole('button', { name: '开启密码登录', exact: true }).click()
  await expect(page.getByText('已开启密码登录')).toBeVisible()

  const backup = await page.context().newPage()
  await device(backup)
  await backup.goto('/settings')
  await backup.getByText('添加备用通行密钥', { exact: true }).click()
  await expect(backup.getByText('备用通行密钥已添加')).toBeVisible()
  await backup.getByText('退出登录').click()
  for (const width of [1440, 390]) {
    await backup.setViewportSize({ width, height: 844 })
    expect(
      await backup.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `login-dual ${width}`,
    ).toBe(true)
  }
  await backup.setViewportSize({ width: 1280, height: 720 })
  await backup.getByRole('button', { name: '使用通行密钥登录' }).click()
  await expect(backup.locator('nav').first()).toBeVisible()
  await backup.close()
})
