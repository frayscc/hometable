import type { Store } from '../types'

export const connected = import.meta.env.PROD
export interface AuthStatus {
  initialized: boolean
  hasPasskey: boolean
  passwordEnabled: boolean
  hasPassword: boolean
  canPasswordLogin: boolean
}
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
    if (res.status === 401 && path.startsWith('owner/') && method !== 'GET')
      window.dispatchEvent(new Event('hometable:login-required'))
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
function profile({ kitchenName, avatar, host, tags, categories }: Store) {
  return { kitchenName: kitchenName?.trim() || undefined, avatar, host, tags, categories }
}

function diff<T extends { id: string }>(before: T[], after: T[]) {
  const old = new Map(before.map((item) => [item.id, item]))
  return after.filter((item) => JSON.stringify(item) !== JSON.stringify(old.get(item.id)))
}
function applyRows<T extends { id: string }>(items: T[], rows: T[]) {
  const byId = new Map(rows.map((item) => [item.id, item]))
  return items.map((item) => byId.get(item.id) ?? item)
}

export async function persist(
  store: Store,
  revision: number,
  before: Store,
  restore = false,
  overwrite = false,
) {
  const profileChanged =
    restore || JSON.stringify(profile(store)) !== JSON.stringify(profile(before))
  // Only prepare and upload media on changed records.
  const next = restore
    ? structuredClone(store)
    : {
        ...store,
        recipes: structuredClone(diff(before.recipes, store.recipes)),
        feasts: structuredClone(diff(before.feasts, store.feasts)),
        avatar: profileChanged ? store.avatar : undefined,
      }
  if (
    next.recipes.some((r) => r.photos.some((p) => !p.versions && p.url.startsWith('data:'))) ||
    next.feasts.some((f) => !f.versions && f.cover.startsWith('data:'))
  ) {
    const { optimizePhotos } = await import('./images')
    await optimizePhotos(next, false)
  }
  let skippedDemo = 0
  await mapPhotos(next, async (src) => {
    if (src.startsWith('data:image/')) {
      const blob = await (await fetch(src)).blob()
      return (await request<{ url: string }>('owner/photos', 'POST', blob)).url
    }
    if (restore && src.startsWith('/demo/')) {
      try {
        const res = await fetch(src)
        const type = res.headers.get('content-type') || ''
        if (!res.ok || !type.startsWith('image/')) {
          skippedDemo++
          return ''
        }
        const blob = await res.blob()
        return (await request<{ url: string }>('owner/photos', 'POST', blob)).url
      } catch {
        skippedDemo++
        return ''
      }
    }
    return src
  })
  if (next.avatar === '') delete next.avatar
  for (const r of next.recipes) {
    r.photos = r.photos.filter((p) => p.url !== '')
    for (const p of r.photos) {
      if (p.source === '') delete p.source
      if (p.versions && (!p.versions.thumb || !p.versions.standard)) delete p.versions
    }
  }
  for (const f of next.feasts) {
    if (f.cover === '' && f.versions) delete f.versions
  }
  for (const feast of next.feasts) {
    if (feast.date) feast.date = new Date(feast.date).toISOString()
    feast.deadline = new Date(feast.deadline).toISOString()
    if (restore) feast.token = crypto.randomUUID()
  }
  if (!restore) {
    const remaining = new Set(store.recipes.map((item) => item.id))
    const delta = await request<
      Pick<Store, 'recipes' | 'feasts'> & { revision: number; profile?: ReturnType<typeof profile> }
    >('owner/kitchen', 'PATCH', {
      revision,
      profile: profileChanged ? profile(next) : undefined,
      recipes: next.recipes,
      feasts: next.feasts,
      deleted: before.recipes.filter((r) => !remaining.has(r.id)).map((r) => r.id),
    })
    return {
      skippedDemo,
      store: {
        ...store,
        ...delta.profile,
        revision: delta.revision,
        recipes: applyRows(store.recipes, delta.recipes),
        feasts: applyRows(store.feasts, delta.feasts),
      },
    }
  }
  const { recipes, feasts, host, tags, categories } = next
  const saved = await request<Store & { revision: number }>('owner/kitchen', 'PUT', {
    revision,
    recipes,
    feasts,
    host,
    kitchenName: next.kitchenName?.trim() || undefined,
    avatar: next.avatar,
    tags,
    categories,
    restoreOrders: next.orders,
    orderRevision: before.orderRevision,
    overwrite: overwrite || undefined,
  })
  return { store: saved, skippedDemo }
}

export async function backup(store: Store, previous = false) {
  const copy = connected
    ? await request<Store>(previous ? 'owner/restore-point' : 'owner/kitchen')
    : structuredClone(store)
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
  link.download =
    (previous ? 'HomeTable-before-restore-' : 'HomeTable-') +
    new Date().toISOString().slice(0, 10) +
    '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
