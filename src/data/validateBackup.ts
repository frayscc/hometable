import { payload } from './schema'
import { validLinks } from './restoreValidation'
import type { Store } from '../types'
import { mapPhotos } from './api'

// Validate the whole document before uploading any photos. Use stand-ins only
// for fields that will be normalized by the upload pipeline (including dates).
export async function validateBackup(data: Store) {
  const invalid = new Error('备份不完整或记录关联有误，请检查菜谱、家宴和订单。')
  if (
    data?.version !== 1 ||
    !Array.isArray(data.recipes) ||
    !Array.isArray(data.feasts) ||
    !Array.isArray(data.orders)
  )
    throw invalid
  let copy: Store
  try {
    copy = structuredClone(data)
    await mapPhotos(copy, async (src) => {
      if (/^\/demo\/\d+\.jpg$/.test(src)) return src
      if (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(src)) throw invalid
      return '/demo/0.jpg'
    })
    for (const f of copy.feasts) {
      f.token = crypto.randomUUID()
      if (f.date) f.date = new Date(f.date).toISOString()
      if (!f.deadline) throw invalid
      f.deadline = new Date(f.deadline).toISOString()
    }
  } catch {
    throw invalid
  }
  const parsed = payload.safeParse({ ...copy, revision: 0, restoreOrders: copy.orders })
  if (!parsed.success || !validLinks(copy)) throw invalid
  return data
}
