import { useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, Move } from 'lucide-react'
import type { Photo, Framing } from '../types'
import { transparent } from '../data/transparency'
import { cropRect, renderCrop } from '../data/images'
import { Modal } from './ui'

const centered = { x: 0.5, y: 0.5, zoom: 1 }

const bound = (n: number) => Math.min(1, Math.max(0, n))
type Point = { x: number; y: number }
export function PhotoCrop({
  photo,
  onCancel,
  onApply,
  remaining,
}: {
  photo: Photo
  onCancel: () => void
  onApply: (p: Photo) => void
  remaining: number
}) {
  const image = useRef<HTMLImageElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [failed, setFailed] = useState(false)
  const [frame, setFrame] = useState<Framing>(
    photo.framing ?? { ...centered, y: parseFloat(photo.position?.split(' ')[1] || '50') / 100 },
  )
  const [plate, setPlate] = useState(photo.versions?.plate ?? false)
  const ratio = size.w && size.h ? (size.w * 3) / (size.h * 4) : 1
  const minimum = plate ? Math.min(ratio, 1 / ratio) : 1
  const limitZoom = (n: number) => Math.min(4, Math.max(minimum, n))
  const rect = cropRect(size.w, size.h, frame)
  const zoom = (value: number) => setFrame((f) => ({ ...f, zoom: limitZoom(value) }))
  function pan(dx: number, dy: number) {
    setFrame((f) => ({
      ...f,
      x: size.w > rect.w + 0.001 ? bound(f.x - (dx * rect.w) / (size.w - rect.w)) : 0.5,
      y: size.h > rect.h + 0.001 ? bound(f.y - (dy * rect.h) / (size.h - rect.h)) : 0.5,
    }))
  }
  const release = (id: number) => pointers.current.delete(id)
  return (
    <Modal title="调整取景" onClose={onCancel}>
      <div className="crop-workbench">
        <div
          className={plate ? 'crop-window paper' : 'crop-window'}
          tabIndex={0}
          role="group"
          aria-label="拖动图片或使用方向键调整取景"
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.1 : 0.02
            if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
            e.preventDefault()
            pan(
              e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
              e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
            )
          }}
          onPointerDown={(e) => {
            if (!size.w) return
            e.currentTarget.setPointerCapture(e.pointerId)
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          }}
          onPointerMove={(e) => {
            const prev = pointers.current.get(e.pointerId)
            if (!prev) return
            const other = [...pointers.current.values()].find((p) => p !== prev)
            if (other) {
              const before = Math.hypot(prev.x - other.x, prev.y - other.y)
              if (before > 2) {
                const factor = Math.hypot(e.clientX - other.x, e.clientY - other.y) / before
                setFrame((f) => ({ ...f, zoom: limitZoom(f.zoom * factor) }))
              }
            } else
              pan(
                (e.clientX - prev.x) / e.currentTarget.clientWidth,
                (e.clientY - prev.y) / e.currentTarget.clientHeight,
              )
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          }}
          onLostPointerCapture={(e) => release(e.pointerId)}
          onPointerUp={(e) => release(e.pointerId)}
          onPointerCancel={(e) => release(e.pointerId)}
        >
          <img
            ref={image}
            draggable={false}
            src={photo.source ?? photo.url}
            alt="取景预览"
            onLoad={({ currentTarget: i }) => {
              const w = i.naturalWidth,
                h = i.naturalHeight
              const hasAlpha = transparent(i)
              setPlate(hasAlpha)
              setSize({ w, h })
              if (hasAlpha && !photo.framing)
                setFrame({ ...centered, zoom: Math.min((w * 3) / (h * 4), (h * 4) / (w * 3)) })
            }}
            onError={() => setFailed(true)}
            style={
              size.w
                ? {
                    width: (size.w / rect.w) * 100 + '%',
                    height: (size.h / rect.h) * 100 + '%',
                    left: (-rect.left / rect.w) * 100 + '%',
                    top: (-rect.top / rect.h) * 100 + '%',
                  }
                : { visibility: 'hidden' }
            }
          />
          {failed ? <p role="alert">无法读取照片，请重新选择。</p> : <span>4 : 3</span>}
        </div>
        <div className="crop-hint">
          <Move size={16} />
          拖动照片调整构图
          <button type="button" onClick={() => setFrame({ ...centered, zoom: minimum })}>
            <RotateCcw size={16} />
            重置
          </button>
        </div>
        <div className="scale-row">
          <button type="button" aria-label="缩小" onClick={() => zoom(frame.zoom - 0.1)}>
            <Minus size={18} />
          </button>
          <input
            type="range"
            min={minimum}
            max="4"
            step=".01"
            value={frame.zoom}
            aria-label="缩放照片"
            onChange={(e) => zoom(Number(e.target.value))}
          />
          <button type="button" aria-label="放大" onClick={() => zoom(frame.zoom + 0.1)}>
            <Plus size={18} />
          </button>
          <output>{Math.round(frame.zoom * 100)}%</output>
        </div>
        <div className="crop-actions">
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!size.w}
            onClick={() => onApply(renderCrop(photo, image.current!, frame))}
          >
            {remaining > 0 ? '保存并继续' : '保存取景'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
