import { spawn, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { request } from 'node:http'
import { mkdtempSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
const image = process.argv[2]
const dir = mkdtempSync(join(tmpdir(), 'hometable-'))
const host = 'kitchen.example.com',
  origin = 'https://' + host
const initialPassword = randomBytes(20).toString('hex')
const env = {
  ...process.env,
  ADMIN_PASSWORD: initialPassword,
  APP_ORIGIN: origin,
  TRUST_PROXY: '1',
  BACKUP_INTERVAL_HOURS: '0',
  LOCAL_DEV: '0',
  DATA_DIR: dir,
  PORT: '8795',
}
const docker = (...args) => execFileSync('docker', args, { env, encoding: 'utf8' }).trim()
let container,
  child,
  port = 8795
function call(path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: body ? 'POST' : 'GET',
        headers: {
          host,
          origin,
          'x-forwarded-proto': 'https',
          'x-forwarded-host': host,
          'x-forwarded-for': '192.0.2.1',
          ...headers,
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (x) => chunks.push(x))
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: (res.headers['content-encoding'] === 'gzip'
              ? gunzipSync(Buffer.concat(chunks))
              : Buffer.concat(chunks)
            ).toString(),
          }),
        )
      },
    )
    req.on('error', reject)
    req.setTimeout(5000, () => req.destroy(new Error('request timeout')))
    req.end(!body ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body))
  })
}
async function ready() {
  for (let i = 0; i < 100; i++) {
    if (child?.exitCode != null) throw Error('Server exited')
    if (container) port = Number(docker('port', container, '8787/tcp').split(':').at(-1))
    if ((await call('/healthz').catch(() => null))?.status === 200) return
    await wait(150)
  }
  throw Error('Server not ready')
}
try {
  if (image) {
    container = docker(
      'run',
      '-d',
      '--read-only',
      '--cap-drop=ALL',
      '--health-interval=1s',
      '-p',
      '127.0.0.1::8787',
      '-v',
      '/data',
      '-e',
      'APP_ORIGIN',
      '-e',
      'TRUST_PROXY',
      '-e',
      'ADMIN_PASSWORD',
      image,
    )
    assert.equal(docker('exec', container, 'id', '-u'), '1000')
  } else child = spawn(process.execPath, ['.local/server.mjs'], { env, stdio: 'inherit' })
  await ready()
  const page = await call('/settings')
  assert.equal(page.status, 200)
  assert.match(page.text, /id="root"/)
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/)
  assert.equal(page.headers['x-frame-options'], 'DENY')
  const js = page.text.match(/src="(\/assets\/[^"]+\.js)"/)[1]
  const identity = await call(js)
  assert.match(identity.headers['cache-control'], /immutable/)
  const gzip = await call(js, null, { 'accept-encoding': 'gzip' })
  assert.equal(gzip.headers['content-encoding'], 'gzip')
  assert.match(gzip.headers.vary, /accept-encoding/i)
  assert.equal(gzip.text, identity.text)
  for (const path of ['/assets/missing.js', '/api/missing', '/demo/a.jpeg', '/_headers'])
    assert.equal((await call(path)).status, 404)
  const setup = { initialPassword, newPassword: 'test-kitchen-password' }
  for (const headers of [
    { origin: 'https://evil.example' },
    { host: 'evil.example' },
    { 'x-forwarded-host': 'evil.example' },
    { 'x-forwarded-proto': 'http' },
  ])
    assert.equal((await call('/api/auth/setup', setup, headers)).status, 403)
  const result = await call('/api/auth/setup', setup)
  assert.equal(result.status, 200)
  const session = result.headers['set-cookie'][0]
  assert.match(session, /; Secure/i)
  const auth = { cookie: session.split(';')[0] }
  assert.equal(
    JSON.parse((await call('/api/auth/options', { purpose: 'add' }, auth)).text).rp.id,
    host,
  )
  const photo = JSON.parse(
    (await call('/api/owner/photos', Buffer.from([255, 216, 255, 0]), auth)).text,
  ).url
  assert.equal((await call(photo, null, auth)).status, 200)
  const storage = JSON.parse((await call('/api/owner/storage', null, auth)).text)
  assert.equal(storage.photoBytes, 4)
  assert.ok(storage.freeBytes > 0)
  const cleanup = async () =>
    JSON.parse((await call('/api/owner/unused-photos', { remove: true }, auth)).text).count
  assert.equal(await cleanup(), 0)
  if (image) {
    docker('restart', container)
    await ready()
    assert.equal((await call(photo, null, auth)).status, 200)
  } else {
    const old = new Date(Date.now() - 8 * 86400000)
    utimesSync(join(dir, 'photos', basename(photo)), old, old)
    assert.equal(await cleanup(), 1)
    assert.equal((await call(photo, null, auth)).status, 404)
  }
  assert.equal((await call('/api/auth/setup', setup)).status, 409)
  assert.equal((await call('/api/auth/login', { password: setup.newPassword })).status, 200)
  for (let i = 0; i < 21; i++) {
    const response = await call(
      '/api/auth/login',
      {},
      { 'cf-connecting-ip': '192.0.2.' + i, 'x-forwarded-for': '192.0.2.' + i + ', 192.0.2.200' },
    )
    assert.equal(response.status, i === 20 ? 429 : 401)
  }
  if (image) {
    for (
      let i = 0;
      i < 30 && docker('inspect', '-f', '{{.State.Health.Status}}', container) !== 'healthy';
      i++
    )
      await wait(300)
    assert.equal(docker('inspect', '-f', '{{.State.Health.Status}}', container), 'healthy')
  }
  console.log('HomeTable smoke passed', image || 'Node')
} finally {
  if (container) docker('rm', '-fv', container)
  if (child && child.exitCode === null) {
    child.kill()
    await once(child, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
