import { devices, deviceLabel } from './devices'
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

const SESSION_TTL = 7 * 86400
const encoder = new TextEncoder()
const policy = { residentKey: 'required', userVerification: 'required' } as const

export const digest = async (value: string | ArrayBuffer) => {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value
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
function equalBytes(a: Uint8Array, b: Uint8Array, compare?: Bindings['equalBytes']) {
  return (
    a.byteLength === b.byteLength && (compare ? compare(a, b) : crypto.subtle.timingSafeEqual(a, b))
  )
}
function timingSafeStringEqual(c: Ctx, a: string, b: string) {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  return equalBytes(left, right, c.env.equalBytes)
}
function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
function fromHex(hex: string) {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}
async function derivePasswordBits(password: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  )
  return new Uint8Array(bits)
}
export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const derived = await derivePasswordBits(password, salt)
  return `pbkdf2$${toHex(salt)}$${toHex(derived)}`
}
export async function verifyPassword(
  password: string,
  stored: string,
  compare?: Bindings['equalBytes'],
) {
  const parts = stored.split('$')
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false
  const salt = fromHex(parts[1])
  const expected = fromHex(parts[2])
  if (!salt || salt.length !== 16 || !expected || expected.length !== 32) return false
  const derived = await derivePasswordBits(password, salt)
  return equalBytes(derived, expected, compare)
}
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
async function freshSession(c: Ctx) {
  const cookie = getCookie(c, 'ht_owner')
  if (!cookie) return null
  const sessionDigest = await digest(cookie)
  const row = await c.env.DB.prepare(
    'SELECT (expires>unixepoch()+604500) AS fresh FROM sessions WHERE digest=? AND expires>unixepoch()',
  )
    .bind(sessionDigest)
    .first<{ fresh: number }>()
  if (!row) return null
  return { cookie, sessionDigest, fresh: Boolean(row.fresh) }
}
async function allowed(c: Ctx) {
  const db = c.env.DB
  const client = await digest(c.req.header('CF-Connecting-IP') ?? 'local')
  const [, result] = await db.batch([
    db.prepare('DELETE FROM login_limits WHERE expires<=unixepoch()'),
    db
      .prepare(
        'INSERT INTO login_limits VALUES(?,1,unixepoch()+300) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN expires<=unixepoch() THEN 1 ELSE attempts+1 END,expires=CASE WHEN expires<=unixepoch() THEN unixepoch()+300 ELSE expires END RETURNING attempts',
      )
      .bind(client),
  ])
  const row = result.results[0] as { attempts: number } | undefined
  return Boolean(row && row.attempts <= 20)
}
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
async function session(
  c: Ctx,
  credential: string | null = null,
  passwordHash: string | null = null,
) {
  const secret = crypto.randomUUID() + crypto.randomUUID()
  const db = c.env.DB
  const sessionId = await digest(secret)
  const [, created] = await db.batch([
    db
      .prepare('DELETE FROM sessions WHERE expires<=unixepoch() OR digest=?')
      .bind(await digest(getCookie(c, 'ht_owner') ?? '')),
    db
      .prepare(
        `INSERT INTO sessions(digest,expires) SELECT ?1,unixepoch()+?2
       WHERE (?3 IS NULL OR EXISTS (SELECT 1 FROM passkeys WHERE id=?3))
       AND (?4 IS NULL OR EXISTS (SELECT 1 FROM owner_auth WHERE password_hash=?4 AND password_enabled=1))`,
      )
      .bind(sessionId, SESSION_TTL, credential, passwordHash),
    db
      .prepare(
        'INSERT INTO session_devices(digest,device,credential) SELECT digest,?,? FROM sessions WHERE digest=?',
      )
      .bind(deviceLabel(c), credential, sessionId),
  ])
  if (!created.meta.changes) return c.json({ error: '登录方式已变化，请重新登录' }, 401)
  setCookie(c, 'ht_owner', secret, options(c, SESSION_TTL))
  return c.json({ ok: true })
}
async function authState(c: Ctx) {
  const db = c.env.DB
  const [pkResult, authResult] = await db.batch([
    db
      .prepare(
        "SELECT count(*) AS n,count(*) FILTER (WHERE rp_id='' OR rp_id=?) AS usable FROM passkeys",
      )
      .bind(new URL(c.req.url).hostname),
    db.prepare('SELECT password_hash, password_enabled FROM owner_auth WHERE id=1'),
  ])
  const passkeyCount = Number((pkResult.results[0] as { n: number } | undefined)?.n ?? 0)
  const auth = authResult.results[0] as
    { password_hash: string; password_enabled: number } | undefined
  const hasPasskey = Number((pkResult.results[0] as { usable: number }).usable) > 0
  const hasPassword = Boolean(auth)
  const passwordEnabled = auth?.password_enabled === 1
  const initialized = passkeyCount > 0 || hasPassword
  const canPasswordLogin = hasPassword && passwordEnabled
  return {
    passkeyCount,
    hasPasskey,
    hasPassword,
    passwordEnabled,
    initialized,
    canPasswordLogin,
    passwordHash: auth?.password_hash ?? null,
  }
}
async function matchesInitialPassword(c: Ctx, inputDigest: string) {
  const expectedBootstrap = await c.env.DB.prepare(
    'SELECT digest FROM bootstrap WHERE expires>unixepoch()',
  ).first<string>('digest')
  if (expectedBootstrap && timingSafeStringEqual(c, inputDigest, expectedBootstrap)) return true
  const envPass = c.env.ADMIN_PASSWORD
  if (typeof envPass === 'string' && envPass.length >= 8) {
    const envDigest = await digest(envPass)
    if (timingSafeStringEqual(c, inputDigest, envDigest)) return true
  }
  return false
}
async function matchesEnvAdminPassword(c: Ctx, inputDigest: string) {
  const envPass = c.env.ADMIN_PASSWORD
  if (typeof envPass !== 'string' || envPass.length < 8) return false
  return timingSafeStringEqual(c, inputDigest, await digest(envPass))
}

