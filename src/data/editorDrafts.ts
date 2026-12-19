import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useToast } from '../components/toast-context'

// Only an authenticated editor can mount the hook. The encryption key is kept in
// this tab's session, never alongside the stored text, photos and baseline.
const session = 'ht.editor.v1'
const reset = 'ht.editor.reset'
const memory = new Map<string, object>()
const enc = new TextEncoder()
const ttl = 24 * 60 * 60 * 1000
let queue = Promise.resolve()
let epoch = 0
type RecordData = { expires: number; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer }

async function storage<T>(action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('hometable-editor', 1)
    req.onupgradeneeded = () =>
      req.result.createObjectStore('drafts').createIndex('expires', 'expires')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('drafts', 'readwrite')
      transaction.onabort = () => reject(transaction.error)
      const store = transaction.objectStore('drafts')
      const stale = store.index('expires').openCursor(IDBKeyRange.upperBound(Date.now()))
      stale.onsuccess = () => {
        stale.result?.delete()
        stale.result?.continue()
      }
      const result = action(store)
      transaction.oncomplete = () => resolve(result.result)
    })
  } finally {
    db.close()
  }
}

function credentials(create: boolean) {
  let secret = sessionStorage.getItem(session)
  if (!secret && create) {
    secret =
      crypto.randomUUID() +
      '.' +
      btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    sessionStorage.setItem(session, secret)
  }
  if (!secret) return
  const [tab, raw] = secret.split('.')
  return {
    tab,
    key: crypto.subtle.importKey(
      'raw',
      Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)),
      'AES-GCM',
      false,
      ['encrypt', 'decrypt'],
    ),
  }
}

async function read<T>(path: string): Promise<T | undefined> {
  if (memory.has(path)) return memory.get(path) as T
  const entry = credentials(false)
  if (!entry) return
  const id = entry.tab + path
  const key = await entry.key
  const data: RecordData | undefined = await storage((store) => store.get(id))
  if (!data || data.expires <= Date.now()) return
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: data.iv, additionalData: enc.encode(id) },
    key,
    data.ciphertext,
  )
  return JSON.parse(new TextDecoder().decode(bytes))
}

async function write(path: string, value?: object) {
  const entry = credentials(!!value)
  if (!entry) return
  const id = entry.tab + path
  const key = await entry.key
  if (!value) return void (await storage((store) => store.delete(id)))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(id) },
    key,
    enc.encode(JSON.stringify(value)),
  )
  await storage((store) => store.put({ iv, ciphertext, expires: Date.now() + ttl }, id))
}

function clearLocal() {
  epoch++
  memory.clear()
  try {
    sessionStorage.removeItem(session)
  } catch {
    /* Private storage may be disabled. */
  }
}
window.addEventListener('storage', (e) => {
  if (e.key === reset) clearLocal()
})

export async function clearEditorDrafts() {
  clearLocal()
  try {
    localStorage.setItem(reset, crypto.randomUUID())
  } catch {
    /* Storage is optional. */
  }
  await queue
  await storage((store) => store.clear()).catch(() => {})
}

// Editors remount with a key on navigation. Keep the latest snapshot in memory
// immediately and coalesce disk writes while typing, especially for large photos.
export function useEditorDraft<T extends object>(
  path: string,
  dirty: boolean,
  value: T,
  restore: (saved: T) => void,
) {
  const toast = useToast()
  const [ready, setReady] = useState(false)
  const [startEpoch] = useState(epoch)
  const discarded = useRef(false)
  const warned = useRef(false)
  const pending = useRef<T | undefined>(undefined)
  const onRead = useEffectEvent((saved?: T) => {
    if (saved) {
      restore(saved)
      toast('已恢复本标签页的未保存草稿')
    }
    setReady(true)
  })
  const warn = useEffectEvent(() => {
    if (!warned.current) toast('草稿仅保存在当前页面，请及时保存')
    warned.current = true
  })
  const flush = useEffectEvent(() => {
    const next = pending.current
    if (!next || discarded.current || epoch !== startEpoch) return
    pending.current = undefined
    queue = queue
      .then(async () => {
        if (epoch === startEpoch && memory.get(path) === next) {
          await write(path, next)
          if (memory.get(path) === next) memory.delete(path)
        }
      })
      .catch(warn)
  })
  useEffect(() => {
    let live = true
    void read<T>(path)
      .catch(warn)
      .then((saved) => {
        if (live) onRead((startEpoch === epoch && saved) || undefined)
      })
    const hide = () => {
      if (document.hidden) flush()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [path, startEpoch])
  useEffect(() => {
    if (!ready || !dirty || discarded.current || epoch !== startEpoch) return
    memory.set(path, value)
    pending.current = value
    const timer = setTimeout(flush, 300)
    return () => clearTimeout(timer)
  }, [ready, dirty, path, value, startEpoch])

  async function discard() {
    discarded.current = true
    memory.delete(path)
    queue = queue.then(() => write(path)).catch(() => clearLocal())
    await queue
  }
  return { ready, discard }
}
