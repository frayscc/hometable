import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import { readRecipeBrowse, saveRecipeBrowse } from '../data/recipeBrowse'
import { Search, LayoutGrid, List, Heart, SlidersHorizontal } from 'lucide-react'
import { useStore } from '../data/repository'
import { Empty, PageTitle, RecipeCard, FoodImage } from '../components/ui'
export default function Recipes() {
  const { recipes, categories, tags } = useStore()
  const [last] = useState(() => readRecipeBrowse(categories, tags))
  const [cat, setCat] = useState(last.cat)
  const [q, setQ] = useState(last.q)
  const [favorite, setFavorite] = useState(last.favorite)
  const [tag, setTag] = useState(last.tag)
  const [sort, setSort] = useState(last.sort)
  const [view, setView] = useState(last.view)
  const tabs = useRef<HTMLDivElement>(null)
  const navigation = useNavigationType()
  const { state, key } = useLocation()

  useLayoutEffect(() => {
    const position = navigation === 'POP' || state?.resumeRecipes ? last.top : 0
    window.scrollTo(0, position)
    const bar = tabs.current
    const active = bar?.querySelector('button.active')
    if (bar && active && bar.scrollWidth > bar.clientWidth) {
      bar.scrollLeft =
        active.getBoundingClientRect().left -
        bar.getBoundingClientRect().left +
        bar.scrollLeft -
        (bar.clientWidth - active.clientWidth) / 2
    }
  }, [last, key, navigation, state])

  useLayoutEffect(() => {
    // Capture scroll while the list is still mounted, before a shorter detail
    // page or a lazy route fallback clamps the document height.
    let top = window.scrollY
    const track = () => {
      top = window.scrollY
    }
    const save = () => saveRecipeBrowse({ cat, q, favorite, tag, sort, view, top })
    save()
    window.addEventListener('scroll', track, { passive: true })
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('scroll', track)
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [cat, q, favorite, tag, sort, view])
  const hasFilters = !!(q || favorite || tag || cat !== '全部')
  function resetFilters() {
    setQ('')
    setCat('全部')
    setTag('')
    setFavorite(false)
    if (tabs.current) tabs.current.scrollLeft = 0
  }
  const query = q.trim().toLowerCase()
  const filtered = recipes
    .filter(
      (r) =>
        (cat === '全部' || r.category === cat) &&
        (!favorite || r.favorite) &&
        (!tag || r.tags.includes(tag)) &&
        (!query ||
          [r.name, r.intro, r.category, ...r.tags, r.ingredients].some((t) =>
            t.toLowerCase().includes(query),
          )),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'zh-CN')
        : b.createdAt.localeCompare(a.createdAt),
    )
  return (
    <>
      <PageTitle title="我的菜谱" />
      <div className="category-tabs" ref={tabs}>
        {['全部', ...categories].map((c) => (
          <button
            aria-pressed={cat === c}
            className={cat === c ? 'active' : ''}
            onClick={() => setCat(c)}
            key={c}
          >
            {c}
            {c === '全部' && <small>{recipes.length}</small>}
          </button>
        ))}
      </div>
      <div className="filter-bar">
        <label className="search">
          <Search size={17} />
          <input
            type="search"
            aria-label="搜索我的菜谱"
            placeholder="找一道菜，或一种味道…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="filter-actions">
          <button
            aria-label="我的收藏"
            aria-pressed={favorite}
            className={`btn subtle ${favorite ? 'active' : ''}`}
            onClick={() => setFavorite(!favorite)}
          >
            <Heart size={16} fill={favorite ? 'currentColor' : 'none'} />
            <span>我的收藏</span>
          </button>
          <label className="select-label">
            <SlidersHorizontal size={15} />
            <select aria-label="标签筛选" value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">全部标签</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <select aria-label="排序" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="recent">最近记录</option>
            <option value="name">菜名排序</option>
          </select>
          <div className="view-toggle">
            <button
              aria-label="网格视图"
              aria-pressed={view === 'grid'}
              className={view === 'grid' ? 'active' : ''}
              onClick={() => setView('grid')}
            >
              <LayoutGrid size={17} />
            </button>
            <button
              aria-label="列表视图"
              aria-pressed={view === 'list'}
              className={view === 'list' ? 'active' : ''}
              onClick={() => setView('list')}
            >
              <List size={18} />
            </button>
          </div>
        </div>
      </div>
      <div className="result-caption">
        <span aria-live="polite">共 {filtered.length} 道料理</span>
        {hasFilters && filtered.length > 0 && (
          <button type="button" onClick={resetFilters}>
            清除筛选
          </button>
        )}
      </div>
      {filtered.length ? (
        view === 'grid' ? (
          <div className="recipe-grid">
            {filtered.map((r) => (
              <RecipeCard key={r.id} recipe={r} />
            ))}
          </div>
        ) : (
          <div className="recipe-list">
            {filtered.map((r) => (
              <Link key={r.id} to={`/recipes/${r.id}`}>
                <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt={r.name} />
                <div>
                  <h3>{r.name}</h3>
                  <p>{r.intro}</p>
                </div>
                <span>{r.category}</span>
                <span>{r.time ? `${r.time} 分钟` : ''}</span>
              </Link>
            ))}
          </div>
        )
      ) : (
        <Empty text={hasFilters ? '还没找到这道味道' : '从第一道拿手菜开始'}>
          {hasFilters ? (
            <button className="btn" onClick={resetFilters}>
              清除筛选
            </button>
          ) : (
            <Link to="/recipes/new" className="btn primary">
              写第一篇手记
            </Link>
          )}
        </Empty>
      )}
    </>
  )
}
