import { publicMenu } from '../src/data/menu'
import type { Recipe, Store } from '../src/types'
import { Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import {
  active,
  favoritePatch,
  feastPatch,
  invitation,
  changes,
  patchKitchen,
  previousKitchen,
  patchFeast,
  patchRecipeFavorite,
  payload,
  save,
  selection,
  snapshot,
  submit,
  type Bindings,
} from './db'

import { admin, options, digest, authRoutes, ownerAuthRoutes } from './auth'

const encoder = new TextEncoder()
const mediaKeys = new WeakMap<D1Database, { raw: string; key: CryptoKey }>()

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
function fromHex(hex: string) {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null
  const bytes = new Uint8Array(32)
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}
async function importHmacKey(db: D1Database, secret: string) {
  const cached = mediaKeys.get(db)
  if (cached?.raw === secret) return cached.key
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  mediaKeys.set(db, { raw: secret, key })
  return key
}
async function getMediaKey(db: D1Database, knownSecret?: string) {
  if (knownSecret) return importHmacKey(db, knownSecret)
  const cached = mediaKeys.get(db)
  if (cached) return cached.key
  let row = await db
    .prepare('SELECT media_secret FROM kitchen WHERE id=1')
    .first<{ media_secret: string }>()
  if (!row) return null
  if (!row.media_secret) {
    const generated = crypto.randomUUID() + crypto.randomUUID()
    await db
      .prepare("UPDATE kitchen SET media_secret=? WHERE id=1 AND media_secret=''")
      .bind(generated)
      .run()
    row = await db
      .prepare('SELECT media_secret FROM kitchen WHERE id=1')
      .first<{ media_secret: string }>()
  }
  if (!row?.media_secret) return null
  return importHmacKey(db, row.media_secret)
}
async function signHmac(key: CryptoKey, message: string) {
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return toHex(new Uint8Array(sig))
}
async function verifyHmac(key: CryptoKey, sigHex: string, message: string) {
  const sigBytes = fromHex(sigHex)
  if (!sigBytes) return false
  return crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(message))
}

