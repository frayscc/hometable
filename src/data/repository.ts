import type { Menu } from './menu'
import { ApiError, connected, persist, request } from './api'
import { useSyncExternalStore } from 'react'
import type { Store, Feast, GuestState, Receipt } from '../types'
export type FeastPatch = Partial<Pick<Feast, 'finalMenu' | 'status' | 'deadline' | 'token'>>
export type FeastChange = FeastPatch | ((current: Feast) => FeastPatch)
import { createSeed } from './seed'
const KEY = 'hometable.prototype.v1'
function read(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const data = JSON.parse(raw) as Store
      if (
        data.version === 1 &&
        Array.isArray(data.recipes) &&
        Array.isArray(data.feasts) &&
        data.guests
      )
        return data
    }
  } catch {
    /* recover invalid demo storage */
  }
  return createSeed()
}
const empty: Store = {
  version: 1,
  recipes: [],
  feasts: [],
  orders: [],
  categories: [],
  tags: [],
  host: '',
  guests: {},
}
let state = connected ? empty : read()
const listeners = new Set<() => void>()
function publish(next: Store) {
  state = next
  listeners.forEach((l) => l())
}
let revision = 0
let generation = 0
let guestToken = ''
let inviteRequest = 0
let queue = Promise.resolve()
export function clearGuestDraft(token: string) {
  if (!token) return
  try {
    sessionStorage.removeItem('ht.draft.' + token)
  } catch {
    /* Session storage may be disabled. */
  }
}
// Never adopt a receipt from sessionStorage. Resume draft choices only if the
// server still has the same order the visitor originally started editing.
function mergeGuestDraft(data: Store, draft?: GuestState) {
  const f = data.feasts[0]
  if (!f?.id) return
  const saved = data.guests[f.id]
  const editing =
    draft &&
    typeof draft.nickname === 'string' &&
    Array.isArray(draft.recipeIds) &&
    (!saved || f.allowEdit) &&
    saved?.receipt?.updatedAt === draft.receipt?.updatedAt
  const choices = editing ? draft : saved
  if (!choices) return
  data.guests[f.id] = {
    visitorId: choices.visitorId,
    nickname: saved?.nickname ?? choices.nickname,
    recipeIds: choices.recipeIds.filter((id) => f.recipeIds.includes(id)),
    note: typeof choices.note === 'string' ? choices.note : '',
    submitted: Boolean(saved?.submitted),
    receipt: saved?.receipt,
  }
}
export function acceptReceipt(token: string, receipt: Receipt, rename = false) {
  if (guestToken !== token) return false
  const f = state.feasts[0]
  if (!f?.id || !state.guests[f.id]) return false
  ++inviteRequest // A pending GET may still contain the previous receipt.
  repository.update((draft) => {
    const guest = draft.guests[f.id]
    guest.submitted = true
    guest.receipt = receipt
    guest.nickname = receipt.nickname
    if (!rename) {
      guest.recipeIds = receipt.recipeIds.filter((id) => f.recipeIds.includes(id))
      guest.note = receipt.note
    }
    delete draft.inviteVersion
  })
  if (!rename) clearGuestDraft(token)
  return true
}
export async function loadKitchen(token: string, home = false) {
  const seq = ++generation
  guestToken = token
  const data = await request<Menu | (Store & { revision?: number })>(
    token ? 'invite/' + encodeURIComponent(token) : home ? 'home' : 'owner/kitchen',
  )
  if (generation !== seq) return
  if ('dishes' in data) return data
  revision = data.revision ?? 0
  if (token) {
    let draft: GuestState | undefined
    try {
      const raw = sessionStorage.getItem('ht.draft.' + token)
      if (raw) draft = JSON.parse(raw)
    } catch {
      /* Session storage may be disabled. */
    }
    mergeGuestDraft(data, draft)
  }
  publish(data)
}
export async function refreshInvite(token: string) {
  const seq = generation
  const poll = ++inviteRequest
  const since = state.inviteVersion ? '?since=' + encodeURIComponent(state.inviteVersion) : ''
  const current = await request<Store | { unchanged: true }>(
    'invite/' + encodeURIComponent(token) + since,
  )
  if (
    seq !== generation ||
    guestToken !== token ||
    poll !== inviteRequest ||
    'unchanged' in current
  )
    return
  const f = current.feasts[0]
  mergeGuestDraft(current, f?.id ? state.guests[f.id] : undefined)
  publish(current)
}
export async function refreshOrders() {
  const before = state
  const result = await request<{ unchanged: true } | Pick<Store, 'orderRevision' | 'orders'>>(
    'owner/orders?since=' + (before.orderRevision ?? -1),
  )
  if (state === before && !guestToken && 'orders' in result)
    publish({ ...state, orders: result.orders, orderRevision: result.orderRevision })
}
async function withConflictRecovery<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      try {
        await loadKitchen('')
      } catch {
        throw new Error('同步失败，请检查网络后重新打开页面。')
      }
      throw new Error('厨房已在其他设备更新，已为你同步最新内容，请再试一次')
    }
    throw e
  }
}
function enqueue<T>(fn: (seq: number) => Promise<T>): Promise<T> {
  const seq = generation
  const task = queue.then(async () => {
    if (seq !== generation) throw new Error('页面已切换，请重新操作')
    return withConflictRecovery(() => fn(seq))
  })
  queue = task.then(
    () => {},
    () => {},
  )
  return task
}
// A profile or avatar alone counts as existing data when importing a backup.
export function hasKitchenData() {
  return (
    revision > 0 || state.recipes.length > 0 || state.feasts.length > 0 || state.orders.length > 0
  )
}
function pruneMenu(next: Store) {
  const valid = new Set(next.recipes.map((r) => r.id))
  for (const f of next.feasts) {
    f.recipeIds = f.recipeIds.filter((id) => valid.has(id))
    for (const key of Object.keys(f.finalMenu)) if (!valid.has(key)) delete f.finalMenu[key]
  }
}
export async function restoreKitchen(data: Store, overwrite = false, reviewed = state) {
  if (
    !data ||
    data.version !== 1 ||
    !Array.isArray(data.recipes) ||
    !Array.isArray(data.feasts) ||
    !Array.isArray(data.orders)
  )
    throw new Error('请选择有效的 HomeTable 备份文件。')
  if (!overwrite && hasKitchenData()) throw new Error('只能将 HomeTable 备份导入尚未写入的厨房。')
  return enqueue(async (seq) => {
    if (reviewed !== state) throw new Error('厨房数据已变化，请重新选择备份并核对')
    const { store: saved, skippedDemo } = await persist(data, revision, state, true, overwrite)
    if (seq === generation) {
      revision = saved.revision
      publish(saved)
    }
    return { skippedDemo }
  })
}
export const repository = {
  get: () => state,
  clearDraft: clearGuestDraft,
  update(mutate: (draft: Store) => void) {
    if (!connected || guestToken) {
      const next = structuredClone(state)
      mutate(next)
      if (!connected) {
        pruneMenu(next)
        localStorage.setItem(KEY, JSON.stringify(next))
      } else {
        const f = next.feasts[0]
        const draft = f ? next.guests[f.id] : undefined
        try {
          if (draft) sessionStorage.setItem('ht.draft.' + guestToken, JSON.stringify(draft))
        } catch {
          /* A draft can still be submitted from memory. */
        }
      }
      publish(next)
      return
    }
    return enqueue(async (seq) => {
      const next = structuredClone(state)
      mutate(next)
      if (next.recipes.length < state.recipes.length) pruneMenu(next)
      const { store: saved } = await persist(next, revision, state)
      if (seq === generation) {
        revision = saved.revision
        publish({ ...saved, orders: state.orders, orderRevision: state.orderRevision })
      }
    })
  },
  async toggleFavorite(recipeId: string, favorite: boolean) {
    if (!connected) {
      const next = {
        ...state,
        recipes: state.recipes.map((r) => (r.id === recipeId ? { ...r, favorite } : r)),
      }
      localStorage.setItem(KEY, JSON.stringify(next))
      publish(next)
      return
    }
    return enqueue(async (seq) => {
      const res = await request<{ revision: number }>(
        `owner/recipes/${encodeURIComponent(recipeId)}/favorite`,
        'PATCH',
        { revision, favorite },
      )
      if (seq === generation) {
        revision = res.revision
        publish({
          ...state,
          recipes: state.recipes.map((r) => (r.id === recipeId ? { ...r, favorite } : r)),
        })
      }
    })
  },
  async patchFeast(feastId: string, change: FeastChange) {
    // Resolve relative changes after earlier saves so two fast clicks compose.
    const resolve = (f: Feast) => (typeof change === 'function' ? change(f) : change)
    if (!connected) {
      const next = {
        ...state,
        feasts: state.feasts.map((f) => (f.id === feastId ? { ...f, ...resolve(f) } : f)),
      }
      localStorage.setItem(KEY, JSON.stringify(next))
      publish(next)
      return
    }
    return enqueue(async (seq) => {
      const current = state.feasts.find((f) => f.id === feastId)
      if (!current) throw new Error('家宴不存在')
      const patch = resolve(current)
      const res = await request<{ revision: number; feast: Feast }>(
        `owner/feasts/${encodeURIComponent(feastId)}`,
        'PATCH',
        { revision, patch },
      )
      if (seq === generation) {
        revision = res.revision
        publish({
          ...state,
          feasts: state.feasts.map((f) => (f.id === feastId ? res.feast : f)),
        })
      }
    })
  },
  async optimize() {
    const { optimizePhotos } = await import('./images')
    const original = state
    const next = structuredClone(original)
    const result = await optimizePhotos(next, true)
    if (result.processed)
      await repository.update((draft) => {
        if (original !== state) throw new Error('厨房已更新，请重试')
        draft.recipes = next.recipes
        draft.feasts = next.feasts
      })
    return result
  },
  reset() {
    if (connected) return
    const next = createSeed()
    localStorage.setItem(KEY, JSON.stringify(next))
    publish(next)
  },
}
if (!connected)
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) publish(read())
  })
export function useStore() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}
export function inviteStatus(f?: Feast) {
  return !f
    ? 'missing'
    : f.status === 'closed'
      ? 'closed'
      : f.status === 'ended' || new Date(f.deadline).getTime() <= Date.now()
        ? 'expired'
        : 'valid'
}
export const uid = () => crypto.randomUUID()
export function formatDate(value: string, withTime = false) {
  if (!value) return '时间待定'
  return new Date(value).toLocaleString('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}

/** datetime-local uses the viewer’s local wall clock, without a UTC suffix. */
export function localDateTime(value: string | number) {
  const d = new Date(value)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
