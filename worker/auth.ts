import type { Context, Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server'
import type { Bindings } from './db'
type Env = { Bindings: Bindings }
type Ctx = Context<Env>

export const digest = async (value: string | ArrayBuffer) => {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
export const options = (c: Ctx, maxAge: number) => ({
  httpOnly: true,
  secure: new URL(c.req.url).protocol === 'https:',
  sameSite: 'Lax' as const,
  path: '/',
  maxAge,
})
export async function admin(c: Ctx) {
  const cookie = getCookie(c, 'ht_owner')
  if (!cookie) return false
  const row = await c.env.DB.prepare(
    'SELECT 1 FROM sessions WHERE digest=? AND expires>unixepoch()',
  )
    .bind(await digest(cookie))
    .first()
  return Boolean(row)
}
async function allowed(c: Ctx) {
  const db = c.env.DB
  const client = await digest(c.req.header('CF-Connecting-IP') ?? 'local')
  const row = await db
    .prepare(
      'INSERT INTO login_limits VALUES(?,1,unixepoch()+300) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN expires<=unixepoch() THEN 1 ELSE attempts+1 END,expires=CASE WHEN expires<=unixepoch() THEN unixepoch()+300 ELSE expires END RETURNING attempts',
    )
    .bind(client)
    .first<{ attempts: number }>()
  return Boolean(row && row.attempts <= 20)
}
const encoder = new TextEncoder()
const policy = { residentKey: 'required', userVerification: 'required' } as const
type Challenge = { challenge: string; purpose: 'first' | 'add' | 'login'; binding: string }
async function issue(c: Ctx, challenge: string, purpose: Challenge['purpose'], binding = '') {
  const key = crypto.randomUUID()
  const db = c.env.DB
  await db.batch([
    db.prepare('DELETE FROM ceremonies WHERE expires<=unixepoch()'),
    db
      .prepare('INSERT INTO ceremonies VALUES(?,?,?,?,unixepoch()+300)')
      .bind(await digest(key), challenge, purpose, binding),
  ])
  setCookie(c, 'ht_ceremony', key, options(c, 300))
}
async function session(c: Ctx) {
  const secret = crypto.randomUUID() + crypto.randomUUID()
  const ttl = 7 * 86400
  const db = c.env.DB
  await db.batch([
    db
      .prepare('DELETE FROM sessions WHERE expires<=unixepoch() OR digest=?')
      .bind(await digest(getCookie(c, 'ht_owner') ?? '')),
    db.prepare('INSERT INTO sessions VALUES(?,unixepoch()+?)').bind(await digest(secret), ttl),
  ])
  setCookie(c, 'ht_owner', secret, options(c, ttl))
  return c.json({ ok: true })
}
const countKeys = (db: D1Database) =>
  db.prepare('SELECT count(*) AS n FROM passkeys').first<number>('n')
export function authRoutes(app: Hono<Env, {}, '/api'>) {
  app.get('/auth/status', async (c) => c.json({ initialized: Boolean(await countKeys(c.env.DB)) }))
  app.post('/auth/options', async (c) => {
    const db = c.env.DB
    const rpID = new URL(c.req.url).hostname
    const { purpose, password } = await c.req.json<{
      purpose: Challenge['purpose']
      password?: unknown
    }>()
    if (!['login', 'first', 'add'].includes(purpose)) return c.json({ error: '请求无效' }, 400)
    if (!(await allowed(c))) return c.json({ error: '操作过于频繁，请五分钟后重试' }, 429)
    const count = await countKeys(db)
    if (purpose === 'login') {
      if (!count) return c.json({ error: '请先初始化厨房' }, 409)
      const params = await generateAuthenticationOptions({ rpID, userVerification: 'required' })
      await issue(c, params.challenge, 'login')
      return c.json(params)
    }
    let binding: string
    if (purpose === 'first') {
      if (count) return c.json({ error: '初始化密码已失效，请使用通行密钥' }, 409)
      if (
        c.env.LOCAL_DEV === '1' &&
        !c.env.APP_ORIGIN &&
        c.env.ADMIN_PASSWORD &&
        c.env.ADMIN_PASSWORD.length >= 16
      ) {
        await db
          .prepare(
            'INSERT OR IGNORE INTO bootstrap SELECT 1,?,unixepoch()+86400 WHERE NOT EXISTS(SELECT 1 FROM passkeys)',
          )
          .bind(await digest(c.env.ADMIN_PASSWORD))
          .run()
      }
      const expected = await db
        .prepare('SELECT digest FROM bootstrap WHERE expires>unixepoch()')
        .first<string>('digest')
      binding = await digest(typeof password === 'string' ? password : '')
      if (
        !expected ||
        !crypto.subtle.timingSafeEqual(encoder.encode(binding), encoder.encode(expected))
      )
        return c.json({ error: '初始化密码错误或已过期' }, 401)
    } else {
      binding = await digest(getCookie(c, 'ht_owner') ?? '')
      if (
        !(await db
          .prepare('SELECT 1 FROM sessions WHERE digest=? AND expires>unixepoch()+604500')
          .bind(binding)
          .first())
      )
        return c.json({ error: '请退出并重新登录，五分钟内添加备用密钥' }, 401)
    }
    const keys = await db.prepare('SELECT id FROM passkeys').all<{ id: string }>()
    const params = await generateRegistrationOptions({
      rpName: 'HomeTable',
      rpID,
      userID: encoder.encode('hometable-owner'),
      userName: 'HomeTable',
      userDisplayName: '我的厨房',
      authenticatorSelection: policy,
      supportedAlgorithmIDs: [-7, -257],
      excludeCredentials: keys.results,
    })
    await issue(c, params.challenge, purpose, binding)
    return c.json(params)
  })
  app.post('/auth/verify', async (c) => {
    const db = c.env.DB
    const key = getCookie(c, 'ht_ceremony')
    deleteCookie(c, 'ht_ceremony', { path: '/' })
    const reject = () => c.json({ error: '密钥验证失败或请求已过期，请重新操作' }, 401)
    if (!key) return reject()
    const row = await db
      .prepare(
        'DELETE FROM ceremonies WHERE digest=? AND expires>unixepoch() RETURNING challenge,purpose,binding',
      )
      .bind(await digest(key))
      .first<Challenge>()
    if (!row) return reject()
    const origin = new URL(c.req.url)
    const check = {
      expectedOrigin: origin.origin,
      expectedRPID: origin.hostname,
      expectedChallenge: row.challenge,
      requireUserVerification: true,
    }
    if (row.purpose === 'login') {
      const response = await c.req.json<AuthenticationResponseJSON>()
      if (typeof response?.id !== 'string') return reject()
      const record = await db
        .prepare('SELECT id,public_key,counter FROM passkeys WHERE id=?')
        .bind(response.id)
        .first<{ id: string; public_key: number[]; counter: number }>()
      if (!record) return reject()
      const result = await verifyAuthenticationResponse({
        ...check,
        response,
        credential: {
          id: record.id,
          publicKey: new Uint8Array(record.public_key),
          counter: record.counter,
        },
      }).catch(() => null)
      if (!result?.verified) return reject()
      const updated = await db
        .prepare('UPDATE passkeys SET counter=? WHERE id=? AND counter=?')
        .bind(result.authenticationInfo.newCounter, record.id, record.counter)
        .run()
      if (!updated.meta.changes) return reject()
    } else {
      const response = await c.req.json<RegistrationResponseJSON>()
      const result = await verifyRegistrationResponse({
        ...check,
        response,
        supportedAlgorithmIDs: [-7, -257],
      }).catch(() => null)
      if (!result?.verified) return reject()
      const { credential } = result.registrationInfo
      const first = row.purpose === 'first'
      if (!first && (await digest(getCookie(c, 'ht_owner') ?? '')) !== row.binding) return reject()
      const guard = first
        ? 'NOT EXISTS(SELECT 1 FROM passkeys) AND EXISTS(SELECT 1 FROM bootstrap WHERE digest=? AND expires>unixepoch())'
        : 'EXISTS(SELECT 1 FROM sessions WHERE digest=? AND expires>unixepoch()+604500)'
      const created = await db
        .prepare(
          'INSERT OR IGNORE INTO passkeys(id,public_key,counter) SELECT ?,?,? WHERE ' + guard,
        )
        .bind(credential.id, credential.publicKey, credential.counter, row.binding)
        .run()
      if (!created.meta.changes) return reject()
    }
    return session(c)
  })
}
