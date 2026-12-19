import { useEffect, useRef, useState } from 'react'
import { Utensils } from 'lucide-react'
import type { Versions } from '../types'
import { transparent } from '../data/transparency'

type Props = {
  src?: string
  alt: string
  position?: string
  className?: string
  versions?: Versions
  priority?: boolean
  large?: boolean
  onUnavailable?: () => void
}
const pending = new Set<() => void>()
let active = 0
function connection() {
  return (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection
}
function pump() {
  const link = connection()
  const limit = link?.saveData || /2g|3g/.test(link?.effectiveType ?? '') ? 3 : 8
  while (active < limit && pending.size) {
    const start = pending.values().next().value!
    pending.delete(start)
    start()
  }
}
export function FoodImage(props: Props) {
  return (
    <Picture
      key={
        String(props.src) +
        '-' +
        String(props.priority) +
        '-' +
        String(!!props.versions) +
        '-' +
        String(!!props.large)
      }
      {...props}
    />
  )
}
function Picture({
  src,
  alt,
  position,
  className = '',
  versions,
  priority = false,
  large = false,
  onUnavailable,
}: Props) {
  const ref = useRef<HTMLImageElement>(null)
  const queued = !priority && (!!versions || !!src?.startsWith('/api/media/'))
  const [ready, setReady] = useState(!queued)
  const [retry, setRetry] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [legacy, setLegacy] = useState(false)
  const finish = useRef(() => {})
  useEffect(() => {
    if (!queued || !src || !ref.current) return
    const start = () => {
      active++
      let running = true
      const timer = setTimeout(() => finish.current(), 15000)
      finish.current = () => {
        if (running) {
          running = false
          clearTimeout(timer)
          active--
          pump()
        }
      }
      setReady(true)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect()
          pending.add(start)
          pump()
        }
      },
      { rootMargin: '300px' },
    )
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      pending.delete(start)
      finish.current()
    }
  }, [queued, src])
  if (!src || retry === 2)
    return (
      <div className={'placeholder ' + className}>
        <Utensils size={30} strokeWidth={1} />
        <span>{src ? '照片暂时无法加载' : '等一张餐桌上的照片'}</span>
      </div>
    )
  const v = versions
  const link = connection()
  const reduced = link?.saveData || link?.effectiveType?.includes('2g')
  const candidates =
    v && !reduced
      ? large
        ? [
            v.thumb + ' ' + Math.min(v.width, 480) + 'w',
            ...(v.width > 480 ? [v.standard + ' ' + Math.min(v.width, 800) + 'w'] : []),
          ].join(', ')
        : v.thumb + ' ' + Math.min(v.width, 480) + 'w'
      : undefined
  return (
    <img
      ref={ref}
      key={retry}
      alt={ready ? alt : ''}
      data-photo={loaded ? 'visible' : 'waiting'}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      className={className + ((v?.plate ?? legacy) ? ' plate' : '')}
      style={{ objectPosition: position, visibility: ready ? 'visible' : 'hidden' }}
      sizes={
        v
          ? large
            ? '(max-width: 760px) 92vw, 650px'
            : '(max-width: 760px) 43vw, 300px'
          : undefined
      }
      srcSet={ready && !retry ? candidates : undefined}
      src={
        ready ? (retry || !large || reduced ? (v?.thumb ?? src) : (v?.standard ?? src)) : undefined
      }
      onLoad={(e) => {
        finish.current()
        setLoaded(true)
        if (!v && !src.startsWith('/demo/')) setLegacy(transparent(e.currentTarget))
      }}
      onError={() => {
        finish.current()
        if (retry === 1) onUnavailable?.()
        setRetry((n) => Math.min(n + 1, 2))
      }}
    />
  )
}
