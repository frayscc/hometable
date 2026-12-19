import { feastPhoto } from '../data/feastPhoto'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ArrowUpRight,
  Plus,
  CalendarDays,
  Clock3,
} from 'lucide-react'
import { useStore, formatDate, inviteStatus } from '../data/repository'
import { FoodImage, RecipeCard } from '../components/ui'
export default function Home() {
  const { recipes, feasts, orders } = useStore()
  const feast = feasts.find((f) => inviteStatus(f) === 'valid')
  const [selected, setSelected] = useState<string>()
  const pictured = recipes.filter((r) => r.photos.length)
  const favorites = pictured.filter((r) => r.favorite)
  const picks = (favorites.length ? favorites : pictured.length ? pictured : recipes).slice(0, 6)
  const current = Math.max(
    0,
    picks.findIndex((r) => r.id === selected),
  )
  const dish = picks[current]
  const url = dish ? `/recipes/${dish.id}` : '/recipes/new'
  const recent = recipes.filter((r) => r !== dish).slice(0, 4)
  return (
    <>
      <section className="feature" aria-label="菜谱精选">
        <Link to={url} className="hero-photo">
          <FoodImage
            priority
            large
            key={dish?.id}
            versions={dish?.photos[0]?.versions}
            src={dish?.photos[0]?.url}
            position={dish?.photos[0]?.position}
            alt={dish?.name || '记录第一道菜'}
          />
        </Link>
        <div className="feature-copy">
          <div className="kicker">{favorites.length ? '私房收藏' : '今日餐桌'}</div>
          <div className="dish-title" aria-live="polite">
            <h1 className={(dish?.name.length ?? 0) > 5 ? 'lengthy' : ''}>
              <Link to={url}>{dish?.name || '我的厨房'}</Link>
            </h1>
            <span aria-hidden="true">家味</span>
          </div>
          {dish?.intro && <p>{dish.intro}</p>}
          <Link className="turn-page" to={url}>
            {dish ? '查看菜谱' : '记一道菜'}
            <ArrowRight size={19} />
          </Link>
          {!dish && import.meta.env.PROD && (
            <Link className="text-link" to="/settings">
              从备份导入
            </Link>
          )}
          {picks.length > 1 && (
            <div className="pager">
              <button
                aria-label="上一道菜"
                onClick={() => setSelected(picks[(current + picks.length - 1) % picks.length].id)}
              >
                <ChevronLeft size={19} />
              </button>
              <button
                aria-label="下一道菜"
                onClick={() => setSelected(picks[(current + 1) % picks.length].id)}
              >
                <ChevronRight size={19} />
              </button>
              <span>0{current + 1}</span>
              <i />
              <span>0{picks.length}</span>
            </div>
          )}
        </div>
      </section>
      {recent.length > 0 && (
        <section className="recent-section">
          <div className="section-heading">
            <h2>最近做了这些</h2>
            <Link to="/recipes">
              全部菜谱 <ArrowRight size={18} />
            </Link>
          </div>
          <div className="recipe-grid home-recipes">
            {recent.map((r) => (
              <RecipeCard recipe={r} key={r.id} />
            ))}
          </div>
        </section>
      )}
      <section className="home-bottom">
        <div className="next-feast">
          <div className="section-heading">
            <h2>下一次相聚</h2>
            <Link to="/feasts">
              我的家宴 <ArrowRight size={16} />
            </Link>
          </div>
          {feast ? (
            <Link to={`/feasts/${feast.id}`} className="feast-preview">
              <FoodImage {...feastPhoto(feast, recipes)} alt={feast.name} />
              <div>
                <span className="status">开放点菜中</span>
                <h3>{feast.name}</h3>
                <p>
                  <CalendarDays size={14} />
                  {formatDate(feast.date, true)}
                </p>
                <span>
                  {orders.filter((o) => o.feastId === feast.id).length} 位朋友已经点好菜{' '}
                  <ArrowUpRight size={15} />
                </span>
              </div>
            </Link>
          ) : (
            <p>留一个晚上，和喜欢的人一起吃饭。</p>
          )}
          <Link to="/feasts/new" className="text-link">
            <Plus size={16} /> 邀朋友来吃饭
          </Link>
        </div>
        <div className="latest-orders">
          <div className="section-heading">
            <h2>朋友想吃</h2>
          </div>
          {!orders.some((o) => o.feastId === feast?.id) && <p>还没有朋友点菜。</p>}
          {orders
            .filter((o) => o.feastId === feast?.id)
            .slice(0, 3)
            .map((o) => (
              <Link to={`/feasts/${o.feastId}`} className="order-line" key={o.id}>
                <span className="avatar">{o.nickname.slice(0, 1)}</span>
                <div>
                  <strong>{o.nickname}</strong>
                  <p>
                    {o.recipeIds
                      .map(
                        (id) =>
                          o.recipeNames?.[id] ??
                          recipes.find((r) => r.id === id)?.name ??
                          '已移除的菜谱',
                      )
                      .join('、')}
                  </p>
                </div>
                <Clock3 size={15} />
              </Link>
            ))}
        </div>
      </section>
    </>
  )
}
