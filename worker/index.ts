import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { active, invitation, payload, save, selection, snapshot, submit, type Bindings } from './db'

type Env = { Bindings: Bindings }
type Ctx = Context<Env>
const app = new Hono<Env>().basePath('/api')
const digest = async (value: string | ArrayBuffer) => {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
const options = (c: Ctx, maxAge: number) => ({
  httpOnly: true,
  secure: new URL(c.req.url).protocol === 'https:',
  sameSite: 'Lax' as const,
  path: '/',
  maxAge,
})
async function admin(c: Ctx) {
  const cookie = getCookie(c, 'ht_owner')
  if (!cookie) return false
  const row = await c.env.DB.prepare(
    'SELECT 1 FROM sessions WHERE digest=? AND expires>unixepoch()',
  )
    .bind(await digest(cookie))
    .first()
  return Boolean(row)
}
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  if (!c.env.ADMIN_PASSWORD || c.env.ADMIN_PASSWORD.length < 16)
    return c.json({ error: '请先配置厨房密码' }, 503)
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
  if (err instanceof SyntaxError) return c.json({ error: '数据格式错误' }, 400)
  console.error('HomeTable request failed', err.name)
  return c.json({ error: '服务暂时无法保存，请稍后重试' }, 500)
})
app.post('/login', async (c) => {
  const db = c.env.DB
  const client = await digest(c.req.header('CF-Connecting-IP') ?? 'local')
  const row = await db
    .prepare(
      'INSERT INTO login_limits VALUES(?,1,unixepoch()+300) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN expires<=unixepoch() THEN 1 ELSE attempts+1 END,expires=CASE WHEN expires<=unixepoch() THEN unixepoch()+300 ELSE expires END RETURNING attempts',
    )
    .bind(client)
    .first<{ attempts: number }>()
  if (!row || row.attempts > 10) return c.json({ error: '尝试过多，请五分钟后再试' }, 429)
  const password = (await c.req.json<{ password?: unknown }>())?.password
  const hash = (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  if (
    typeof password !== 'string' ||
    !crypto.subtle.timingSafeEqual(await hash(password), await hash(c.env.ADMIN_PASSWORD))
  )
    return c.json({ error: '厨房密码不正确' }, 401)
  const secret = crypto.randomUUID() + crypto.randomUUID()
  const ttl = 7 * 86400
  await db.batch([
    db.prepare('DELETE FROM login_limits WHERE client=? OR expires<=unixepoch()').bind(client),
    db.prepare('DELETE FROM sessions WHERE expires<=unixepoch()'),
    db.prepare('INSERT INTO sessions VALUES(?,unixepoch()+?)').bind(await digest(secret), ttl),
  ])
  setCookie(c, 'ht_owner', secret, options(c, ttl))
  return c.json({ ok: true })
})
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
  const unused = keys.filter((key) => !used.has('/api/media/' + key))
  if (remove === true)
    for (let i = 0; i < unused.length; i += 100) await c.env.PHOTOS.delete(unused.slice(i, i + 100))
  return c.json({ count: unused.length })
})
app.get('/media/:key', async (c) => {
  const key = c.req.param('key')
  if (!/^[a-f0-9]{64}\.(jpeg|webp|png)$/.test(key)) return c.notFound()
  const url = '/api/media/' + key
  const token = c.req.query('invite')
  if (token) {
    const allowed = await c.env.DB.prepare(
      `
 SELECT 1 FROM feasts f WHERE f.token=?1
 AND json_extract(f.data,'$.status')='open'
 AND julianday(json_extract(f.data,'$.deadline'))>julianday('now')
 AND (json_extract(f.data,'$.cover')=?2 OR EXISTS (
 SELECT 1 FROM json_each(f.data,'$.recipeIds') ids JOIN recipes r ON r.id=ids.value
 WHERE json_extract(r.data,'$.photos[0].url')=?2))`,
    )
      .bind(token, url)
      .first()
    if (!allowed) return c.notFound()
  } else if (!(await admin(c))) return c.notFound()
  const photo = await c.env.PHOTOS.get(key)
  if (!photo) return c.notFound()
  c.header('Content-Type', photo.httpMetadata?.contentType ?? 'application/octet-stream')
  return c.body(photo.body)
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
  const recipes = items.map(({ id, name, category, intro, photos }) => ({
    id,
    name,
    category,
    intro,
    photos: photos.slice(0, 1).map((p) => ({ url: image(p.url), position: p.position })),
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
    feasts: [{ ...f, cover: image(f.cover), finalMenu: {} }],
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
