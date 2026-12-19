import { test, expect } from '@playwright/test'
import { timingSafeEqual } from 'node:crypto'
import { SQLite } from '../server/sqlite'
import { createSeed } from '../src/data/seed'
import { EditConflict, mergeEdits } from '../src/data/mergeEdits'
import { feastPhoto } from '../src/data/feastPhoto'
import worker from '../worker/index'
import { save, snapshot, type Bindings } from '../worker/db'

const origin = 'https://kitchen.example.com'
function kitchen() {
  const sqlite = new SQLite(':memory:')
  const db = sqlite as unknown as D1Database
  const env = {
    DB: db,
    APP_ORIGIN: origin,
    ADMIN_PASSWORD: crypto.randomUUID(),
    equalBytes: timingSafeEqual,
    PHOTOS: {
      get: async () => ({
        body: new Uint8Array([255, 216, 255]),
        httpMetadata: { contentType: 'image/jpeg' },
      }),
    },
  } as unknown as Bindings
  async function call(path: string, body?: unknown, cookie = '', method = body ? 'POST' : 'GET') {
    return worker.fetch(
      new Request(origin + path, {
        method,
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
    )
  }
  async function login(password: string, setup = false) {
    const response = await (setup
      ? call('/api/auth/setup', { initialPassword: env.ADMIN_PASSWORD, newPassword: password })
      : call('/api/auth/login', { password }))
    expect(response.status).toBe(200)
    return response.headers.get('set-cookie')!.split(';')[0]
  }
  return { call, login, db, close: () => sqlite.close() }
}

test('跨设备改密后只保留本机，域名不一致和最后一把密钥受保护', async () => {
  const { call, login, db, close } = kitchen()
  try {
    const current = await login('password-one', true)
    const other = await login('password-one')
    const post = (path: string, data: object) => call('/api/owner/' + path, data, current)
    expect((await post('password', { newPassword: 'password-two' })).status).toBe(200)
    expect((await call('/api/owner/session', undefined, other)).status).toBe(401)
    await db
      .prepare(
        "INSERT INTO passkeys(id,public_key,counter,rp_id) VALUES('test',x'00',0,'old.example.com')",
      )
      .run()
    expect((await post('password-policy', { passwordEnabled: false })).status).toBe(409)
    await db.prepare("UPDATE passkeys SET rp_id='kitchen.example.com'").run()
    expect((await post('password-policy', { passwordEnabled: false })).status).toBe(200)
    expect((await post('password', { newPassword: 'password-three' })).status).toBe(200)
    expect((await (await call('/api/auth/status')).json()).canPasswordLogin).toBe(false)
    expect((await post('devices', { action: 'remove', id: 'test' })).status).toBe(409)
    expect((await post('devices', { action: 'rename', id: 'test', name: '备用钥匙' })).status).toBe(
      200,
    )
    const devices = await (await call('/api/owner/devices', undefined, current)).json()
    expect(devices.keys[0].name).toBe('备用钥匙')
    expect(devices.sessions).toHaveLength(1)
    expect((await post('password-policy', { passwordEnabled: true })).status).toBe(200)
    expect((await post('devices', { action: 'remove', id: 'test' })).status).toBe(200)
    const another = await login('password-three')
    expect((await post('devices', { action: 'signoutOthers' })).status).toBe(200)
    expect((await call('/api/owner/session', undefined, another)).status).toBe(401)
    await db.prepare('UPDATE sessions SET expires=unixepoch()+300').run()
    expect((await post('devices', { action: 'recovery' })).status).toBe(403)
  } finally {
    close()
  }
})

test('手机设置可操作，备份缺单拒绝导入，恢复码只可用一次', async ({ page }) => {
  const { call, login, close } = kitchen()
  try {
    const cookie = await login('password-one', true)
    await login('password-one')
    let writes = 0
    await page.route('**/api/**', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (req.method() !== 'GET') writes++
      const result = await call(
        url.pathname + url.search,
        req.postData() ? req.postDataJSON() : undefined,
        cookie,
        req.method(),
      )
      await route.fulfill({ status: result.status, json: await result.json() })
    })
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/settings')
    await page.locator('input[accept=".json"]').setInputFiles({
      name: 'broken.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...createSeed(), orders: undefined })),
    })
    await expect(page.getByText(/备份不完整/)).toBeVisible()
    expect(writes).toBe(0)
    await page.getByText('登录设备与恢复码').click()
    await expect(page.getByText('退出其他设备')).toBeVisible()
    await expect(page.getByText(/备份不完整/)).toBeHidden()
    await page.locator('.security-tools').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: 'artifacts/security-mobile.png' })
    await page.getByText('退出其他设备').click()
    await expect(page.getByText('退出该设备')).toHaveCount(0)
    await page.getByText('生成恢复码').click()
    const code = await page.locator('.security-tools code').innerText()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
    await page.getByText('已保存').click()
    await page.getByText('退出登录').click()
    await page.getByText('使用恢复码').click()
    await page.getByLabel('一次性恢复码').fill(code)
    await page.getByLabel('重设密码').fill('new-password')
    await page.getByText('确认恢复').click()
    await expect(page.getByText('密码已重设，请用新密码登录。')).toBeVisible()
    expect(
      (await call('/api/auth/recover', { code, newPassword: 'different-password' })).status,
    ).toBe(401)
    await login('new-password')
  } finally {
    close()
  }
})

