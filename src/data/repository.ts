import type { Menu } from './menu'
import { ApiError, connected, persist, request } from './api'
import { useSyncExternalStore } from 'react'
import type { Store, Feast } from '../types'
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
let queue = Promise.resolve()
export function clearGuestDraft(token: string) {
  if (!token) return
  try {
    sessionStorage.removeItem('ht.draft.' + token)
  } catch {
    /* Session storage may be disabled. */
  }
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
  // Unsubmitted selections (and in-progress edits when allowEdit is true) are cached in this tab.
  // The server remains authoritative once submitted and cleared via clearGuestDraft.
  const f = data.feasts[0]
  if (token && f?.id && (!data.guests[f.id] || f.allowEdit)) {
    try {
      const raw = sessionStorage.getItem('ht.draft.' + token)
      if (raw) {
        const draft = JSON.parse(raw)
        if (typeof draft.nickname === 'string' && Array.isArray(draft.recipeIds)) {
          data.guests[f.id] = {
            ...draft,
            submitted: Boolean(data.guests[f.id]?.submitted),
            recipeIds: draft.recipeIds.filter((id: string) => f.recipeIds.includes(id)),
          }
        }
      }
    } catch {
      /* Session storage may be disabled. */
    }
  }
  publish(data)
}
export async function refreshInvite(token: string) {
  const seq = generation
  const current = await request<Store>('invite/' + encodeURIComponent(token))
  if (seq !== generation || guestToken !== token) return
  const f = current.feasts[0]
  if (f?.id && state.guests[f.id] && (!current.guests[f.id]?.submitted || f.allowEdit)) {
    current.guests[f.id] = state.guests[f.id]
  }
  if (JSON.stringify(state) !== JSON.stringify(current)) publish(current)
}
export async function refreshOrders() {
  const before = state
  const orders = await request<Store['orders']>('owner/orders')
  if (state === before && !guestToken && JSON.stringify(orders) !== JSON.stringify(state.orders))
    publish({ ...state, orders })
}
async function withConflictRecovery<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      await loadKitchen('').catch(() => {})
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
export async function restoreKitchen(data: Store, overwrite = false) {
  if (!data || data.version !== 1 || !Array.isArray(data.recipes) || !Array.isArray(data.feasts))
    throw new Error('请选择有效的 HomeTable 备份文件。')
  if (!overwrite && (state.recipes.length > 0 || state.feasts.length > 0))
    throw new Error('只能将 HomeTable 备份导入尚未写入的厨房。')
  return enqueue(async (seq) => {
    const { store: saved, skippedDemo } = await persist(data, revision, true, overwrite)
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
        const valid = new Set(next.recipes.map((r) => r.id))
        for (const f of next.feasts) {
          f.recipeIds = f.recipeIds.filter((key) => valid.has(key))
          for (const key of Object.keys(f.finalMenu)) if (!valid.has(key)) delete f.finalMenu[key]
        }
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
      const { store: saved } = await persist(next, revision)
      if (seq === generation) {
        revision = saved.revision
        publish(saved)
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
  async patchFeast(
    feastId: string,
    patch: Partial<Pick<Feast, 'finalMenu' | 'status' | 'deadline' | 'token'>>,
  ) {
    if (!connected) {
      const next = {
        ...state,
        feasts: state.feasts.map((f) => (f.id === feastId ? { ...f, ...patch } : f)),
      }
      localStorage.setItem(KEY, JSON.stringify(next))
      publish(next)
      return
    }
    return enqueue(async (seq) => {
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
