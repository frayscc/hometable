// Run as a separate process so hashing photos never blocks incoming requests.
import { backup, DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  statfs,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'

const dbName = 'hometable.db'
const photoName = /^[a-f0-9]{64}\.(jpeg|webp|png)$/
const snapshotName = /^hometable-\d{13}-[a-f0-9-]{36}$/
const data = process.env.DATA_DIR || '/data'
const root = process.env.BACKUP_DIR || join(data, 'backups')
const keep = Number(process.env.BACKUP_KEEP || 7)
const interval = Number(process.env.BACKUP_INTERVAL_HOURS || 0)
const marker = 'hometable-snapshot-v1'
const manifest = 'manifest.json'

async function checksum(path) {
  if (!(await lstat(path)).isFile()) throw Error('Expected a regular file')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function inspect(dir) {
  const path = join(dir, dbName)
  const digest = await checksum(path)
  const db = new DatabaseSync(path, { readOnly: true })
  const required = new Set()
  try {
    if (
      db.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get() ||
      !db.prepare('SELECT 1 FROM kitchen WHERE id=1').get()
    )
      throw Error('Invalid SQLite snapshot')
    // Include both the active kitchen and the pre-import rollback point.
    for (const row of db
      .prepare(
        `SELECT profile AS json FROM kitchen
      UNION ALL SELECT data FROM recipes UNION ALL SELECT data FROM feasts
      UNION ALL SELECT data FROM restore_point`,
      )
      .iterate()) {
      JSON.parse(row.json, (key, value) => {
        if (
          ['url', 'source', 'thumb', 'standard', 'avatar', 'cover'].includes(key) &&
          typeof value === 'string' &&
          value.startsWith('/api/media/')
        )
          required.add(value.slice(11))
        return value
      })
    }
  } finally {
    db.close()
  }
  const photos = (await readdir(join(dir, 'photos'))).filter((name) => photoName.test(name)).sort()
  for (const name of photos) {
    if ((await checksum(join(dir, 'photos', name))) !== name.slice(0, 64))
      throw Error('Corrupted photo')
    required.delete(name)
  }
  if (required.size) throw Error('Missing photo referenced by kitchen')
  return {
    format: marker,
    digest,
    photos: photos.length,
    inventory: createHash('sha256').update(photos.join('\n')).digest('hex'),
  }
}

async function snapshots() {
  const entries = await readdir(root, { withFileTypes: true }).catch((e) => {
    if (e.code === 'ENOENT') return []
    throw e
  })
  const names = []
  for (const item of entries) {
    if (!item.isDirectory() || !snapshotName.test(item.name)) continue
    const meta = await readFile(join(root, item.name, manifest), 'utf8').catch(() => null)
    if (!meta) continue
    try {
      if (JSON.parse(meta).format === marker) names.push(item.name)
    } catch {
      // A broken manifest must not prevent a fresh backup or be eligible for pruning.
      console.warn('Invalid backup manifest in', item.name)
    }
  }
  return names.sort().reverse()
}

async function create() {
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw Error('BACKUP_KEEP must be 1–365')
  await mkdir(root, { recursive: true, mode: 0o700 })
  const name = 'hometable-' + Date.now() + '-' + randomUUID()
  const temp = join(root, '.partial-' + name)
  await mkdir(temp)
  try {
    const originals = join(data, 'photos')
    const photos = (await readdir(originals)).filter((name) => photoName.test(name))
    // Leave room for SQLite writes if a snapshot shares the data disk.
    let needed = 64 * 1024 * 1024
    for (const name of photos) {
      const info = await lstat(join(originals, name))
      if (!info.isFile()) throw Error('Expected a regular photo file')
      needed += info.size
    }
    const db = new DatabaseSync(join(data, dbName), { readOnly: true })
    try {
      needed +=
        db.prepare('PRAGMA page_size').get().page_size *
        db.prepare('PRAGMA page_count').get().page_count
      const disk = await statfs(root)
      if (disk.bavail * disk.bsize < needed) throw Error('Not enough space for a new snapshot')
      await backup(db, join(temp, dbName))
    } finally {
      db.close()
    }
    const snapshot = new DatabaseSync(join(temp, dbName))
    try {
      snapshot.exec('PRAGMA journal_mode=DELETE')
    } finally {
      snapshot.close()
    }
    await mkdir(join(temp, 'photos'))
    // A new photo could have been saved while sizing the snapshot. Read the list again
    // after taking the database snapshot, then validate the complete reference set.
    for (const key of await readdir(originals)) {
      if (!photoName.test(key)) continue
      await cp(join(originals, key), join(temp, 'photos', key), { preserveTimestamps: true })
    }
    const meta = await inspect(temp)
    await writeFile(join(temp, manifest), JSON.stringify(meta))
    await rename(temp, join(root, name))
    // Only prune previous snapshots after publishing a verified replacement.
    const previous = (await snapshots()).filter((item) => item < name)
    for (const old of previous.slice(keep - 1)) await rm(join(root, old), { recursive: true })
    console.log(JSON.stringify({ snapshot: name, photos: meta.photos }))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

async function main() {
  process.umask(0o077)
  const [command, name] = process.argv.slice(2)
  if (command === 'create') return create()
  const names = await snapshots()
  if (command === 'scheduled') {
    if (!interval) return
    if (!Number.isInteger(interval) || interval < 1 || interval > 8760)
      throw Error('Invalid BACKUP_INTERVAL_HOURS')
    if (!names.length || Date.now() - Number(names[0].split('-')[1]) >= interval * 3600000)
      await create()
  } else if (command === 'status') {
    const disk = await statfs(data)
    console.log(
      JSON.stringify({
        freeBytes: disk.bavail * disk.bsize,
        intervalHours: interval,
        keep,
        snapshots: names,
      }),
    )
  } else if (command === 'verify') {
    const selected = name || names[0]
    if (!names.includes(selected)) throw Error('No matching snapshot')
    const dir = join(root, selected)
    const actual = await inspect(dir)
    if (JSON.stringify(actual) !== (await readFile(join(dir, manifest), 'utf8')))
      throw Error('Snapshot checksum mismatch')
    console.log(JSON.stringify({ verified: selected, photos: actual.photos }))
  } else throw Error('Usage: node scripts/backup.mjs create | verify [name] | status')
}
main().catch((error) => {
  console.error('HomeTable backup failed:', error.message)
  process.exitCode = 1
})
