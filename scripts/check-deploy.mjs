// Run the exact generic Worker bundle against disposable in-memory bindings.
import { convertV4MiniflareOptions, Miniflare, Log, LogLevel } from 'miniflare'
import { readFileSync, readdirSync } from 'node:fs'
import { unstable_splitSqlQuery } from 'wrangler'
import { createHash, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
const script = readFileSync('.local/bundle/index.js', 'utf8')

// Use Wrangler's parser to keep multi-statement triggers intact.
async function migrate(db, checkUpgrade) {
  for (const file of readdirSync('migrations')
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    const statements = unstable_splitSqlQuery(readFileSync('migrations/' + file, 'utf8'))
    await db.batch(statements.map((sql) => db.prepare(sql)))
    if (checkUpgrade && file === '0002_passkeys.sql') await checkUpgrade()
  }
}

function extractCookie(setCookieHeader, name) {
  if (!setCookieHeader) return ''
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`))
  return match ? `${name}=${match[1]}` : ''
}

for (const origin of ['', 'https://family.example.workers.dev', 'https://kitchen.example.org']) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: 'hometable',
          modules: true,
          script,
          compatibilityDate: '2026-06-01',
          bindings: { APP_ORIGIN: origin },
          d1Databases: ['DB'],
          r2Buckets: ['PHOTOS'],
        },
      ],
      log: new Log(LogLevel.ERROR),
    }),
  )
  try {
    const base = origin || 'https://unconfigured.example.org'
    const get = async (path, headers = {}) => mf.dispatchFetch(base + path, { headers })
    const post = async (path, body, { from = origin, cookie = '', method = 'POST' } = {}) =>
      mf.dispatchFetch(base + path, {
        method,
        headers: {
          origin: from,
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify(body),
      })
    assert.equal((await get('/api/home')).status, origin ? 503 : 403)
    if (!origin) continue
    const db = await mf.getD1Database('DB')
    await migrate(db, async () => {
      assert.equal((await get('/api/home')).status, 503)
      await db.prepare("INSERT INTO sessions VALUES('upgrade-test',unixepoch()+3600)").run()
    })
    assert.equal(
      await db.prepare("SELECT digest FROM sessions WHERE digest='upgrade-test'").first('digest'),
      'upgrade-test',
    )
    // The previously deployed Worker must still be able to log in after migration.
    await db.prepare("INSERT INTO sessions VALUES('rollback-test',unixepoch()+3600)").run()
    assert.deepEqual((await (await get('/api/home')).json()).dishes, [])
    const key = 'a'.repeat(64) + '.jpeg'
    const bytes = readFileSync('public/demo/52945.jpg')
    const bucket = await mf.getR2Bucket('PHOTOS')
    await bucket.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } })
    const path = '/api/media/' + key
    await db.prepare("UPDATE kitchen SET profile=json_set(profile,'$.avatar',?)").bind(path).run()
    for (let i = 0; i < 2; i++) {
      const photo = await get(path)
      assert.equal(photo.status, 200)
      assert.equal((await photo.arrayBuffer()).byteLength, bytes.byteLength)
      console.log('media', photo.headers.get('server-timing'))
    }
    assert.equal((await get('/api/_blob/' + key)).status, 404)
    await db.prepare("UPDATE kitchen SET profile=json_remove(profile,'$.avatar')").run()
    assert.equal((await get(path)).status, 404)
    const options = (password, from = origin) =>
      post('/api/auth/options', { purpose: 'first', password }, { from })
    const password = randomBytes(24).toString('hex')
    assert.equal((await options(password)).status, 401)
    await db
      .prepare('INSERT INTO bootstrap VALUES(1,?,unixepoch()+86400)')
      .bind(createHash('sha256').update(password).digest('hex'))
      .run()
    assert.equal((await options(password, 'https://other.example.org')).status, 403)
    assert.equal(
      (
        await mf.dispatchFetch('https://other.example.org/api/home', {
          headers: { 'X-Forwarded-Host': new URL(origin).host },
        })
      ).status,
      403,
    )
    const reply = await options(password)
    assert.equal(reply.status, 200)
    assert.equal((await reply.json()).rp.id, new URL(origin).hostname)
    assert.match(reply.headers.get('set-cookie'), /Secure/i)

    // Password-first auth status, setup, login, policy, and passkey 'add' options
    assert.deepEqual(await (await get('/api/auth/status')).json(), {
      initialized: false,
      hasPasskey: false,
      passwordEnabled: false,
      hasPassword: false,
      canPasswordLogin: false,
    })
    assert.equal(
      (
        await post('/api/auth/setup', {
          initialPassword: 'wrong-initial-password',
          newPassword: 'kitchen-password-123',
        })
      ).status,
      401,
    )
    assert.equal(
      (
        await post('/api/auth/setup', {
          initialPassword: password,
          newPassword: 'short',
        })
      ).status,
      400,
    )
    const setupRes = await post('/api/auth/setup', {
      initialPassword: password,
      newPassword: 'kitchen-password-123',
    })
    assert.equal(setupRes.status, 200)
    assert.match(setupRes.headers.get('set-cookie'), /Secure/i)
    assert.deepEqual(await (await get('/api/auth/status')).json(), {
      initialized: true,
      hasPasskey: false,
      passwordEnabled: true,
      hasPassword: true,
      canPasswordLogin: true,
    })
    assert.equal(
      (
        await post('/api/auth/setup', {
          initialPassword: password,
          newPassword: 'kitchen-password-123',
        })
      ).status,
      409,
    )
    assert.equal((await options(password)).status, 409)
    assert.equal((await post('/api/auth/login', { password: 'wrong-password' })).status, 401)
    const loginRes = await post('/api/auth/login', { password: 'kitchen-password-123' })
    assert.equal(loginRes.status, 200)
    let ownerCookie = extractCookie(loginRes.headers.get('set-cookie'), 'ht_owner')
    assert.ok(ownerCookie)
    assert.equal(
      (
        await post(
          '/api/owner/password-policy',
          { passwordEnabled: false },
          { cookie: ownerCookie },
        )
      ).status,
      409,
    )
    assert.equal(
      (
        await post(
          '/api/owner/password',
          { newPassword: 'kitchen-password-456' },
          { cookie: ownerCookie },
        )
      ).status,
      200,
    )
    assert.equal((await get('/api/owner/kitchen', { cookie: ownerCookie })).status, 200)
    const reloginRes = await post('/api/auth/login', { password: 'kitchen-password-456' })
    assert.equal(reloginRes.status, 200)
    ownerCookie = extractCookie(reloginRes.headers.get('set-cookie'), 'ht_owner')
    assert.equal(
      (await post('/api/auth/options', { purpose: 'add' }, { cookie: ownerCookie })).status,
      200,
    )

    // Granular recipe/feast patches, signed media ACL, category order, guest concurrency, and overwrite restore
    const token = '11111111-1111-4111-8111-111111111111'
    const future = new Date(Date.now() + 86400_000).toISOString()
    const seedPayload = {
      revision: 0,
      host: '主人',
      categories: ['荤菜', '素菜', '汤品'],
      tags: ['家常'],
      recipes: [
        {
          id: 'r1',
          name: '清炖鸡汤',
          intro: '暖胃',
          category: '汤品',
          tags: [],
          photos: [{ id: 'p1', url: path }],
          ingredients: '',
          method: '',
          notes: '',
          time: '40分钟',
          difficulty: '家常',
          published: true,
          favorite: false,
          createdAt: '2026-12-01T10:00:00.000Z',
        },
        {
          id: 'r2',
          name: '红烧肉',
          intro: '下饭',
          category: '荤菜',
          tags: [],
          photos: [],
          ingredients: '',
          method: '',
          notes: '',
          time: '60分钟',
          difficulty: '拿手',
          published: false,
          favorite: false,
          createdAt: '2026-12-02T10:00:00.000Z',
        },
        {
          id: 'r3',
          name: '水果拼盘',
          intro: '解腻',
          category: '时令水果',
          tags: [],
          photos: [],
          ingredients: '',
          method: '',
          notes: '',
          time: '5分钟',
          difficulty: '快手',
          published: false,
          favorite: false,
          createdAt: '2026-12-03T10:00:00.000Z',
        },
      ],
      feasts: [
        {
          id: 'f1',
          name: '周末家宴',
          welcome: '欢迎',
          date: '',
          deadline: future,
          cover: path,
          recipeIds: ['r1', 'r2', 'r3'],
          max: 3,
          allowEdit: true,
          token,
          status: 'open',
          finalMenu: {},
        },
      ],
    }
    const saveRes = await post('/api/owner/kitchen', seedPayload, {
      cookie: ownerCookie,
      method: 'PUT',
    })
    assert.equal(saveRes.status, 200)
    const saved = await saveRes.json()
    assert.equal(saved.revision, 1)

    // Signed public menu URLs & epoch invalidation
    const menuRes = await get('/api/menu')
    assert.equal(menuRes.status, 200)
    const menu = await menuRes.json()
    const signedPubCover = menu.dishes[0].cover
    assert.match(signedPubCover, /\?pub=1&sig=[0-9a-f]{64}$/)
    assert.equal((await get(signedPubCover)).status, 200)
    assert.equal(
      (await get(signedPubCover.slice(0, -1) + (signedPubCover.endsWith('0') ? '1' : '0'))).status,
      404,
    )

    // Guest invite category ordering + signed media URLs
    const inviteRes = await get('/api/invite/' + token)
    assert.equal(inviteRes.status, 200)
    const guestCookie = extractCookie(inviteRes.headers.get('set-cookie'), 'ht_guest')
    assert.ok(guestCookie)
    const inviteData = await inviteRes.json()
    assert.deepEqual(inviteData.categories, ['荤菜', '汤品', '时令水果'])
    const signedInviteCover = inviteData.feasts[0].cover
    assert.match(signedInviteCover, /\?invite=.*&exp=\d+&sig=[0-9a-f]{64}$/)
    assert.equal((await get(signedInviteCover)).status, 200)
    assert.equal((await get(signedInviteCover.replace(/exp=\d+/, 'exp=1'))).status, 404)

    // Granular favorite patch & feast patch + guest submit concurrency
    assert.equal(
      (
        await post(
          '/api/owner/recipes/missing/favorite',
          { revision: 1, favorite: true },
          { cookie: ownerCookie, method: 'PATCH' },
        )
      ).status,
      404,
    )
    const favRes = await post(
      '/api/owner/recipes/r1/favorite',
      { revision: 1, favorite: true },
      { cookie: ownerCookie, method: 'PATCH' },
    )
    assert.equal(favRes.status, 200)
    assert.deepEqual(await favRes.json(), { revision: 2 })
    assert.equal(
      (
        await post(
          '/api/owner/recipes/r1/favorite',
          { revision: 1, favorite: false },
          { cookie: ownerCookie, method: 'PATCH' },
        )
      ).status,
      409,
    )
    // Guest submits order even though kitchen.revision incremented to 2!
    const guestSubmitRes = await post(
      `/api/invite/${token}/orders`,
      { nickname: '小王', recipeIds: ['r1'], note: '' },
      { cookie: guestCookie },
    )
    assert.equal(guestSubmitRes.status, 200)

    const feastPatchRes = await post(
      '/api/owner/feasts/f1',
      { revision: 2, patch: { finalMenu: { r1: 2 } } },
      { cookie: ownerCookie, method: 'PATCH' },
    )
    assert.equal(feastPatchRes.status, 200)
    const feastPatched = await feastPatchRes.json()
    assert.equal(feastPatched.revision, 3)
    assert.deepEqual(feastPatched.feast.finalMenu, { r1: 2 })

    // Unpublish r1 increments media_epoch -> old signed pub URL becomes 404 immediately
    const unpubRes = await post(
      '/api/owner/kitchen',
      {
        ...seedPayload,
        revision: 3,
        recipes: seedPayload.recipes.map((r) => (r.id === 'r1' ? { ...r, published: false } : r)),
        feasts: [feastPatched.feast],
      },
      { cookie: ownerCookie, method: 'PUT' },
    )
    assert.equal(unpubRes.status, 200)
    assert.equal((await get(signedPubCover)).status, 404)

    // Backup overwrite: true replaces existing recipes, feasts, and orders
    const latest = await get('/api/owner/kitchen', { cookie: ownerCookie })
    assert.equal(latest.status, 200)
    const { orderRevision } = await latest.json()
    assert.equal(orderRevision, 1)
    const restore = (version) =>
      post(
        '/api/owner/kitchen',
        {
          revision: 4,
          orderRevision: version,
          host: '新主人',
          categories: ['荤菜'],
          tags: [],
          recipes: [],
          feasts: [],
          restoreOrders: [],
          overwrite: true,
        },
        { cookie: ownerCookie, method: 'PUT' },
      )
    assert.equal((await restore()).status, 400)
    assert.equal((await restore(orderRevision - 1)).status, 409)
    const point = () => get('/api/owner/restore-point', { cookie: ownerCookie })
    assert.equal((await point()).status, 404)
    const overwriteRes = await restore(orderRevision)
    assert.equal(overwriteRes.status, 200)
    const overwritten = await overwriteRes.json()
    assert.equal(overwritten.recipes.length, 0)
    assert.equal(overwritten.feasts.length, 0)
    assert.equal(overwritten.orders.length, 0)
    assert.equal((await get('/api/owner/restore-point')).status, 401)
    const previous = await (await point()).json()
    assert.equal(previous.recipes.length, seedPayload.recipes.length)
    assert.equal(previous.feasts[0].token, '')
    assert.equal(previous.orders.length, 1)

    // Redeem once, revoke existing sessions, and check the new login without printing credentials.
    const response = await post(
      '/api/owner/devices',
      { action: 'recovery' },
      { cookie: ownerCookie },
    )
    assert.equal(response.status, 200)
    const { code } = await response.json()
    assert.ok(typeof code === 'string' && code.length > 0)
    const newPassword = randomBytes(20).toString('hex')
    const recover = () => post('/api/auth/recover', { code, newPassword })
    assert.equal((await recover()).status, 200)
    assert.equal((await point()).status, 401)
    assert.equal((await recover()).status, 401)
    assert.equal((await post('/api/auth/login', { password: newPassword })).status, 200)

    console.log('passed', origin)
  } finally {
    await mf.dispose()
  }
}

// Verify ADMIN_PASSWORD env var (>= 8 chars) works for one-click production deploy without bootstrap SQL
{
  const origin = 'https://oneclick.example.workers.dev'
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: 'hometable',
          modules: true,
          script,
          compatibilityDate: '2026-06-01',
          bindings: { APP_ORIGIN: origin, ADMIN_PASSWORD: 'env-init-password' },
          d1Databases: ['DB'],
          r2Buckets: ['PHOTOS'],
        },
      ],
      log: new Log(LogLevel.ERROR),
    }),
  )
  try {
    const db = await mf.getD1Database('DB')
    await migrate(db)
    const setupRes = await mf.dispatchFetch(origin + '/api/auth/setup', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        initialPassword: 'env-init-password',
        newPassword: 'owner-login-999',
      }),
    })
    assert.equal(setupRes.status, 200)
    const ownerCookie = extractCookie(setupRes.headers.get('set-cookie'), 'ht_owner')
    assert.ok(ownerCookie)
    console.log('passed env ADMIN_PASSWORD one-click deploy')
  } finally {
    await mf.dispose()
  }
}