const app = new Hono<{ Bindings: Bindings }>().basePath('/api')
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  const url = new URL(c.req.url)
  const local =
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1'].includes(url.hostname) &&
    c.env.LOCAL_DEV === '1'
  if (c.env.APP_ORIGIN ? url.protocol !== 'https:' || url.origin !== c.env.APP_ORIGIN : !local)
    return c.json({ error: '请在 Worker 中配置正式 HTTPS 地址 APP_ORIGIN' }, 403)
  if (c.req.method !== 'GET' && c.req.header('Origin') !== new URL(c.req.url).origin)
    return c.json({ error: '请求来源无效' }, 403)
  await next()
})
app.use(
  '*',
  bodyLimit({
    maxSize: 8 * 1024 * 1024,
    onError: (c) => c.json({ error: '单次请求超过 8 MB' }, 413),
  }),
)
app.onError((err, c) => {
  if (/no such (table|column)|has no column named/i.test(err.message))
    return c.json({ error: '请先完成 D1 数据库迁移' }, 503)
  if (err instanceof SyntaxError) return c.json({ error: '数据格式错误' }, 400)
  console.error('HomeTable request failed', err.name)
  return c.json({ error: '服务暂时无法保存，请稍后重试' }, 500)
})
authRoutes(app)
app.post('/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE digest=?')
    .bind(await digest(getCookie(c, 'ht_owner') ?? ''))
    .run()
  deleteCookie(c, 'ht_owner', { path: '/' })
  return c.json({ ok: true })
})
app.use('/owner/*', async (c, next) => {
  if (!(await admin(c))) return c.json({ error: '请先登录厨房' }, 401)
  await next()
})
ownerAuthRoutes(app)
app.get('/owner/kitchen', async (c) => c.json(await snapshot(c.env.DB)))
app.get('/owner/restore-point', async (c) => {
  const store = await previousKitchen(c.env.DB)
  return store ? c.json(store) : c.json({ error: '暂无覆盖前的备份' }, 404)
})
app.get('/owner/storage', async (c) => {
  const point = await c.env.DB.prepare(
    "SELECT created FROM restore_point WHERE kind='profile'",
  ).first<number>('created')
  return c.json({ point, ...(await c.env.storageStatus?.()) })
})
app.patch('/owner/kitchen', async (c) => {
  const parsed = changes.safeParse(await c.req.json())
  if (!parsed.success)
    return c.json({ error: '请检查数据格式：' + parsed.error.issues[0].path.join('.') }, 400)
  if (!(await patchKitchen(c.env.DB, parsed.data)))
    return c.json({ error: '厨房已更新，请核对最新内容' }, 409)
  return c.json({ ...parsed.data, revision: parsed.data.revision + 1 })
})
app.put('/owner/kitchen', async (c) => {
  const parsed = payload.safeParse(await c.req.json())
  if (!parsed.success)
    return c.json({ error: '请检查数据格式：' + parsed.error.issues[0].path.join('.') }, 400)
  if (
    parsed.data.overwrite &&
    (!parsed.data.restoreOrders || parsed.data.orderRevision === undefined)
  )
    return c.json({ error: '备份不完整或缺少订单版本，请重新导出并检查' }, 400)
  if (!(await save(c.env.DB, parsed.data)))
    return c.json({ error: '厨房已更新或备份引用不完整，请核对后重试。' }, 409)
  return c.json(await snapshot(c.env.DB))
})
app.patch('/owner/recipes/:id/favorite', async (c) => {
  const parsed = favoritePatch.safeParse(await c.req.json())
  if (!parsed.success)
    return c.json({ error: '请检查数据格式：' + parsed.error.issues[0].path.join('.') }, 400)
  const result = await patchRecipeFavorite(c.env.DB, c.req.param('id'), parsed.data)
  if (result.status === 404) return c.json({ error: '菜谱不存在' }, 404)
  if (result.status === 409) return c.json({ error: '厨房已更新，请刷新后再试' }, 409)
  return c.json({ revision: result.revision })
})
app.patch('/owner/feasts/:id', async (c) => {
  const parsed = feastPatch.safeParse(await c.req.json())
  if (!parsed.success)
    return c.json({ error: '请检查数据格式：' + parsed.error.issues[0].path.join('.') }, 400)
  const result = await patchFeast(c.env.DB, c.req.param('id'), parsed.data)
  if (result.status === 404) return c.json({ error: '家宴不存在' }, 404)
  if (result.status === 409) return c.json({ error: '厨房已更新，请刷新后再试' }, 409)
  return c.json({ revision: result.revision, feast: result.feast })
})
app.get('/owner/session', (c) => c.json({ ok: true }))
app.get('/owner/orders', async (c) => {
  const since = c.req.query('since')
  const orderRevision =
    since !== undefined
      ? await c.env.DB.prepare('SELECT order_revision FROM kitchen WHERE id=1').first<number>(
          'order_revision',
        )
      : null
  if (orderRevision !== null && since === String(orderRevision)) return c.json({ unchanged: true })
  const { results } = await c.env.DB.prepare('SELECT data FROM orders ORDER BY updated DESC').all<{
    data: string
  }>()
  const orders = results.map((r) => JSON.parse(r.data))
  return c.json(since === undefined ? orders : { orderRevision, orders })
})
app.post('/owner/photos', async (c) => {
  const bytes = await c.req.arrayBuffer()
  const prefix = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 12))
  const sig = String.fromCharCode(...prefix)
  const format = sig.startsWith('\xff\xd8\xff')
    ? 'jpeg'
    : sig.startsWith('\x89PNG\r\n\x1a\n')
      ? 'png'
      : sig.startsWith('RIFF') && sig.endsWith('WEBP')
        ? 'webp'
        : ''
  if (!format) return c.json({ error: '照片格式无效' }, 400)
  const key = (await digest(bytes)) + '.' + format
  await c.env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: 'image/' + format } })
  return c.json({ url: '/api/media/' + key })
})
// Unreferenced objects have a grace period for interrupted saves. Scan and
// delete use the same checks and never accept arbitrary object keys.
app.post('/owner/unused-photos', async (c) => {
  const { remove } = await c.req.json<{ remove: boolean }>()
  const keys: string[] = []
  let cursor: string | undefined
  const cutoff = Date.now() - 7 * 86400000
  do {
    const page = await c.env.PHOTOS.list({ cursor })
    for (const file of page.objects) {
      if (file.uploaded.getTime() < cutoff && /^[a-f0-9]{64}\.(jpeg|webp|png)$/.test(file.key))
        keys.push(file.key)
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  const previous = await previousKitchen(c.env.DB)
  const used = new Set<string>()
  for (const data of [await snapshot(c.env.DB), previous]) {
    if (!data) continue
    for (const feast of data.feasts) used.add(feast.cover)
    for (const recipe of data.recipes)
      for (const photo of recipe.photos) {
        used.add(photo.url)
        if (photo.source) used.add(photo.source)
      }
    if (data.avatar) used.add(data.avatar)
    for (const item of [...data.feasts, ...data.recipes.flatMap((r) => r.photos)]) {
      if (item.versions) {
        used.add(item.versions.thumb)
        used.add(item.versions.standard)
      }
    }
  }
  const unused = keys.filter((key) => !used.has('/api/media/' + key))
  if (remove === true)
    for (let i = 0; i < unused.length; i += 100) await c.env.PHOTOS.delete(unused.slice(i, i + 100))
  return c.json({ count: unused.length })
})
app.get('/home', async (c, next) => {
  if (await admin(c)) return c.json(await snapshot(c.env.DB))
  return next()
})
app.on('GET', ['/menu', '/home'], async (c) => {
  const db = c.env.DB
  const [schema, head, rows] = await db.batch<Record<string, string | number>>([
    db.prepare(
      "SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('passkeys','kitchen','recipes','bootstrap','ceremonies','sessions','feasts','orders','login_limits','owner_auth','recovery_codes','restore_point','session_devices')",
    ),
    db.prepare('SELECT profile, media_epoch, media_secret FROM kitchen WHERE id=1'),
    db.prepare(
      "SELECT data FROM recipes WHERE json_type(data,'$.published')='true' ORDER BY json_extract(data,'$.createdAt') DESC",
    ),
  ])
  if (Number(schema.results[0].n) !== 13) return c.json({ error: '请先完成 D1 数据库迁移' }, 503)
  const headRow = head.results[0]
  const profile = JSON.parse(String(headRow.profile)) as Pick<
    Store,
    'host' | 'avatar' | 'kitchenName'
  >
  const menu = publicMenu(
    profile,
    rows.results.map((r) => JSON.parse(String(r.data)) as Recipe),
  )
  const hasMedia =
    Boolean(menu.avatar?.startsWith('/api/media/')) ||
    menu.dishes.some(
      (d) =>
        d.cover?.startsWith('/api/media/') ||
        d.versions?.thumb.startsWith('/api/media/') ||
        d.versions?.standard.startsWith('/api/media/'),
    )
  if (!hasMedia) return c.json(menu)
  const hmacKey = await getMediaKey(db, String(headRow.media_secret || '') || undefined)
  if (!hmacKey) return c.json(menu)
  const epoch = String(headRow.media_epoch ?? 0)
  const signPublic = async (url?: string) => {
    if (!url || !url.startsWith('/api/media/')) return url
    const key = url.slice('/api/media/'.length)
    const sig = await signHmac(hmacKey, `pub:${epoch}:${key}`)
    return `${url}?pub=${epoch}&sig=${sig}`
  }
  const avatar = await signPublic(menu.avatar)
  const dishes = await Promise.all(
    menu.dishes.map(async (d) => ({
      ...d,
      cover: await signPublic(d.cover),
      versions: d.versions
        ? {
            ...d.versions,
            thumb: (await signPublic(d.versions.thumb))!,
            standard: (await signPublic(d.versions.standard))!,
          }
        : undefined,
    })),
  )
  return c.json({ ...menu, avatar, dishes })
})
app.get('/media/:key', async (c) => {
  const key = c.req.param('key')
  if (!/^[a-f0-9]{64}\.(jpeg|webp|png)$/.test(key)) return c.notFound()
  const url = '/api/media/' + key
  const start = Date.now()
  const pub = c.req.query('pub')
  const sig = c.req.query('sig')
  const token = c.req.query('invite')
  const exp = c.req.query('exp')
  // For older public epochs, recheck this exact object. A change to a
  // different dish should never break lazily loaded images on an open page.
  let publicGrant = false
  if (pub !== undefined) {
    if (!sig || !/^\d+$/.test(pub)) return c.notFound()
    const hmacKey = await getMediaKey(c.env.DB)
    if (!hmacKey || !(await verifyHmac(hmacKey, sig, `pub:${pub}:${key}`))) return c.notFound()
    publicGrant = !!(await c.env.DB.prepare('SELECT 1 FROM kitchen WHERE id=1 AND media_epoch=?')
      .bind(Number(pub))
      .first())
  }
  if (token !== undefined) {
    if (exp !== undefined || sig !== undefined) {
      if (!exp || !sig || !/^\d+$/.test(exp) || Date.now() >= Number(exp)) return c.notFound()
      const hmacKey = await getMediaKey(c.env.DB)
      if (!hmacKey || !(await verifyHmac(hmacKey, sig, `inv:${token}:${exp}:${key}`)))
        return c.notFound()
    }
    // An open invitation may have had individual dishes or photos removed.
    const allowed = await c.env.DB.prepare(
      `
 SELECT 1 FROM feasts f WHERE f.token=?1
 AND json_extract(f.data,'$.status')='open'
 AND julianday(json_extract(f.data,'$.deadline'))>julianday('now')
 AND (?2 IN (json_extract(f.data,'$.cover'), json_extract(f.data,'$.versions.thumb'), json_extract(f.data,'$.versions.standard')) OR EXISTS (
 SELECT 1 FROM json_each(f.data,'$.recipeIds') ids JOIN recipes r ON r.id=ids.value
 WHERE ?2 IN (json_extract(r.data,'$.photos[0].url'), json_extract(r.data,'$.photos[0].versions.thumb'), json_extract(r.data,'$.photos[0].versions.standard'))))`,
    )
      .bind(token, url)
      .first()
    if (!allowed) return c.notFound()
  } else if (!publicGrant && (pub !== undefined || !(await admin(c)))) {
    const visible = await c.env.DB.prepare(
      `SELECT 1 FROM kitchen WHERE json_extract(profile,'$.avatar')=?1
 UNION ALL SELECT 1 FROM recipes WHERE json_type(data,'$.published')='true' AND ?1 IN (json_extract(data,'$.photos[0].url'), json_extract(data,'$.photos[0].versions.thumb'), json_extract(data,'$.photos[0].versions.standard')) LIMIT 1`,
    )
      .bind(url)
      .first()
    if (!visible) return c.notFound()
  }
  // Never consult validators or cache until this request has passed the current ACL.
  const auth = Date.now() - start
  const tag = '"' + key + '"'
  c.header('ETag', tag)
  c.header('Cache-Control', 'private, no-cache, must-revalidate')
  if (
    c.req
      .header('If-None-Match')
      ?.split(',')
      .some((v) => v.trim().replace(/^W\//, '') === tag)
  )
    return c.body(null, 304)
  // Synthetic cache keys cannot match a real media route. Only cache immutable bytes.
  const internal = new Request(new URL('/api/_blob/' + key, c.req.url))
  const cache = typeof caches === 'undefined' ? undefined : caches.default
  const hit = await cache?.match(internal).catch(() => undefined)
  const read = Date.now()
  const photo = hit ? null : await c.env.PHOTOS.get(key)
  if (!hit && !photo) return c.notFound()
  const r2 = Date.now() - read
  const mime =
    hit?.headers.get('Content-Type') ??
    photo?.httpMetadata?.contentType ??
    'application/octet-stream'
  const body =
    hit ??
    new Response(photo!.body, {
      headers: { 'Content-Type': mime, 'Cache-Control': 'public,max-age=86400' },
    })
  if (cache && !hit) c.executionCtx.waitUntil(cache.put(internal, body.clone()).catch(() => {}))
  c.header('Server-Timing', 'acl;dur=' + auth + ', ' + (hit ? 'hit' : 'r2;dur=' + r2))
  c.header('Content-Type', mime)
  console.log({ event: 'media', authMs: auth, hit: Boolean(hit), r2Ms: r2 })
  return c.body(body.body!)
})
async function visitorKey(db: D1Database, token: string, cookie: string) {
  const feast = await db
    .prepare('SELECT id FROM feasts WHERE token=?')
    .bind(token)
    .first<{ id: string }>()
  return digest((feast?.id ?? token) + ':' + cookie)
}
function receipt({ nickname, recipeIds, recipeNames, note, updatedAt }: Store['orders'][number]) {
  return { nickname, recipeIds, recipeNames, note, updatedAt }
}
const inviteVersion = (visitor: string, revision: number, updated?: string | null) =>
  digest(`${visitor}:${revision}:${updated ?? ''}`)

app.get('/invite/:token', async (c) => {
  const token = c.req.param('token')
  const cookie = getCookie(c, 'ht_guest') || crypto.randomUUID()
  const visitor = await visitorKey(c.env.DB, token, cookie)
  const since = c.req.query('since')
  if (since) {
    // The common poll avoids loading all recipes and signing every photo again.
    const info = await c.env.DB.prepare(
      `SELECT k.revision, o.updated FROM kitchen k JOIN feasts f ON f.token=?
        LEFT JOIN orders o ON o.feast_id=f.id AND o.visitor=?
        WHERE k.id=1 AND json_extract(f.data,'$.status')='open'
        AND julianday(json_extract(f.data,'$.deadline'))>julianday('now')`,
    )
      .bind(token, visitor)
      .first<{ revision: number; updated: string | null }>()
    if (info && since === (await inviteVersion(visitor, info.revision, info.updated)))
      return c.json({ unchanged: true })
  }
  const { head, feast: f, items, mine } = await invitation(c.env.DB, token, visitor)
  const empty = {
    version: 1,
    host: '主人',
    recipes: [],
    feasts: [],
    orders: [],
    guests: {},
    categories: [],
    tags: [],
  }
  if (!f) return c.json(empty)
  if (!active(f))
    return c.json({
      ...empty,
      feasts: [{ token, status: f.status === 'closed' ? 'closed' : 'ended', deadline: f.deadline }],
    })
  setCookie(c, 'ht_guest', cookie, options(c, 90 * 86400))
  const hasMedia =
    f.cover.startsWith('/api/media/') ||
    Boolean(f.versions?.thumb.startsWith('/api/media/')) ||
    Boolean(f.versions?.standard.startsWith('/api/media/')) ||
    items.some((r) => {
      const p = r.photos[0]
      return (
        p &&
        (p.url.startsWith('/api/media/') ||
          p.versions?.thumb.startsWith('/api/media/') ||
          p.versions?.standard.startsWith('/api/media/'))
      )
    })
  const hmacKey = hasMedia ? await getMediaKey(c.env.DB, head.mediaSecret || undefined) : null
  const deadlineMs = String(Date.parse(f.deadline))
  const encodedToken = encodeURIComponent(token)
  const image = async (url: string) => {
    if (!url.startsWith('/api/media/')) return url
    if (!hmacKey) return `${url}?invite=${encodedToken}`
    const key = url.slice('/api/media/'.length)
    const sig = await signHmac(hmacKey, `inv:${token}:${deadlineMs}:${key}`)
    return `${url}?invite=${encodedToken}&exp=${deadlineMs}&sig=${sig}`
  }
  const variants = async (v: Recipe['photos'][number]['versions']) =>
    v && { ...v, thumb: await image(v.thumb), standard: await image(v.standard) }
  const recipes = await Promise.all(
    items.map(async ({ id, name, category, intro, photos }) => ({
      id,
      name,
      category,
      intro,
      photos: await Promise.all(
        photos.slice(0, 1).map(async (p) => ({
          url: await image(p.url),
          versions: await variants(p.versions),
          position: p.position,
        })),
      ),
    })),
  )
  const itemCategories = new Set(recipes.map((r) => r.category))
  const categories: string[] = []
  const seen = new Set<string>()
  for (const cat of [...head.profile.categories, ...itemCategories]) {
    if (itemCategories.has(cat) && !seen.has(cat)) {
      seen.add(cat)
      categories.push(cat)
    }
  }
  const guests = mine
    ? {
        [f.id]: {
          nickname: mine.nickname,
          recipeIds: mine.recipeIds,
          note: mine.note,
          submitted: true,
          receipt: receipt(mine),
        },
      }
    : {}
  return c.json({
    ...empty,
    host: head.profile.host,
    inviteVersion: await inviteVersion(visitor, head.revision, mine?.updatedAt),
    recipes,
    guests,
    categories,
    feasts: [
      { ...f, cover: await image(f.cover), versions: await variants(f.versions), finalMenu: {} },
    ],
  })
})
app.post('/invite/:token/orders', async (c) => {
  const token = c.req.param('token')
  const cookie = getCookie(c, 'ht_guest')
  const parsed = selection.safeParse(await c.req.json())
  if (!cookie || !parsed.success) return c.json({ error: '请重新打开邀请，并检查昵称和选菜' }, 400)
  const saved = await submit(
    c.env.DB,
    token,
    await visitorKey(c.env.DB, token, cookie),
    parsed.data,
  )
  if (!saved) return c.json({ error: '邀请、菜单或点单已变动，请核对最新内容后再提交。' }, 409)
  return c.json({ ok: true, receipt: receipt(saved) })
})
app.notFound((c) => c.json({ error: '资源不存在' }, 404))
export default app
