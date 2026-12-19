import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { compress } from 'hono/compress'
import { spawn } from 'node:child_process'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync, mkdirSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { isIP } from 'node:net'
import { join } from 'node:path'
import worker from '../worker/index'
import type { Bindings } from '../worker/db'
import { SQLite } from './sqlite'
import { Photos } from './photos'

const {
  APP_ORIGIN,
  ADMIN_PASSWORD,
  LOCAL_DEV,
  TRUST_PROXY,
  PORT = '8787',
  DATA_DIR = '/data',
} = process.env
const proxy = TRUST_PROXY === '1'
const local = LOCAL_DEV === '1'
const external = APP_ORIGIN ? new URL(APP_ORIGIN) : null
if (
  local
    ? external || proxy
    : !proxy || !external || external.protocol !== 'https:' || external.origin !== APP_ORIGIN
)
  throw new Error('Use APP_ORIGIN=https://host and TRUST_PROXY=1, or LOCAL_DEV=1 only')
if (!Number.isInteger(Number(PORT)) || Number(PORT) < 1 || Number(PORT) > 65535)
  throw new Error('Invalid PORT')
process.umask(0o077)
mkdirSync(DATA_DIR, { recursive: true })
const db = new SQLite(join(DATA_DIR, 'hometable.db'))
const photos = new Photos(join(DATA_DIR, 'photos'))
const env: Bindings = {
  APP_ORIGIN,
  ADMIN_PASSWORD,
  LOCAL_DEV,
  equalBytes: timingSafeEqual,
  DB: db as unknown as D1Database,
  PHOTOS: photos as unknown as R2Bucket,
  async storageStatus() {
    const disk = await statfs(DATA_DIR)
    return { freeBytes: disk.bavail * disk.bsize, photoBytes: await photos.bytes() }
  },
}
const site = '.local/site'
const rules = readFileSync(join(site, '_headers'), 'utf8')
  .trim()
  .split(/^\/(?=.)/m)
  .filter(Boolean)
  .map((block) => {
    const [pattern, ...lines] = block.trim().split('\n')
    const path = '/' + pattern
    return {
      match: (url: string) =>
        path.endsWith('*') ? url.startsWith(path.slice(0, -1)) : url === path,
      headers: lines.map((line) => {
        const at = line.indexOf(':')
        return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
      }),
    }
  })
const app = new Hono<{ Bindings: { peer: string } }>()
app.get('/healthz', async (c) => {
  if (!(await db.prepare('SELECT id FROM kitchen WHERE id=1').first()))
    return c.text('unavailable', 503)
  return c.text('ok')
})
app.use('*', async (c, next) => {
  const req = c.req.raw
  const url = new URL(req.url)
  const host = req.headers.get('host')?.toLowerCase()
  let ip = c.env.peer
  if (external) {
    // Only the local reverse proxy may connect. Neither Host nor XFH can choose the RP.
    const forwarded = req.headers.get('x-forwarded-host')?.toLowerCase()
    if (
      host !== external.host ||
      (forwarded !== undefined && forwarded !== external.host) ||
      req.headers.get('x-forwarded-proto') !== 'https'
    )
      return c.text('Invalid origin', 403)
    url.protocol = 'https:'
    url.host = external.host
    const address =
      req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || req.headers.get('x-real-ip')
    if (address && isIP(address)) ip = address
  } else if (!['localhost', '127.0.0.1'].includes(url.hostname)) return c.text('Invalid host', 403)
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    const headers = new Headers(req.headers)
    headers.set('cf-connecting-ip', ip)
    const init = {
      method: req.method,
      headers,
      body: req.body,
      duplex: 'half' as const,
      signal: req.signal,
    }
    return worker.fetch(new Request(url, init), env)
  }
  await next()
  if (c.res.ok) c.header('Cache-Control', 'no-cache')
  for (const rule of rules)
    if (rule.match(url.pathname))
      for (const [name, value] of rule.headers) {
        if (c.res.ok || name !== 'Cache-Control') c.header(name, value)
      }
})
app.get('/_headers', (c) => c.notFound())
// Only compress static text. API and media responses have their own cache policy.
app.use('*', compress({ encoding: 'gzip' }))
app.use('*', serveStatic({ root: site }))
app.get('*', async (c, next) => {
  if (/^\/(assets|fonts|demo)\//.test(c.req.path) || /\.[^/]+$/.test(c.req.path))
    return c.notFound()
  return serveStatic({ path: site + '/index.html' })(c, next)
})
const server = serve(
  {
    port: Number(PORT),
    hostname: local ? '127.0.0.1' : '0.0.0.0',
    overrideGlobalObjects: false,
    fetch: (request, ctx) =>
      app.fetch(request, { peer: ctx.incoming.socket.remoteAddress ?? 'local' }),
  },
  () => console.log('HomeTable listening on ' + PORT),
)
// The child checks the last completed snapshot so restarts do not trigger duplicate backups.
if (process.env.BACKUP_INTERVAL_HOURS && process.env.BACKUP_INTERVAL_HOURS !== '0') {
  let active = false
  const tick = () => {
    if (active) return
    active = true
    const child = spawn(process.execPath, ['scripts/backup.mjs', 'scheduled'], {
      stdio: 'inherit',
      env: {
        DATA_DIR,
        BACKUP_DIR: process.env.BACKUP_DIR,
        BACKUP_KEEP: process.env.BACKUP_KEEP,
        BACKUP_INTERVAL_HOURS: process.env.BACKUP_INTERVAL_HOURS,
      },
    })
    child.on('error', () => console.error('Unable to start HomeTable backup'))
    child.on('close', () => {
      active = false
    })
  }
  tick()
  setInterval(tick, 600000).unref()
}
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => server.close(() => db.close()))
