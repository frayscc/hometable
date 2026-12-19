import { randomUUID } from 'node:crypto'
import { open, readdir, rename, unlink, writeFile, lstat } from 'node:fs/promises'
import { constants, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'

const valid = /^[a-f0-9]{64}\.(jpeg|webp|png)$/
export class Photos {
  private usage?: { until: number; bytes: Promise<number> }
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  private path(key: string) {
    if (!valid.test(key)) throw new Error('Invalid photo key')
    return join(this.dir, key)
  }
  async put(
    key: string,
    bytes: ArrayBuffer | Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ) {
    const dest = this.path(key)
    const type = options?.httpMetadata?.contentType
    if (type && type !== 'image/' + key.split('.')[1]) throw new Error('Invalid photo type')
    const tmp = join(this.dir, '.upload-' + randomUUID())
    try {
      await writeFile(tmp, new Uint8Array(bytes), { flag: 'wx', mode: 0o600 })
      await rename(tmp, dest)
      this.usage = undefined
    } catch (e) {
      await unlink(tmp).catch(() => {})
      throw e
    }
  }
  async bytes() {
    if (this.usage && this.usage.until > Date.now()) return this.usage.bytes
    const bytes = this.measure()
    this.usage = { bytes, until: Date.now() + 60_000 }
    try {
      return await bytes
    } catch (error) {
      if (this.usage?.bytes === bytes) this.usage = undefined
      throw error
    }
  }
  private async measure() {
    let total = 0
    for (const key of await readdir(this.dir)) {
      if (!valid.test(key)) continue
      const info = await lstat(this.path(key)).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (info?.isFile()) total += info.size
    }
    return total
  }
  async get(key: string) {
    try {
      const handle = await open(this.path(key), constants.O_RDONLY | constants.O_NOFOLLOW)
      return {
        httpMetadata: { contentType: 'image/' + key.split('.')[1] },
        body: Readable.toWeb(handle.createReadStream()),
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }
  async list({ cursor = '', limit = 1000 }: { cursor?: string; limit?: number } = {}) {
    const keys = (await readdir(this.dir)).filter((k) => valid.test(k) && k > cursor).sort()
    const page = keys.slice(0, Math.max(1, Math.min(1000, limit)))
    const objects = []
    for (const key of page) {
      const info = await lstat(this.path(key)).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (info?.isFile()) objects.push({ key, uploaded: info.mtime })
    }
    return { objects, truncated: keys.length > page.length, cursor: page.at(-1) }
  }
  async delete(keys: string[] | string) {
    const paths = (typeof keys === 'string' ? [keys] : keys).map((k) => this.path(k))
    for (const path of paths)
      await unlink(path).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
    this.usage = undefined
  }
}
