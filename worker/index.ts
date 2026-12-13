import { publicMenu } from '../src/data/menu'
import type { Recipe, Store } from '../src/types'
import { Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { active, invitation, payload, save, selection, snapshot, submit, type Bindings } from './db'

import { admin, options, digest, authRoutes } from './auth'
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
  if (/no such table/i.test(err.message)) return c.json({ error: '请先完成 D1 数据库迁移' }, 503)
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
app.get('/owner/kitchen', async (c) => c.json(await snapshot(c.env.DB)))
app.put('/owner/kitchen', async (c) => {
  const parsed = payload.safeParse(await c.req.json())
  if (!parsed.success)
    return c.json({ error: '请检查数据格式：' + parsed.error.issues[0].path.join('.') }, 400)
  if (!(await save(c.env.DB, parsed.data)))
    return c.json({ error: '厨房已更新，请刷新后再保存。备份只能导入空厨房。' }, 409)
  return c.json(await snapshot(c.env.DB))
})
app.get('/owner/orders', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT data FROM orders ORDER BY updated DESC').all<{
    data: string
  }>()
  return c.json(results.map((r) => JSON.parse(r.data)))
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
  const data = await snapshot(c.env.DB)
  const used = new Set(data.feasts.map((f) => f.cover))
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
  const [schema, head, rows] = await db.batch<Record<string, string>>([
    db.prepare(
      "SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('passkeys','kitchen','recipes','bootstrap','ceremonies','sessions','feasts','orders','login_limits')",
    ),
    db.prepare('SELECT profile FROM kitchen WHERE id=1'),
    db.prepare(
      "SELECT data FROM recipes WHERE json_type(data,'$.published')='true' ORDER BY json_extract(data,'$.createdAt') DESC",
    ),
  ])
  if (Number(schema.results[0].n) !== 9) return c.json({ error: '请先完成 D1 数据库迁移' }, 503)
  const profile = JSON.parse(String(head.results[0].profile)) as Pick<
    Store,
    'host' | 'avatar' | 'kitchenName'
  >
  return c.json(
    publicMenu(
      profile,
      rows.results.map((r) => JSON.parse(String(r.data)) as Recipe),
    ),
  )
})
app.get('/media/:key', async (c) => {
  const key = c.req.param('key')
  if (!/^[a-f0-9]{64}\.(jpeg|webp|png)$/.test(key)) return c.notFound()
  const url = '/api/media/' + key
  const start = Date.now()
  const token = c.req.query('invite')
  if (token !== undefined) {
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
  } else if (!(await admin(c))) {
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
  const cache = caches.default
  const hit = await cache.match(internal).catch(() => undefined)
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
  if (!hit) c.executionCtx.waitUntil(cache.put(internal, body.clone()).catch(() => {}))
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
app.get('/invite/:token', async (c) => {
  const token = c.req.param('token')
  const cookie = getCookie(c, 'ht_guest') || crypto.randomUUID()
  const visitor = await visitorKey(c.env.DB, token, cookie)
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
  const image = (url: string) =>
    url.startsWith('/api/media/') ? url + '?invite=' + encodeURIComponent(token) : url
  const variants = (v: Recipe['photos'][number]['versions']) =>
    v && { ...v, thumb: image(v.thumb), standard: image(v.standard) }
  const recipes = items.map(({ id, name, category, intro, photos }) => ({
    id,
    name,
    category,
    intro,
    photos: photos
      .slice(0, 1)
      .map((p) => ({ url: image(p.url), versions: variants(p.versions), position: p.position })),
  }))
  const guests = mine
    ? {
        [f.id]: {
          nickname: mine.nickname,
          recipeIds: mine.recipeIds,
          note: mine.note,
          submitted: true,
        },
      }
    : {}
  return c.json({
    ...empty,
    host: head.profile.host,
    recipes,
    guests,
    categories: [...new Set(recipes.map((r) => r.category))],
    feasts: [{ ...f, cover: image(f.cover), versions: variants(f.versions), finalMenu: {} }],
  })
})
app.post('/invite/:token/orders', async (c) => {
  const token = c.req.param('token')
  const cookie = getCookie(c, 'ht_guest')
  const parsed = selection.safeParse(await c.req.json())
  if (!cookie || !parsed.success) return c.json({ error: '请重新打开邀请，并检查昵称和选菜' }, 400)
  if (!(await submit(c.env.DB, token, await visitorKey(c.env.DB, token, cookie), parsed.data)))
    return c.json({ error: '邀请已失效、菜品有变或不允许修改，请重新打开邀请确认。' }, 409)
  return c.json({ ok: true })
})
app.notFound((c) => c.json({ error: '资源不存在' }, 404))
export default app