export function authRoutes(app: Hono<Env, {}, '/api'>) {
  app.get('/auth/status', async (c) => {
    const s = await authState(c)
    return c.json({
      initialized: s.initialized,
      hasPasskey: s.hasPasskey,
      passwordEnabled: s.passwordEnabled,
      hasPassword: s.hasPassword,
      canPasswordLogin: s.canPasswordLogin,
    })
  })
  app.post('/auth/setup', async (c) => {
    if (!(await allowed(c))) return c.json({ error: '操作过于频繁，请五分钟后重试' }, 429)
    const db = c.env.DB
    const state = await authState(c)
    if (state.initialized) return c.json({ error: '厨房已初始化，请直接登录' }, 409)
    const body = await c.req.json<{ initialPassword?: unknown; newPassword?: unknown }>()
    const initial = typeof body.initialPassword === 'string' ? body.initialPassword : ''
    if (!initial || !(await matchesInitialPassword(c, await digest(initial)))) {
      return c.json({ error: '初始化密码错误或已过期' }, 401)
    }
    const nextPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : ''
    if (nextPassword.length < 8) {
      return c.json({ error: '登录密码至少需要 8 位字符' }, 400)
    }
    const passwordHash = await hashPassword(nextPassword)
    const created = await db
      .prepare(
        'INSERT OR IGNORE INTO owner_auth(id,password_hash,password_enabled,updated) SELECT 1,?,1,unixepoch() WHERE NOT EXISTS(SELECT 1 FROM passkeys) AND NOT EXISTS(SELECT 1 FROM owner_auth)',
      )
      .bind(passwordHash)
      .run()
    if (!created.meta.changes) return c.json({ error: '厨房已初始化，请直接登录' }, 409)
    await db.batch([
      db.prepare('DELETE FROM bootstrap'),
      db.prepare("DELETE FROM ceremonies WHERE purpose='first'"),
    ])
    return session(c, null, passwordHash)
  })
  app.post('/auth/recover', async (c) => {
    if (!(await allowed(c))) return c.json({ error: '操作过于频繁，请稍后重试' }, 429)
    const { code, newPassword } = await c.req.json<{ code?: string; newPassword?: string }>()
    if (
      typeof code !== 'string' ||
      typeof newPassword !== 'string' ||
      newPassword.trim().length < 8
    )
      return c.json({ error: '请填写恢复码和至少八位的新密码' }, 400)
    const db = c.env.DB
    const key = await digest(code.trim())
    if (!(await db.prepare('SELECT 1 FROM recovery_codes WHERE digest=?').bind(key).first()))
      return c.json({ error: '恢复码无效或已使用' }, 401)
    const check = 'EXISTS (SELECT 1 FROM recovery_codes WHERE digest=?)'
    const [result] = await db.batch([
      db
        .prepare(
          `INSERT INTO owner_auth(id,password_hash,password_enabled,updated) SELECT 1,?,1,unixepoch() WHERE ${check}
       ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash,password_enabled=1,updated=unixepoch()`,
        )
        .bind(await hashPassword(newPassword.trim()), key),
      db.prepare('DELETE FROM sessions WHERE ' + check).bind(key),
      db.prepare('DELETE FROM ceremonies WHERE ' + check).bind(key),
      db.prepare('DELETE FROM recovery_codes WHERE digest=?').bind(key),
    ])
    if (!result.meta.changes) return c.json({ error: '恢复码无效或已使用' }, 401)
    deleteCookie(c, 'ht_owner', { path: '/' })
    return c.json({ ok: true })
  })
  app.post('/auth/login', async (c) => {
    if (!(await allowed(c))) return c.json({ error: '操作过于频繁，请五分钟后重试' }, 429)
    const body = await c.req.json<{ password?: unknown }>()
    const password = typeof body.password === 'string' ? body.password : ''
    const state = await authState(c)
    if (!state.initialized) return c.json({ error: '请先初始化厨房' }, 409)
    if (!state.hasPassword || !state.passwordHash) {
      return c.json({ error: '尚未设置登录密码，请使用通行密钥' }, 409)
    }
    if (!state.passwordEnabled) {
      return c.json({ error: '已关闭密码登录，请使用通行密钥' }, 409)
    }
    if (!password || !(await verifyPassword(password, state.passwordHash, c.env.equalBytes))) {
      return c.json({ error: '密码错误' }, 401)
    }
    return session(c, null, state.passwordHash)
  })
  app.post('/auth/options', async (c) => {
    const db = c.env.DB
    const rpID = new URL(c.req.url).hostname
    const { purpose, password } = await c.req.json<{
      purpose: Challenge['purpose']
      password?: unknown
    }>()
    if (!['login', 'first', 'add'].includes(purpose)) return c.json({ error: '请求无效' }, 400)
    if (!(await allowed(c))) return c.json({ error: '操作过于频繁，请五分钟后重试' }, 429)
    const state = await authState(c)
    if (purpose === 'login') {
      if (!state.hasPasskey) return c.json({ error: '尚未绑定通行密钥' }, 409)
      const params = await generateAuthenticationOptions({ rpID, userVerification: 'required' })
      await issue(c, params.challenge, 'login')
      return c.json(params)
    }
    let binding: string
    if (purpose === 'first') {
      if (state.initialized) {
        return c.json({ error: '厨房已初始化，请登录后在设置中绑定通行密钥' }, 409)
      }
      binding = await digest(typeof password === 'string' ? password : '')
      if (!(await matchesInitialPassword(c, binding))) {
        return c.json({ error: '初始化密码错误或已过期' }, 401)
      }
    } else {
      const current = await freshSession(c)
      if (!current) return c.json({ error: '请先登录厨房' }, 401)
      binding = current.sessionDigest
      if (!current.fresh) {
        const canConfirmByPassword =
          state.canPasswordLogin &&
          state.passwordHash &&
          typeof password === 'string' &&
          password.length > 0 &&
          (await verifyPassword(password, state.passwordHash, c.env.equalBytes))
        if (!canConfirmByPassword) {
          return c.json(
            {
              error: state.canPasswordLogin
                ? '请退出并重新登录，或验证密码后添加通行密钥'
                : '请退出并重新登录，五分钟内添加备用密钥',
            },
            401,
          )
        }
        await db
          .prepare('UPDATE sessions SET expires=unixepoch()+? WHERE digest=?')
          .bind(SESSION_TTL, current.sessionDigest)
          .run()
        setCookie(c, 'ht_owner', current.cookie, options(c, SESSION_TTL))
      }
    }
    const keys = await db
      .prepare("SELECT id FROM passkeys WHERE rp_id='' OR rp_id=?")
      .bind(rpID)
      .all<{ id: string }>()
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
        .prepare("SELECT id,public_key,counter FROM passkeys WHERE id=? AND (rp_id='' OR rp_id=?)")
        .bind(response.id, origin.hostname)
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
        .prepare(
          'UPDATE passkeys SET counter=?,rp_id=?,last_used=unixepoch() WHERE id=? AND counter=?',
        )
        .bind(result.authenticationInfo.newCounter, origin.hostname, record.id, record.counter)
        .run()
      if (!updated.meta.changes) return reject()
      return session(c, record.id)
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
      const stmt = first
        ? db
            .prepare(
              'INSERT OR IGNORE INTO passkeys(id,public_key,counter,rp_id) SELECT ?1,?2,?3,?6 WHERE NOT EXISTS(SELECT 1 FROM passkeys) AND NOT EXISTS(SELECT 1 FROM owner_auth) AND (?5=1 OR EXISTS(SELECT 1 FROM bootstrap WHERE digest=?4 AND expires>unixepoch()))',
            )
            .bind(
              credential.id,
              credential.publicKey,
              credential.counter,
              row.binding,
              (await matchesEnvAdminPassword(c, row.binding)) ? 1 : 0,
              origin.hostname,
            )
        : db
            .prepare(
              'INSERT OR IGNORE INTO passkeys(id,public_key,counter,rp_id) SELECT ?1,?2,?3,?5 WHERE EXISTS(SELECT 1 FROM sessions WHERE digest=?4 AND expires>unixepoch()+604500)',
            )
            .bind(
              credential.id,
              credential.publicKey,
              credential.counter,
              row.binding,
              origin.hostname,
            )
      const created = await stmt.run()
      if (!created.meta.changes) return reject()
      return session(c, credential.id)
    }
  })
}

