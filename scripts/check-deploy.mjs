// Run the exact generic Worker bundle against disposable in-memory bindings.
import { convertV4MiniflareOptions, Miniflare, Log, LogLevel } from 'miniflare'
import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
const script = readFileSync('.local/bundle/index.js', 'utf8')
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
    const get = async (path) => mf.dispatchFetch(base + path)
    assert.equal((await get('/api/home')).status, origin ? 503 : 403)
    if (!origin) continue
    const db = await mf.getD1Database('DB')
    const one = readFileSync('migrations/0001_kitchen.sql', 'utf8')
    const two = readFileSync('migrations/0002_passkeys.sql', 'utf8')
    const parts = two.split('CREATE TRIGGER')
    const statements = (one + parts[0])
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
    await db.batch([...statements, 'CREATE TRIGGER' + parts[1]].map((s) => db.prepare(s)))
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
      mf.dispatchFetch(base + '/api/auth/options', {
        method: 'POST',
        headers: { origin: from, 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'first', password }),
      })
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
    console.log('passed', origin)
  } finally {
    await mf.dispose()
  }
}
