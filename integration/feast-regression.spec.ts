import { test as base, expect } from '@playwright/test'
import { SQLite } from '../server/sqlite'
import { createSeed } from '../src/data/seed'
import worker from '../worker/index'
import { digest } from '../worker/auth'
import { save, snapshot, submit, type Bindings } from '../worker/db'

// Exercise real Worker handlers against an isolated kitchen. The shared suite
// also tests first-time setup, so these tests must never claim its database.
const test = base.extend<{ db: D1Database }>({
  db: async ({ browserName: _browserName }, provide) => {
    const sqlite = new SQLite(':memory:')
    const db = sqlite as unknown as D1Database
    try {
      const seed = createSeed()
      const recipes = ['甲菜', '乙菜'].map((name, index) => ({
        ...seed.recipes[0],
        id: index === 0 ? 'a' : 'b',
        name,
        photos: [],
      }))
      const feast = {
        ...seed.feasts[0],
        id: 'dinner',
        token: crypto.randomUUID(),
        status: 'open' as const,
        deadline: new Date(Date.now() + 3600000).toISOString(),
        cover: '',
        recipeIds: ['a', 'b'],
        allowEdit: true,
        max: 1,
        finalMenu: {},
      }
      await save(db, { ...seed, revision: 0, recipes, feasts: [feast] })
      await db
        .prepare('INSERT INTO sessions(digest,expires) VALUES(?,unixepoch()+600)')
        .bind(await digest('owner'))
        .run()
      await provide(db)
    } finally {
      sqlite.close()
    }
  },
})

function dispatch(db: D1Database, path: string, method = 'GET', body?: string) {
  const origin = 'https://kitchen.example.com'
  return worker.fetch(
    new Request(origin + path, {
      method,
      body,
      headers: { origin, cookie: 'ht_owner=owner; ht_guest=guest' },
    }),
    { DB: db, APP_ORIGIN: origin } as Bindings,
  )
}

test('点单提交与主人编辑交错时拒绝过时选择，昵称修改不重写菜名快照', async ({ db }) => {
  const before = await snapshot(db)
  const feast = before.feasts[0]
  const input = { nickname: '小林', recipeIds: ['a'], note: '不吃辣', expectedUpdatedAt: null }
  // The read is complete when batch returns. Interleave a real menu update
  // here before submit issues the conditional INSERT.
  const interleaved = {
    prepare: db.prepare.bind(db),
    batch: async (statements: D1PreparedStatement[]) => {
      const rows = await db.batch(statements)
      expect(await save(db, { ...before, feasts: [{ ...feast, recipeIds: ['b'] }] })).toBe(true)
      return rows
    },
  } as D1Database
  expect(await submit(interleaved, feast.token, 'g', input)).toBe(false)
  expect((await snapshot(db)).orders).toHaveLength(0)
  const path = '/api/invite/' + feast.token
  const initial = await (await dispatch(db, path)).json()
  expect(await (await dispatch(db, path + '?since=' + initial.inviteVersion)).json()).toEqual({
    unchanged: true,
  })
  const send = (order: unknown) => dispatch(db, path + '/orders', 'POST', JSON.stringify(order))
  const accepted = await (await send({ ...input, recipeIds: ['b'] })).json()
  expect(accepted.receipt.recipeNames).toEqual({ b: '乙菜' })
  expect((await send({ ...input, recipeIds: ['b'] })).status).toBe(409)
  const current = await snapshot(db)
  expect(current.orderRevision).toBe(1)
  expect(
    await save(db, { ...current, recipes: current.recipes.map((r) => ({ ...r, name: '新菜名' })) }),
  ).toBe(true)
  const rename = { rename: true, nickname: '小陆', expectedUpdatedAt: accepted.receipt.updatedAt }
  expect((await send(rename)).status).toBe(200)
  expect((await send(rename)).status).toBe(409)
  const latest = await (await dispatch(db, '/api/owner/orders?since=1')).json()
  expect(latest.orders[0]).toMatchObject({
    nickname: '小陆',
    recipeNames: { b: '乙菜' },
    note: '不吃辣',
  })
  expect(await (await dispatch(db, '/api/owner/orders?since=2')).json()).toEqual({
    unchanged: true,
  })
})

test('访客回执与草稿分离，移走已选菜品后不占限选名额', async ({ page, db }) => {
  const token = (await snapshot(db)).feasts[0].token
  const path = '/invite/' + token
  await dispatch(
    db,
    '/api' + path + '/orders',
    'POST',
    JSON.stringify({ nickname: '小林', recipeIds: ['a'], note: '原备注' }),
  )
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const response = await dispatch(
      db,
      url.pathname + url.search,
      req.method(),
      req.postData() ?? undefined,
    )
    await route.fulfill({ status: response.status, json: await response.json() })
  })
  await page.goto(path + '/menu')
  await page.getByLabel('取消甲菜', { exact: true }).click()
  await page.getByLabel('选择乙菜', { exact: true }).click()
  await page.getByText('选好了，下一步').click()
  await page.locator('textarea').fill('草稿')
  await page.getByRole('button', { name: '修改昵称' }).click()
  await page.getByLabel('你的昵称').fill('新昵称')
  await page.getByText('保存昵称').click()
  await expect(page.getByText('昵称已更新')).toBeVisible()
  await page.goto(path + '/success')
  await expect(page.locator('.success-ticket')).toContainText('甲菜')
  await expect(page.locator('.success-ticket')).toContainText('原备注')
  await expect(page.locator('.success-ticket')).not.toContainText('乙菜')
  await page.getByText('再调整一下').click()
  await expect(page.getByLabel('取消乙菜', { exact: true })).toBeVisible()
  const current = await snapshot(db)
  await save(db, { ...current, feasts: [{ ...current.feasts[0], recipeIds: ['a'] }] })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('.selected-count')).toHaveText('0')
  await page.getByLabel('选择甲菜', { exact: true }).click()
  await expect(page.locator('.selected-count')).toHaveText('1')
})

test('网络慢时连续调整最终菜单按队列中最新状态保存', async ({ page, db }) => {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'PATCH') await wait
    const response = await dispatch(
      db,
      url.pathname + url.search,
      req.method(),
      req.postData() ?? undefined,
    )
    await route.fulfill({ status: response.status, json: await response.json() })
  })
  await page.goto('/feasts/dinner')
  await page.getByText('最终家宴菜单', { exact: true }).click()
  await page.locator('details.add-final summary').click()
  try {
    await page.getByRole('button', { name: '甲菜', exact: true }).click()
    await page.getByRole('button', { name: '乙菜', exact: true }).click()
  } finally {
    release()
  }
  await expect(page.locator('.quantity')).toHaveCount(2)
  expect((await snapshot(db)).feasts[0].finalMenu).toEqual({ a: 1, b: 1 })
})
