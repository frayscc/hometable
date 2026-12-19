import type { Framing, Photo, Store, Versions } from '../types'

import { alpha, transparent } from './transparency'
function encode(canvas: HTMLCanvasElement, quality = 0.9) {
  const webp = canvas.toDataURL('image/webp', quality)
  if (webp.startsWith('data:image/webp') || alpha(canvas)) return webp
  return canvas.toDataURL('image/jpeg', quality)
}

function encodeAdaptive(
  canvas: HTMLCanvasElement,
  cap: number,
  startQuality: number,
  minQuality: number,
) {
  let quality = startQuality
  let url = encode(canvas, quality)
  // PNG is lossless; repeating it at a lower quality just blocks the main thread.
  if (url.startsWith('data:image/png')) return url
  while (url.length * 0.75 > cap && quality > minQuality + 0.001) {
    quality = Math.max(minQuality, quality - 0.06)
    url = encode(canvas, quality)
  }
  return url
}

async function sizes(src: string): Promise<Versions> {
  const img = new Image()
  img.src = src
  await img.decode()
  const width = img.naturalWidth
  function scaled(limit: number, cap: number, startQuality: number, minQuality: number) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(limit, width)
    canvas.height = Math.max(1, Math.round((img.naturalHeight * canvas.width) / width))
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return encodeAdaptive(canvas, cap, startQuality, minQuality)
  }
  const thumb = scaled(480, 40000, 0.8, 0.58)
  return {
    width,
    plate: transparent(img),
    thumb,
    standard: width <= 480 ? thumb : scaled(800, 110000, 0.82, 0.6),
  }
}
// Keep the original URL, uncropped source and framing. Commit only after all conversions succeed.
export async function optimizePhotos(store: Store, legacy: boolean) {
  const done = new Map<string, Versions>()
  const pending = new Set<string>()
  for (const item of [...store.recipes.flatMap((r) => r.photos), ...store.feasts]) {
    const src = 'cover' in item ? item.cover : item.url
    if (
      item.versions ||
      !(src.startsWith('data:image/') || (legacy && src.startsWith('/api/media/')))
    )
      continue
    if (!done.has(src)) {
      if (legacy && done.size >= 10) {
        pending.add(src)
        continue
      }
      done.set(src, await sizes(src))
    }
    item.versions = structuredClone(done.get(src)!)
  }
  return { processed: done.size, remaining: pending.size }
}
export async function localPhoto(file: File) {
  return (await prepareImage(file)).url
}

export async function prepareImage(file: File, avatar = false) {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件')
  if (file.size > 20 * 1024 * 1024) throw new Error('单张图片请小于 20MB')
  const source = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = source
    await img.decode()
    if (avatar) {
      const edge = Math.min(img.width, img.height)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = Math.min(edge, 384)
      canvas
        .getContext('2d')!
        .drawImage(
          img,
          (img.width - edge) / 2,
          (img.height - edge) / 2,
          edge,
          edge,
          0,
          0,
          canvas.width,
          canvas.height,
        )
      return { url: encode(canvas), needsCrop: false }
    }
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * scale))
    c.height = Math.max(1, Math.round(img.height * scale))
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, c.width, c.height)
    return {
      url: encodeAdaptive(c, 220000, 0.86, 0.64),
      needsCrop: img.width * 3 !== img.height * 4,
    }
  } finally {
    URL.revokeObjectURL(source)
  }
}

// x and y are fractions of the available travel along each axis.
export function cropRect(width: number, height: number, { x, y, zoom }: Framing) {
  const w = Math.min(width, (height * 4) / 3) / zoom
  const h = (w * 3) / 4
  return {
    left: (width - w) * (width > w ? x : 0.5),
    top: (height - h) * (height > h ? y : 0.5),
    w,
    h,
  }
}

export function renderCrop(photo: Photo, img: HTMLImageElement, framing: Framing): Photo {
  const source = photo.source ?? photo.url
  const { left, top, w, h } = cropRect(img.naturalWidth, img.naturalHeight, framing)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(4, Math.floor(Math.min(w, 1600) / 4) * 4)
  canvas.height = (canvas.width * 3) / 4
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, left, top, w, h, 0, 0, canvas.width, canvas.height)
  return { id: photo.id, source, framing, url: encodeAdaptive(canvas, 220000, 0.86, 0.64) }
}
