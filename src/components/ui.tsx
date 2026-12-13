import { useToast } from './toast-context'
import { isPlate } from '../data/images'
import { useEffect, useRef, useState } from 'react'
import { ToastContext } from './toast-context'
import type { ReactNode } from 'react'
import { X, Utensils, Heart, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Recipe } from '../types'
import { repository } from '../data/repository'
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 3500)
    return () => clearTimeout(t)
  }, [message])
  return (
    <ToastContext.Provider value={setMessage}>
      {children}
      <div className={`toast ${message ? 'visible' : ''}`} role="status">
        {message}
      </div>
    </ToastContext.Provider>
  )
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    function key(e: KeyboardEvent) {
      const modals = document.querySelectorAll('.modal')
      if (modals[modals.length - 1] !== ref.current) return
      if (e.key === 'Escape') closeRef.current()
      if (e.key === 'Tab') {
        const els = ref.current?.querySelectorAll<HTMLElement>(
          'button,a,input,textarea,select,[tabindex="0"]',
        )
        if (!els?.length) return
        const first = els[0],
          last = els[els.length - 1]
        if (
          e.shiftKey &&
          (document.activeElement === first || document.activeElement === ref.current)
        ) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.body.style.overflow = old
      document.removeEventListener('keydown', key)
      previous?.focus()
    }
  }, [])
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`modal ${wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
export function FoodImage({
  src,
  alt,
  position,
  className = '',
}: {
  src?: string
  alt: string
  position?: string
  className?: string
}) {
  const [failedSrc, setFailedSrc] = useState<string>()
  return src && failedSrc !== src ? (
    <img
      src={src}
      alt={alt}
      className={isPlate(src) ? className + ' plate' : className}
      style={{ objectPosition: position }}
      onError={() => setFailedSrc(src)}
      loading="lazy"
    />
  ) : (
    <div className={`placeholder ${className}`}>
      <Utensils size={30} strokeWidth={1} />
      <span>等一张餐桌上的照片</span>
    </div>
  )
}
export function RecipeCard({
  recipe,
  selectable,
  selected,
  onSelect,
}: {
  recipe: Recipe
  selectable?: boolean
  selected?: boolean
  onSelect?: () => void
}) {
  const toast = useToast()
  const content = (
    <>
      <FoodImage
        src={recipe.photos[0]?.url}
        alt={recipe.name}
        position={recipe.photos[0]?.position}
      />
      <span className="image-corner">
        <ArrowUpRight size={17} />
      </span>
    </>
  )
  return (
    <article className={`recipe-card ${selected ? 'selected' : ''}`}>
      <div className="recipe-image">
        <Link to={`/recipes/${recipe.id}`} aria-label={`查看${recipe.name}`}>
          {content}
        </Link>
        {!selectable && (
          <button
            className={`favorite ${recipe.favorite ? 'active' : ''}`}
            aria-label={`${recipe.favorite ? '取消收藏' : '收藏'}${recipe.name}`}
            onClick={() =>
              repository
                .update((s) => {
                  s.recipes.find((r) => r.id === recipe.id)!.favorite = !recipe.favorite
                })
                ?.catch((e) => toast(e.message))
            }
          >
            <Heart size={17} fill={recipe.favorite ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
      <div className="recipe-caption">
        <div>
          <span className="eyebrow">
            {recipe.category}
            {recipe.time && ' · ' + recipe.time + ' 分钟'}
          </span>
          <h3>
            <Link to={`/recipes/${recipe.id}`}>{recipe.name}</Link>
          </h3>
        </div>
        {selectable && (
          <button
            className={`select-btn ${selected ? 'checked' : ''}`}
            onClick={onSelect}
            aria-label={`${selected ? '取消' : '选择'}${recipe.name}`}
          >
            {selected ? '✓' : '+'}
          </button>
        )}
      </div>
    </article>
  )
}
export function Empty({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Utensils size={32} strokeWidth={1} />
      <h3>{text}</h3>
      {children}
    </div>
  )
}
export function PageTitle({
  title,
  children,
}: {
  eyebrow?: string
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
      </div>
      <div className="title-actions">{children}</div>
    </div>
  )
}
