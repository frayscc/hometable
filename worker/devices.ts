import type { Context, Hono } from 'hono'
import type { Bindings } from './db'
import { getCookie } from 'hono/cookie'
type Env = { Bindings: Bindings }

export function deviceLabel(c: Context<Env>) {
  const ua = c.req.header('user-agent') ?? ''
  const platform = ua.match(/iPhone|iPad|Windows|Android|Macintosh|Linux/)?.[0] ?? '设备'
  const browser = /Edg/.test(ua)
    ? 'Edge'
    : /Firefox|FxiOS/.test(ua)
      ? 'Firefox'
      : /Chrome|CriOS/.test(ua)
        ? 'Chrome'
        : /Safari/.test(ua)
          ? 'Safari'
          : '浏览器'
  return platform + ' · ' + browser
}
export function devices(app: Hono<Env, {}, '/api'>, digest: (s: string) => Promise<string>) {
  app.get('/owner/devices', async (c) => {
    const db = c.env.DB
    const current = await digest(getCookie(c, 'ht_owner') ?? '')
    const [keys, sessions, recovery] = await db.batch([
      db.prepare(
        'SELECT id,name,rp_id AS domain,created,last_used AS lastUsed FROM passkeys ORDER BY created DESC',
      ),
      db
        .prepare(
          'SELECT digest AS id,device,expires, digest=? AS current FROM sessions LEFT JOIN session_devices USING(digest) WHERE expires>unixepoch() ORDER BY expires DESC',
        )
        .bind(current),
      db.prepare('SELECT created FROM recovery_codes LIMIT 1'),
    ])
    return c.json({
      keys: keys.results,
      sessions: sessions.results,
      hasRecovery: !!recovery.results.length,
    })
  })
  app.post('/owner/devices', async (c) => {
    const db = c.env.DB
    const current = await digest(getCookie(c, 'ht_owner') ?? '')
    const { action, id, name } = await c.req.json<{ action: string; id?: string; name?: string }>()
    const domain = new URL(c.req.url).hostname
    const fresh = await db
      .prepare('SELECT 1 FROM sessions WHERE digest=? AND expires>unixepoch()+604500')
      .bind(current)
      .first()
    if (!fresh) return c.json({ error: '请重新登录后在五分钟内操作' }, 403)
    if (action === 'recovery') {
      const code = crypto.randomUUID().replaceAll('-', '')
      const valid = 'EXISTS(SELECT 1 FROM sessions WHERE digest=? AND expires>unixepoch()+604500)'
      const [, created] = await db.batch([
        db.prepare('DELETE FROM recovery_codes WHERE ' + valid).bind(current),
        db
          .prepare('INSERT INTO recovery_codes(digest) SELECT ? WHERE ' + valid)
          .bind(await digest(code), current),
      ])
      if (!created.meta.changes) return c.json({ error: '请重新登录后在五分钟内操作' }, 403)
      return c.json({ code })
    }
    if (action === 'signoutAll') {
      await db.batch([db.prepare('DELETE FROM ceremonies'), db.prepare('DELETE FROM sessions')])
      return c.json({ ok: true })
    }
    if (action === 'signoutOthers') {
      await db.prepare('DELETE FROM sessions WHERE digest<>?').bind(current).run()
      return c.json({ ok: true })
    }
    if (!id || typeof id !== 'string') return c.json({ error: '请指定设备' }, 400)
    if (action === 'signout') {
      await db.prepare('DELETE FROM sessions WHERE digest=? AND digest<>?').bind(id, current).run()
    } else if (
      action === 'rename' &&
      typeof name === 'string' &&
      name.trim() &&
      name.trim().length <= 30
    ) {
      await db.prepare('UPDATE passkeys SET name=? WHERE id=?').bind(name.trim(), id).run()
    } else if (action === 'remove') {
      // Keep a password or at least one verified key for the current RP.
      const [removed] = await db.batch([
        db
          .prepare(
            `DELETE FROM passkeys WHERE id=?1 AND (
         EXISTS (SELECT 1 FROM owner_auth WHERE password_enabled=1) OR
         EXISTS (SELECT 1 FROM passkeys WHERE id<>?1 AND rp_id=?2)) RETURNING id`,
          )
          .bind(id, domain),
        db
          .prepare(
            'DELETE FROM sessions WHERE digest IN (SELECT digest FROM session_devices WHERE credential=?1) AND digest<>?2 AND NOT EXISTS (SELECT 1 FROM passkeys WHERE id=?1)',
          )
          .bind(id, current),
      ])
      if (!removed.results.length)
        return c.json({ error: '请保留当前域名的通行密钥，或先启用密码登录' }, 409)
    } else return c.json({ error: '操作无效' }, 400)
    return c.json({ ok: true })
  })
}
