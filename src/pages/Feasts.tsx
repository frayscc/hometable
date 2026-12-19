import { feastPhoto } from '../data/feastPhoto'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, ArrowUpRight, CalendarDays, Users } from 'lucide-react'
import { useStore, formatDate, inviteStatus } from '../data/repository'
import { PageTitle, FoodImage, Empty } from '../components/ui'
export default function Feasts() {
  const { feasts, orders, recipes } = useStore()
  const [filter, setFilter] = useState('全部家宴')
  const filtered = feasts.filter(
    (f) =>
      filter === '全部家宴' ||
      (filter === '开放点菜'
        ? inviteStatus(f) === 'valid'
        : filter === '已关闭'
          ? f.status === 'closed'
          : inviteStatus(f) === 'expired'),
  )
  return (
    <>
      <PageTitle title="我的家宴">
        <Link to="/feasts/new" className="btn primary">
          <Plus size={17} />
          邀朋友来吃饭
        </Link>
      </PageTitle>
      <div className="category-tabs host-filters" role="group" aria-label="筛选家宴">
        {['全部家宴', '开放点菜', '已关闭', '往日相聚'].map((t) => (
          <button
            key={t}
            aria-pressed={filter === t}
            className={filter === t ? 'active' : ''}
            onClick={() => setFilter(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="feast-grid">
        {filtered.map((f, index) => (
          <Link className="feast-card" key={f.id} to={`/feasts/${f.id}`}>
            <div className="feast-card-image">
              <FoodImage priority={index === 0} {...feastPhoto(f, recipes)} alt="" />
              <span className={`status ${inviteStatus(f) === 'valid' ? '' : 'quiet'}`}>
                {inviteStatus(f) === 'valid'
                  ? '开放点菜'
                  : f.status === 'closed'
                    ? '邀请已关闭'
                    : '已结束'}
              </span>
            </div>
            <div className="feast-card-copy">
              <span className="eyebrow">
                <CalendarDays size={14} />
                {formatDate(f.date, true)}
              </span>
              <h2>{f.name}</h2>
              <div>
                <span>
                  <Users size={15} />
                  {orders.filter((o) => o.feastId === f.id).length} 人已点菜
                </span>
                <ArrowUpRight size={20} />
              </div>
            </div>
          </Link>
        ))}
      </div>
      {!filtered.length && (
        <Empty text={feasts.length ? '没有符合条件的家宴' : '还没有家宴'}>
          {feasts.length ? (
            <button className="btn" onClick={() => setFilter('全部家宴')}>
              查看全部家宴
            </button>
          ) : (
            <Link to="/feasts/new" className="btn">
              创建一场家宴
            </Link>
          )}
        </Empty>
      )}
    </>
  )
}
