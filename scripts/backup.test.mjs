import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('online backup includes WAL writes, validates references, restores offline and rotates only on success', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hometable-backup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = new DatabaseSync(join(dir, 'hometable.db'))
  t.after(() => db.close())
  db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;')
  for (const migration of readdirSync('migrations')
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(join('migrations', migration), 'utf8'))
  }
  const call = (command, ok = true) => {
    const result = spawnSync(process.execPath, ['scripts/backup.mjs', command], {
      encoding: 'utf8',
      env: { DATA_DIR: dir, BACKUP_INTERVAL_HOURS: '24', BACKUP_KEEP: '1' },
    })
    if (!ok) {
      assert.equal(result.status, 1)
      return
    }
    assert.equal(result.status, 0, result.stderr)
    return result.stdout ? JSON.parse(result.stdout) : null
  }
  const bytes = Buffer.from('image')
  const name = createHash('sha256').update(bytes).digest('hex') + '.jpeg'
  mkdirSync(join(dir, 'photos'))
  const first = call('scheduled').snapshot
  assert.equal(call('scheduled'), null)
  db.prepare("UPDATE kitchen SET profile=json_set(profile,'$.avatar',?) WHERE id=1").run(
    '/api/media/' + name,
  )
  call('create', false)
  assert.deepEqual(call('status').snapshots, [first])
  db.exec(`INSERT INTO restore_point(seq,kind,data) SELECT 1,'profile',profile FROM kitchen;
           UPDATE kitchen SET profile=json_remove(profile,'$.avatar')`)
  call('create', false)
  assert.deepEqual(call('status').snapshots, [first])
  db.exec('UPDATE kitchen SET profile=(SELECT data FROM restore_point WHERE seq=1)')
  writeFileSync(join(dir, 'photos', name), bytes)
  const latest = call('create').snapshot
  assert.deepEqual(call('status').snapshots, [latest])
  assert.equal(call('verify').verified, latest)
  const saved = join(dir, 'backups', latest)
  const sandbox = join(dir, 'restore-check')
  cpSync(saved, sandbox, { recursive: true })
  const copy = new DatabaseSync(join(sandbox, 'hometable.db'))
  try {
    assert.equal(
      JSON.parse(copy.prepare('SELECT profile FROM kitchen').get().profile).avatar,
      '/api/media/' + name,
    )
    assert.deepEqual(readFileSync(join(sandbox, 'photos', name)), bytes)
  } finally {
    copy.close()
  }
  writeFileSync(join(saved, 'photos', name), 'bad')
  call('verify', false)
})
