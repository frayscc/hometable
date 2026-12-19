import type { Recipe, Feast } from '../types'

export class EditConflict extends Error {
  constructor(message = '其他设备也修改了这一项。草稿已保留，请核对最新内容。') {
    super(message)
  }
}

function same(field: string, a: unknown, b: unknown) {
  if (a === b) return true
  if (
    (field === 'date' || field === 'deadline') &&
    typeof a === 'string' &&
    typeof b === 'string'
  ) {
    // datetime-local inputs display minutes, not seconds.
    return Math.floor(Date.parse(a) / 60000) === Math.floor(Date.parse(b) / 60000)
  }
  return JSON.stringify(a) === JSON.stringify(b)
}

// Compare the edit with the snapshot from when the form opened. A 409 refresh
// must not rebase unchanged form fields (including visibility) onto a newer row.
export function mergeEdits<T extends Recipe | Feast>(
  baseline: T | undefined,
  value: T,
  current: T,
): T {
  if (!baseline || baseline.id !== current.id || value.id !== current.id) throw new EditConflict()
  const merged = { ...current }
  const locked = new Set(['id', 'createdAt', 'token', 'status', 'finalMenu'])
  const fields = new Set([...Object.keys(baseline), ...Object.keys(value)])
  for (const field of fields as Set<keyof T & string>) {
    if (locked.has(field) || same(field, baseline[field], value[field])) continue
    if (!same(field, current[field], baseline[field]) && !same(field, current[field], value[field]))
      throw new EditConflict()
    merged[field] = value[field]
  }
  return merged
}
