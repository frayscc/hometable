import { createPortal } from 'react-dom'
import { useToast } from './toast-context'
import { FoodImage } from './FoodImage'
export { FoodImage }
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ToastContext } from './toast-context'
import type { ReactNode } from 'react'
import { X, Heart, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Recipe } from '../types'
import { repository } from '../data/repository'
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  const [layer, setLayer] = useState<Element>(document.body)
  // Toasts must stay above the topmost native dialog, including confirmations
  // that open or close while the notification is visible.
  useLayoutEffect(() => {
    if (!message) return
    const update = () =>
      setLayer([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body)
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [message])
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 3500)
    return () => clearTimeout(t)
  }, [message])
  return (
    <ToastContext.Provider value={setMessage}>
      {children}
      {createPortal(
        <div className={`toast ${message ? 'visible' : ''}`} role="status">
          {message}
        </div>,
        message ? layer : document.body,
      )}
    </ToastContext.Provider>
  )
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
  onKeyDown,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
  onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useRef(false)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onKeyDown={onKeyDown}
      aria-label={title}
      className="overlay"
      onCancel={(e) => {
        // A gallery opened through a portal may have a parent recipe dialog.
        e.stopPropagation()
        e.preventDefault()
        onClose()
      }}
      onPointerDown={(e) => {
        backdrop.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (backdrop.current && e.target === e.currentTarget) onClose()
      }}
    >
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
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
        versions={recipe.photos[0]?.versions}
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
            aria-pressed={recipe.favorite}
            aria-label={`${recipe.favorite ? '取消收藏' : '收藏'}${recipe.name}`}
            onClick={() =>
              repository
                .toggleFavorite(recipe.id, !recipe.favorite)
                .catch((e) => toast(e instanceof Error ? e.message : '操作失败'))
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
      <svg
        className="empty-bowl"
        width="88"
        height="60"
        viewBox="0 0 88 60"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M8 28q26 3 70 0M12 29q4 17 24 21l1 4q8 2 15 0l1-4q17-4 22-21M35 50q8 2 19 0M22 36q2 4 8 6M41 26 78 7M51 26l30-12" />
        <path d="M30 20c5-5-5-7 2-14M21 22c4-3-3-6 1-10" opacity=".65" />
      </svg>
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