export function ownerAuthRoutes(app: Hono<Env, {}, '/api'>) {
  devices(app, digest)
  app.post('/owner/password', async (c) => {
    const db = c.env.DB
    const body = await c.req.json<{ currentPassword?: unknown; newPassword?: unknown }>()
    const nextPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : ''
    if (nextPassword.length < 8) {
      return c.json({ error: '新密码至少需要 8 位字符' }, 400)
    }
    const state = await authState(c)
    const current = await freshSession(c)
    if (!current) return c.json({ error: '请先登录厨房' }, 401)
    if (state.hasPassword && state.passwordHash) {
      const passwordOk =
        typeof body.currentPassword === 'string' &&
        body.currentPassword.length > 0 &&
        (await verifyPassword(body.currentPassword, state.passwordHash, c.env.equalBytes))
      if (!current.fresh && !passwordOk) {
        return c.json({ error: '当前密码错误，或请退出并在五分钟内重新登录后修改' }, 403)
      }
    } else if (!current.fresh) {
      return c.json({ error: '请退出并重新登录，五分钟内设置厨房密码' }, 403)
    }
    const passwordHash = await hashPassword(nextPassword)
    const [changed] = await db.batch([
      db
        .prepare(
          `INSERT INTO owner_auth(id,password_hash,password_enabled,updated)
        SELECT 1,?,1,unixepoch() WHERE EXISTS(SELECT 1 FROM sessions WHERE digest=? AND expires>unixepoch())
        ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash,updated=unixepoch()`,
        )
        .bind(passwordHash, current.sessionDigest),
      db
        .prepare(
          'DELETE FROM sessions WHERE digest<>? AND EXISTS(SELECT 1 FROM owner_auth WHERE password_hash=?)',
        )
        .bind(current.sessionDigest, passwordHash),
      db
        .prepare(
          'DELETE FROM ceremonies WHERE EXISTS(SELECT 1 FROM owner_auth WHERE password_hash=?)',
        )
        .bind(passwordHash),
    ])
    if (!changed.meta.changes) return c.json({ error: '请重新登录' }, 401)
    return c.json({
      ok: true,
      hasPassword: true,
      passwordEnabled: !state.hasPassword || state.passwordEnabled,
    })
  })
  app.post('/owner/password-policy', async (c) => {
    const db = c.env.DB
    const body = await c.req.json<{ passwordEnabled?: unknown }>()
    if (typeof body.passwordEnabled !== 'boolean') {
      return c.json({ error: '请求无效' }, 400)
    }
    const state = await authState(c)
    if (!state.hasPassword) {
      return c.json({ error: '尚未设置厨房登录密码' }, 409)
    }
    if (!(await freshSession(c))?.fresh) return c.json({ error: '请重新登录后在五分钟内操作' }, 403)
    if (!body.passwordEnabled) {
      const updated = await db
        .prepare(
          'UPDATE owner_auth SET password_enabled=0,updated=unixepoch() WHERE id=1 AND EXISTS(SELECT 1 FROM passkeys WHERE rp_id=?)',
        )
        .bind(new URL(c.req.url).hostname)
        .run()
      if (!updated.meta.changes) {
        return c.json({ error: '请先在当前域名绑定通行密钥，或用已有密钥登录一次' }, 409)
      }
    } else {
      await db
        .prepare('UPDATE owner_auth SET password_enabled=1,updated=unixepoch() WHERE id=1')
        .run()
    }
    return c.json({ ok: true, passwordEnabled: body.passwordEnabled })
  })
}
