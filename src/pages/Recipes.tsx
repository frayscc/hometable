import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, LayoutGrid, List, Heart, SlidersHorizontal } from 'lucide-react'
import { useStore } from '../data/repository'
import { Empty, PageTitle, RecipeCard, FoodImage } from '../components/ui'
export default function Recipes() {
  const { recipes, categories, tags } = useStore()
  const [cat, setCat] = useState('全部')
  const [q, setQ] = useState('')
  const [favorite, setFavorite] = useState(false)
  const [tag, setTag] = useState('')
  const [sort, setSort] = useState('recent')
  const [view, setView] = useState('grid')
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
      <div className="category-tabs">
        {['全部', ...categories].map((c) => (
          <button className={cat === c ? 'active' : ''} onClick={() => setCat(c)} key={c}>
            {c}
            {c === '全部' && <small>{recipes.length}</small>}
          </button>
        ))}
      </div>
      <div className="filter-bar">
        <label className="search">
          <Search size={17} />
          <input
            placeholder="找一道菜，或一种味道…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="filter-actions">
          <button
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
              className={view === 'grid' ? 'active' : ''}
              onClick={() => setView('grid')}
            >
              <LayoutGrid size={17} />
            </button>
            <button
              aria-label="列表视图"
              className={view === 'list' ? 'active' : ''}
              onClick={() => setView('list')}
            >
              <List size={18} />
            </button>
          </div>
        </div>
      </div>
      <div className="result-caption">共 {filtered.length} 道料理</div>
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
        <Empty text="还没找到这道味道">
          <button
            className="btn"
            onClick={() => {
              setQ('')
              setCat('全部')
              setTag('')
              setFavorite(false)
            }}
          >
            清除筛选
          </button>
        </Empty>
      )}
    </>
  )
}
