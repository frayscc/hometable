import { NavLink, Outlet, Link, useLocation } from 'react-router-dom'
import {
  BookOpen,
  House,
  CalendarDays,
  Settings,
  Plus,
  ArrowUpRight,
  Search,
  X,
  PanelLeftClose,
} from 'lucide-react'
import { useStore } from '../data/repository'
import { FoodImage } from './ui'
import { useState, useRef } from 'react'
const nav = [
  ['/', '我的厨房', House],
  ['/recipes', '我的菜谱', BookOpen],
  ['/feasts', '我的家宴', CalendarDays],
  ['/settings', '厨房设置', Settings],
] as const
export function Brand() {
  return (
    <span className="wordmark">
      <svg viewBox="0 0 52 48" width="47" fill="currentColor" aria-hidden="true">
        <path
          d="M2 22Q22 25 49 21Q46 34 33 39L34 42Q24 45 16 42L17 39Q6 35 2 22M6 25Q18 30 44 24Q17 28 6 25"
          fillRule="evenodd"
        />
        <path d="M3 20Q19 16 47 19Q26 18 3 20M23 20L49 3L51 6ZM28 20L51 10L52 13ZM13 17C18 11 5 11 16 3C10 11 23 11 13 17M21 15C27 8 16 9 25 0C21 9 31 9 21 15" />
      </svg>
      HomeTable
    </span>
  )
}
function RecipeSearch() {
  const { recipes } = useStore()
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()
  const matches = !open
    ? []
    : recipes.filter(
        (r) =>
          !query ||
          [r.name, r.intro, r.category, ...r.tags, r.ingredients].some((t) =>
            t.toLowerCase().includes(query),
          ),
      )
  return (
    <>
      <button
        className="find-trigger"
        aria-label="搜索菜谱"
        onClick={() => {
          setQ('')
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        <Search size={23} />
      </button>
      <dialog
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            e.currentTarget.close()
          }
        }}
        onClose={() => setOpen(false)}
        ref={dialog}
        className="finder"
        aria-label="搜索菜谱"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close()
        }}
      >
        <div>
          <label>
            <Search />
            <input
              aria-label="搜索菜名、食材或标签"
              autoFocus
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索菜名、食材或标签"
            />
            <button aria-label="关闭搜索" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          </label>
          <div>
            {matches.map((r) => (
              <Link onClick={() => dialog.current?.close()} key={r.id} to={`/recipes/${r.id}`}>
                <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt="" />
                {r.name}
                <ArrowUpRight size={18} />
              </Link>
            ))}
            {!matches.length && <p>没找到这道菜，换个食材试试。</p>}
          </div>
        </div>
      </dialog>
    </>
  )
}
export function Layout() {
  const { host, avatar } = useStore()
  const { pathname } = useLocation()
  return (
    <div className="kitchen">
      <header className="mast">
        <div>
          <Link to="/">
            <Brand />
          </Link>
          <nav>
            {nav.slice(0, 3).map(([url, label]) => (
              <NavLink key={url} to={url} end={url === '/'}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="utilities">
            <RecipeSearch />
            {pathname !== '/recipes/new' && (
              <Link className="btn primary" to="/recipes/new">
                <Plus size={19} />
                记一道菜
              </Link>
            )}
            <Link className="avatar" aria-label="厨房设置" to="/settings">
              {avatar ? <img src={avatar} alt="主人头像" /> : host.slice(0, 1)}
            </Link>
          </div>
        </div>
      </header>
      <main className="journal">
        <Outlet />
      </main>
      <footer className="colophon">
        <span>HomeTable{import.meta.env.DEV && '　·　演示摄影'}</span>
        <DevDock />
      </footer>
      <nav className="pocket">
        {nav.map(([url, label, Icon]) => (
          <NavLink to={url} key={url} end={url === '/'}>
            <Icon size={21} />
            {label.slice(-2)}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
export function DevDock() {
  const [open, setOpen] = useState(false)
  if (!import.meta.env.DEV) return null
  return (
    <div className="dev-dock">
      <button onClick={() => setOpen(!open)} aria-label="原型体验入口">
        <PanelLeftClose size={15} />
        <span>原型体验</span>
      </button>
      {open && (
        <div>
          <strong>开发专用 · 快速体验</strong>
          <Link to="/">主人 · 我的厨房</Link>
          <Link to="/invite/saturday-table">
            好友 · 邀请函 <ArrowUpRight size={13} />
          </Link>
          <Link to="/invite/saturday-table/menu">好友 · 点菜（先填昵称）</Link>
          <Link to="/invite/saturday-table/success?demo=1">好友 · 成功示例</Link>
          <Link to="/invite/expired-table">邀请 · 已过期</Link>
          <Link to="/invite/winter-table">邀请 · 已关闭</Link>
          <Link to="/invite/unknown">邀请 · 不存在</Link>
          <Link to="/feasts/f3">家宴 · 历史记录</Link>
        </div>
      )}
    </div>
  )
}
