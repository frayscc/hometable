import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Expand, ZoomIn, ZoomOut } from 'lucide-react'
import { Modal } from './ui'
import type { Photo } from '../types'

type Slide = Pick<Photo, 'url' | 'source'>
type Point = { x: number; y: number }
type Gesture = Point & { id: number; time: number }
const center = { x: 0, y: 0 }

export function ZoomPhoto({
  src,
  name,
  children,
}: {
  src?: string
  name: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  if (!src) return children
  return (
    <>
      <button
        type="button"
        className="zoom-photo"
        aria-label={`查看${name}大图`}
        onClick={() => setOpen(true)}
      >
        {children}
        <span>
          <Expand size={17} />
        </span>
      </button>
      {open &&
        createPortal(
          <PhotoGallery
            title={name}
            photos={[{ url: src }]}
            initial={0}
            onClose={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  )
}

export function PhotoGallery({
  title,
  photos,
  initial,
  onClose,
}: {
  title: string
  photos: Slide[]
  initial: number
  onClose: () => void
}) {
  const [index, setIndex] = useState(initial)
  const [zoom, setZoom] = useState(false)
  const [pan, setPan] = useState(center)
  const [dragging, setDragging] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const gesture = useRef<Gesture | null>(null)
  const lastTap = useRef<Gesture | null>(null)
  const startPan = useRef(center)
  const img = useRef<HTMLImageElement>(null)
  const item = photos[index]
  const count = photos.length

  function reset() {
    setZoom(false)
    setPan(center)
    setDragging(false)
    gesture.current = null
    lastTap.current = null
  }
  function go(delta: number) {
    if (index + delta < 0 || index + delta >= count) return
    reset()
    setFailed(false)
    setRetry(0)
    setIndex(index + delta)
  }
  function limit(point: Point) {
    const image = img.current
    if (!image?.naturalWidth) return center
    const scale = Math.min(
      image.clientWidth / image.naturalWidth,
      image.clientHeight / image.naturalHeight,
    )
    const bound = (n: number, edge: number) =>
      Math.sign(n) * Math.min(Math.abs(n), Math.max(0, edge))
    return {
      x: bound(point.x, (image.naturalWidth * scale * 2 - image.clientWidth) / 2),
      y: bound(point.y, (image.naturalHeight * scale * 2 - image.clientHeight) / 2),
    }
  }
  function toggle(at?: Point) {
    if (zoom) return reset()
    const box = img.current?.parentElement?.getBoundingClientRect()
    if (!box || !img.current?.naturalWidth) return
    setPan(
      at
        ? limit({ x: box.left + box.width / 2 - at.x, y: box.top + box.height / 2 - at.y })
        : center,
    )
    setZoom(true)
  }
  useEffect(() => {
    window.addEventListener('resize', reset)
    return () => window.removeEventListener('resize', reset)
  }, [])
  function press(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) {
      gesture.current = null
      setDragging(false)
      return
    }
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp }
    startPan.current = pan
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current
    if (!zoom || !g || g.id !== e.pointerId) return
    setDragging(true)
    setPan(
      limit({ x: startPan.current.x + e.clientX - g.x, y: startPan.current.y + e.clientY - g.y }),
    )
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    gesture.current = null
    setDragging(false)
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (Math.hypot(dx, dy) < 10 && e.timeStamp - g.time < 320) {
      const previous = lastTap.current
      if (
        previous &&
        g.time - previous.time < 350 &&
        Math.hypot(g.x - previous.x, g.y - previous.y) < 38
      ) {
        lastTap.current = null
        toggle(g)
      } else lastTap.current = g
      return
    }
    lastTap.current = null
    if (zoom) return
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.35) go(dx < 0 ? 1 : -1)
    else if (dy > 75 && dy > Math.abs(dx) * 1.35) onClose()
  }
  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          go(e.key === 'ArrowRight' ? 1 : -1)
        }
      }}
    >
      <div className="gallery">
        <div
          className="gallery-stage"
          data-zoom={zoom}
          data-panning={dragging}
          role="group"
          tabIndex={0}
          aria-label="浏览照片，左右切换，双击缩放，下滑关闭"
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={() => {
            gesture.current = null
            setDragging(false)
          }}
        >
          {failed ? (
            <button
              type="button"
              className="btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setFailed(false)
                setRetry((n) => n + 1)
              }}
            >
              重新加载照片
            </button>
          ) : (
            <img
              ref={img}
              className="lightbox"
              key={index + '-' + retry}
              src={item.source ?? item.url}
              alt={title}
              draggable={false}
              onError={() => {
                reset()
                setFailed(true)
              }}
              style={{ transform: `translate3d(${pan.x}px,${pan.y}px,0) scale(${zoom ? 2 : 1})` }}
            />
          )}
        </div>
        <div className="gallery-controls">
          {count > 1 && (
            <>
              <button
                className="icon-btn"
                type="button"
                disabled={index === 0}
                aria-label="上一张照片"
                onClick={() => go(-1)}
              >
                <ChevronLeft size={21} />
              </button>
              <span aria-live="polite">
                {index + 1} / {count}
              </span>
              <button
                className="icon-btn"
                type="button"
                disabled={index === count - 1}
                aria-label="下一张照片"
                onClick={() => go(1)}
              >
                <ChevronRight size={21} />
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-btn"
            disabled={failed}
            aria-label={zoom ? '还原照片' : '放大照片'}
            onClick={() => toggle()}
          >
            {zoom ? <ZoomOut size={21} /> : <ZoomIn size={21} />}
          </button>
        </div>
      </div>
    </Modal>
  )
}
