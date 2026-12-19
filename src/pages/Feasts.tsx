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
      <PageTitle
        eyebrow="围坐一桌，就是好时光"
        title="我的家宴"
        description="把想念的人，约到餐桌旁。"
      >
        <Link to="/feasts/new" className="btn primary">
          <Plus size={17} />
          邀朋友来吃饭
        </Link>
      </PageTitle>
      <div className="category-tabs">
        {['全部家宴', '开放点菜', '已关闭', '往日相聚'].map((t) => (
          <button key={t} className={filter === t ? 'active' : ''} onClick={() => setFilter(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="feast-grid">
        {filtered.map((f) => (
          <Link className="feast-card" key={f.id} to={`/feasts/${f.id}`}>
            <div className="feast-card-image">
              <FoodImage {...feastPhoto(f, recipes)} alt={f.name} />
              <span className={`status ${inviteStatus(f) === 'valid' ? '' : 'quiet'}`}>
                {inviteStatus(f) === 'valid'
                  ? '开放点菜中'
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
              <p>{f.welcome.split('\n')[0]}</p>
              <div>
                <span>
                  <Users size={15} />
                  {orders.filter((o) => o.feastId === f.id).length} 份朋友的点菜单
                </span>
                <ArrowUpRight size={20} />
              </div>
            </div>
          </Link>
        ))}
      </div>
      {!filtered.length && (
        <Empty text="这一页，还在等下一次相聚">
          <Link to="/feasts/new" className="btn">
            创建一场家宴
          </Link>
        </Empty>
      )}
    </>
  )
}