test('不同字段合并保留可见范围和邀请状态，同字段冲突保留原记录', () => {
  const {
    recipes: [r],
    feasts: [f],
  } = createSeed()
  const current = {
    ...f,
    token: crypto.randomUUID(),
    status: 'closed' as const,
    finalMenu: { r2: 2 },
  }
  expect(mergeEdits(f, { ...f, name: '新标题' }, current)).toEqual({ ...current, name: '新标题' })
  expect(mergeEdits(r, { ...r, notes: '新心得' }, { ...r, published: false })).toMatchObject({
    notes: '新心得',
    published: false,
  })
  expect(() => mergeEdits(r, { ...r, notes: '一' }, { ...r, notes: '二' })).toThrow(EditConflict)
})

test('家宴移除菜品与取消公开立即收回图片权限，其他图片保持可用', async () => {
  const { call, login, db, close } = kitchen()
  try {
    const owner = await login('password-one', true)
    const seed = createSeed()
    const recipes = seed.recipes.slice(0, 2).map((r, i) => ({
      ...r,
      published: true,
      photos: [{ id: 'photo', url: '/api/media/' + String(i + 1).repeat(64) + '.jpeg' }],
    }))
    const f = {
      ...seed.feasts[0],
      cover: '',
      token: crypto.randomUUID(),
      recipeIds: recipes.map((r) => r.id),
      deadline: new Date(Date.now() + 600000).toISOString(),
      status: 'open' as const,
    }
    expect(await save(db, { ...seed, revision: 0, recipes, feasts: [f] })).toBe(true)
    const menu = await (await call('/api/menu')).json()
    const invite = await (await call('/api/invite/' + f.token)).json()
    const pub = menu.dishes.find((d: { id: string }) => d.id === recipes[0].id).cover
    const old = feastPhoto(invite.feasts[0], invite.recipes).src
    expect((await call(old)).status).toBe(200)
    expect((await call(pub)).status).toBe(200)
    const next = { ...f, recipeIds: [recipes[1].id], date: new Date().toISOString() }
    const body = {
      revision: 1,
      recipes: [{ ...recipes[0], published: false }],
      feasts: [next],
      deleted: [],
    }
    const saved = await call('/api/owner/kitchen', body, owner, 'PATCH')
    expect(saved.status).toBe(200)
    expect((await saved.json()).recipes).toHaveLength(1)
    expect((await call('/api/owner/kitchen', body, owner, 'PATCH')).status).toBe(409)
    expect((await snapshot(db)).recipes).toHaveLength(2)
    expect((await call(old)).status).toBe(404)
    expect((await call(pub)).status).toBe(404)
    expect(
      (await call(menu.dishes.find((d: { id: string }) => d.id === recipes[1].id).cover)).status,
    ).toBe(200)
  } finally {
    close()
  }
})
