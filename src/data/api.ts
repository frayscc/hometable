import type { Store } from '../types'

export const connected = import.meta.env.PROD
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api/' + path, {
    signal: method === 'GET' ? AbortSignal.timeout(30000) : undefined,
    method,
    headers: body instanceof Blob ? {} : { 'Content-Type': 'application/json' },
    body: body instanceof Blob ? body : JSON.stringify(body),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(res.status, data?.error || '厨房连接失败，请重试')
  }
  return res.json()
}

export async function mapPhotos(store: Store, convert: (src: string) => Promise<string>) {
  const cache = new Map<string, string>()
  async function transform(src: string) {
    if (!src) return ''
    if (!cache.has(src)) cache.set(src, await convert(src))
    return cache.get(src)!
  }
  for (const item of [...store.recipes.flatMap((r) => r.photos), ...store.feasts]) {
    if (item.versions) {
      item.versions.thumb = await transform(item.versions.thumb)
      item.versions.standard = await transform(item.versions.standard)
    }
  }
  if (store.avatar) store.avatar = await transform(store.avatar)
  for (const r of store.recipes)
    for (const p of r.photos) {
      p.url = await transform(p.url)
      if (p.source) p.source = await transform(p.source)
    }
  for (const f of store.feasts) f.cover = await transform(f.cover)
}
export async function persist(store: Store, revision: number, restore = false) {
  const next = structuredClone(store)
  if (
    next.recipes.some((r) => r.photos.some((p) => !p.versions && p.url.startsWith('data:'))) ||
    next.feasts.some((f) => !f.versions && f.cover.startsWith('data:'))
  ) {
    const { optimizePhotos } = await import('./images')
    await optimizePhotos(next, false)
  }
  await mapPhotos(next, async (src) => {
    if (!src.startsWith('data:image/')) return src
    const blob = await (await fetch(src)).blob()
    return (await request<{ url: string }>('owner/photos', 'POST', blob)).url
  })
  for (const feast of next.feasts) {
    if (feast.date) feast.date = new Date(feast.date).toISOString()
    feast.deadline = new Date(feast.deadline).toISOString()
    if (restore) feast.token = crypto.randomUUID()
  }
  const { recipes, feasts, host, tags, categories } = next
  return request<Store & { revision: number }>('owner/kitchen', 'PUT', {
    revision,
    recipes,
    feasts,
    host,
    kitchenName: next.kitchenName,
    avatar: next.avatar,
    tags,
    categories,
    restoreOrders: restore ? next.orders : undefined,
  })
}

export async function backup(store: Store) {
  const copy = connected ? await request<Store>('owner/kitchen') : structuredClone(store)
  // Reissued during restore. A backup should never carry a working invitation.
  for (const f of copy.feasts) f.token = ''
  copy.guests = {}
  await mapPhotos(copy, async (src) => {
    if (!src.startsWith('/api/media/')) return src
    const res = await fetch(src)
    if (!res.ok) throw new Error('有照片无法下载，备份已取消')
    const blob = await res.blob()
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(copy)], { type: 'application/json' }))
  link.download = 'HomeTable-' + new Date().toISOString().slice(0, 10) + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
