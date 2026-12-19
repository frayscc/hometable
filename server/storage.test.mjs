import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SQLite } from './sqlite.ts'
import { Photos } from './photos.ts'

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hometable-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('migration, restart, batch rollback and BLOB', async (t) => {
  const dir = temp(t),
    file = join(dir, 'db')
  let db = new SQLite(file)
  const update = db.prepare('UPDATE kitchen SET revision=?')
  assert.equal((await update.bind(7).run()).meta.changes, 1)
  await assert.rejects(db.batch([update.bind(8), update.bind(-1)]), /revision_conflict/)
  db.close()
  const extra = join(dir, 'extra')
  mkdirSync(extra)
  const migration = join(extra, '9999_test.sql')
  writeFileSync(migration, 'CREATE TABLE extra(value BLOB); INVALID;')
  assert.throws(() => new SQLite(file, extra))
  writeFileSync(migration, 'CREATE TABLE extra(value BLOB);')
  db = new SQLite(file, extra)
  db.close()
  db = new SQLite(file)
  assert.equal(await db.prepare('SELECT revision FROM kitchen').first('revision'), 7)
  const bytes = new Uint8Array([0, 128, 255])
  await db.prepare('INSERT INTO extra VALUES(?1)').bind(bytes).run()
  const select = db.prepare('SELECT value FROM extra')
  assert.deepEqual((await select.all()).results[0].value, bytes)
  assert.deepEqual(await select.raw(), [[bytes]])
  db.close()
})
test('private photo stream, metadata, pagination and deletion', async (t) => {
  const photos = new Photos(temp(t))
  const keys = ['a', 'b'].map((x) => x.repeat(64) + '.webp')
  for (const key of keys)
    await photos.put(key, new Uint8Array([1, 2]), { httpMetadata: { contentType: 'image/webp' } })
  assert.equal(await photos.bytes(), 4)
  const first = await photos.list({ limit: 1 })
  assert.ok(first.truncated && first.objects[0].uploaded instanceof Date)
  assert.equal((await photos.list({ cursor: first.cursor })).objects[0].key, keys[1])
  const photo = await photos.get(keys[0])
  assert.equal(photo.httpMetadata.contentType, 'image/webp')
  assert.deepEqual(await new Response(photo.body).bytes(), new Uint8Array([1, 2]))
  await assert.rejects(photos.delete('../hometable.db'))
  await photos.delete(keys)
  assert.equal(await photos.bytes(), 0)
  assert.equal(await photos.get(keys[0]), null)
})
