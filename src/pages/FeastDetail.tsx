import { feastPhoto } from '../data/feastPhoto'
import { useState, useEffect } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  Copy,
  Link2,
  CalendarDays,
  Users,
  Check,
  Plus,
  Minus,
  Ellipsis,
  Trash2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react'
import QRCode from 'qrcode'
import {
  useStore,
  repository,
  formatDate,
  inviteStatus,
  uid,
  type FeastChange,
} from '../data/repository'
import { FoodImage, Modal, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
import type { Recipe } from '../types'

function DishLink({ recipe, people }: { recipe: Recipe; people?: string[] }) {
  const photo = recipe.photos[0]
  return (
    <Link className="host-dish" to={`/recipes/${recipe.id}`}>
      <FoodImage src={photo?.url} versions={photo?.versions} position={photo?.position} alt="" />
      <div>
        <h3>{recipe.name}</h3>
        {people ? (
          <p>{people.join('、')}</p>
        ) : (
          <p className="host-dish-meta">
            {recipe.category && <span>{recipe.category}</span>}
            <span>
              查看做法 <ArrowUpRight size={15} />
            </span>
          </p>
        )}
      </div>
    </Link>
  )
}

export default function FeastDetail() {
  const { id } = useParams()
  const { feasts, recipes, orders } = useStore()
  const f = feasts.find((f) => f.id === id)
  const [params, setParams] = useSearchParams()
  const view = params.get('tab')
  const tab = view === 'dishes' || view === 'final' ? view : 'friends'
  function setTab(next: string) {
    setParams(next === 'friends' ? {} : { tab: next }, { replace: true })
  }
  const [share, setShare] = useState(params.has('share'))
  const [qr, setQr] = useState<{ url: string; image: string }>()
  const [confirm, setConfirm] = useState('')
  const [extend, setExtend] = useState('')
  const [menuItem, setMenuItem] = useState('')
  const [removing, setRemoving] = useState(false)
  const toast = useToast()
  const open = inviteStatus(f) === 'valid'
  const url = f && open && share ? `${window.location.origin}/invite/${f.token}` : ''
  useEffect(() => {
    if (!url) return
    let active = true
    void QRCode.toDataURL(url, {
      width: 220,
      margin: 2,
      color: { dark: '#353830', light: '#FDFCF8' },
    })
      .then((image) => {
        if (active) setQr({ url, image })
      })
      .catch(() => {
        if (active) setQr(undefined)
      })
    return () => {
      active = false
    }
  }, [url])
  if (!f)
    return (
      <Empty text="这场家宴还没有准备好">
        <Link to="/feasts">返回家宴</Link>
      </Empty>
    )
  const feastOrders = orders.filter((o) => o.feastId === id)
  const votes = recipes
    .map((r) => ({
      r,
      people: feastOrders.filter((o) => o.recipeIds.includes(r.id)).map((o) => o.nickname),
    }))
    .filter((x) => x.people.length)
    .sort((a, b) => b.people.length - a.people.length)
  const finalDishes = recipes.filter((r) => f.finalMenu[r.id])
  const selectedDish = finalDishes.find((r) => r.id === menuItem)
  const patch = async (changes: FeastChange) => {
    try {
      await repository.patchFeast(f.id, changes)
      return true
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败')
      return false
    }
  }
  function adjust(recipeId: string, action: 'remove' | 'add' | 1 | -1) {
    return patch(({ finalMenu }) => {
      const next = { ...finalMenu }
      if (action === 'remove') delete next[recipeId]
      else if (typeof action === 'number') {
        if (next[recipeId]) next[recipeId] = Math.min(10000, Math.max(1, next[recipeId] + action))
      } else next[recipeId] ??= 1
      return { finalMenu: next }
    })
  }
  async function copyFinalMenu() {
    if (!finalDishes.length) return
    const lines = [f!.name, ...finalDishes.map((r) => `${r.name} × ${f!.finalMenu[r.id]} 份`)].join(
      '\n',
    )
    try {
      await navigator.clipboard.writeText(lines)
      toast('最终菜单已复制到剪贴板。')
    } catch {
      toast('复制失败，请手动查看本页菜单。')
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast('邀请链接已复制，微信中粘贴即可分享。')
    } catch {
      toast('请长按或选中下方链接复制。')
    }
  }
  return (
    <>
      <div className="detail-toolbar host-toolbar">
        <Link to="/feasts" className="text-link">
          <ArrowLeft size={16} />
          回到家宴
        </Link>
        <div>
          <Link className="btn" to={`/feasts/${id}/edit`}>
            编辑家宴
          </Link>
          <button className="btn primary" onClick={() => setShare(true)}>
            <Link2 size={16} />
            {open ? '邀请朋友' : '管理邀请'}
          </button>
        </div>
      </div>
      <section className="feast-detail-hero">
        <FoodImage priority large {...feastPhoto(f, recipes)} alt={f.name} />
        <div>
          <div className="host-status">
            <span className={`status ${open ? '' : 'quiet'}`}>
              {open ? '开放点菜' : f.status === 'closed' ? '邀请已关闭' : '点菜已结束'}
            </span>
            {open && (
              <time dateTime={f.deadline}>
                {new Date(f.deadline).toLocaleString('zh-CN', {
                  month: 'long',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                截止
              </time>
            )}
          </div>
          <h1>{f.name}</h1>
          {f.welcome && <p>{f.welcome}</p>}
          <div className="feast-info">
            <span>
              <CalendarDays size={16} />
              {formatDate(f.date, true)}
            </span>
            <span>
              <Users size={16} />
              {feastOrders.length} 人已点菜
            </span>
          </div>
        </div>
      </section>
      <div className="category-tabs feast-tabs" role="group" aria-label="查看点菜情况">
        {[
          ['friends', '朋友的点菜单'],
          ['dishes', '按菜品汇总'],
          ['final', '最终家宴菜单'],
        ].map(([k, t]) => (
          <button
            key={k}
            aria-pressed={tab === k}
            className={tab === k ? 'active' : ''}
            onClick={() => setTab(k)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'friends' && (
        <div className="friend-orders">
          {feastOrders.map((o) => (
            <article className="friend-order" key={o.id}>
              <div className="friend-heading">
                <span className="avatar" aria-hidden="true">
                  {Array.from(o.nickname)[0]}
                </span>
                <div>
                  <h3>{o.nickname}</h3>
                  <small>{formatDate(o.updatedAt, true)}</small>
                </div>
                <span>{o.recipeIds.length} 道菜</span>
              </div>
              <div className="ordered-dishes">
                {o.recipeIds.map((rid) => {
                  const r = recipes.find((r) => r.id === rid)
                  const name = o.recipeNames?.[rid] ?? r?.name ?? '已移除的菜谱'
                  if (!r)
                    return (
                      <span className="retired-dish" key={rid}>
                        {name}
                        <small>菜谱已移除</small>
                      </span>
                    )
                  return (
                    <Link key={rid} to={`/recipes/${rid}`}>
                      <FoodImage
                        versions={r.photos[0]?.versions}
                        src={r.photos[0]?.url}
                        position={r.photos[0]?.position}
                        alt=""
                      />
                      <span>{name}</span>
                    </Link>
                  )
                })}
              </div>
              {o.note && (
                <div className="order-note">
                  <p>{o.note}</p>
                </div>
              )}
            </article>
          ))}
          {!feastOrders.length && (
            <Empty text={open ? '邀请已经备好，等朋友来点菜。' : '还没有收到点菜单'}>
              <button className="btn" onClick={() => setShare(true)}>
                {open ? '分享邀请' : '管理邀请链接'}
              </button>
            </Empty>
          )}
        </div>
      )}
      {tab === 'dishes' && (
        <>
          <div className="summary-list">
            {votes.map(({ r, people }) => (
              <div key={r.id}>
                <DishLink recipe={r} people={people} />
                <div className="host-controls">
                  <strong>
                    {people.length} <small>人想吃</small>
                  </strong>
                  {f.finalMenu[r.id] ? (
                    <button
                      className="btn active"
                      aria-label={`${r.name}已加入，更多操作`}
                      aria-haspopup="dialog"
                      onClick={() => setMenuItem(r.id)}
                    >
                      <Check size={15} />
                      已加入
                    </button>
                  ) : (
                    <button
                      className="btn"
                      aria-label={`准备做${r.name}`}
                      onClick={() => void adjust(r.id, 'add')}
                    >
                      <Plus size={15} />
                      准备做
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!votes.length && (
            <Empty text="还没有朋友点菜">
              <button className="btn" onClick={() => setTab('final')}>
                先准备菜单
              </button>
            </Empty>
          )}
        </>
      )}
      {tab === 'final' && (
        <>
          <div className="host-menu-heading">
            <h2>{finalDishes.length ? `共 ${finalDishes.length} 道菜` : '还没选菜'}</h2>
            <button
              className="text-link"
              disabled={!finalDishes.length}
              onClick={() => void copyFinalMenu()}
            >
              <Copy size={16} />
              复制最终菜单
            </button>
          </div>
          <div className="summary-list">
            {finalDishes.map((r) => (
              <div key={r.id}>
                <DishLink recipe={r} />
                <div className="host-controls">
                  <div className="quantity">
                    <button
                      aria-label={`减少${r.name}份数`}
                      disabled={f.finalMenu[r.id] <= 1}
                      onClick={() => void adjust(r.id, -1)}
                    >
                      <Minus size={16} />
                    </button>
                    <span aria-live="polite">{f.finalMenu[r.id]} 份</span>
                    <button
                      aria-label={`增加${r.name}份数`}
                      disabled={f.finalMenu[r.id] >= 10000}
                      onClick={() => void adjust(r.id, 1)}
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                  <button
                    className="icon-btn"
                    aria-haspopup="dialog"
                    aria-label={`${r.name}更多操作`}
                    onClick={() => setMenuItem(r.id)}
                  >
                    <Ellipsis size={22} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          {recipes.length > finalDishes.length ? (
            <details className="add-final">
              <summary>
                <Plus size={18} />
                从菜谱添加
              </summary>
              <div>
                {recipes
                  .filter((r) => !f.finalMenu[r.id])
                  .map((r) => (
                    <button className="btn" key={r.id} onClick={() => void adjust(r.id, 'add')}>
                      {r.name} <Plus size={14} />
                    </button>
                  ))}
              </div>
            </details>
          ) : (
            !recipes.length && (
              <Link className="text-link" to="/recipes/new">
                <Plus size={18} />
                记一道菜
              </Link>
            )
          )}
        </>
      )}
      {selectedDish && (
        <Modal title={selectedDish.name} onClose={() => setMenuItem('')}>
          <div className="host-menu-actions">
            <Link className="text-link" to={`/recipes/${selectedDish.id}`}>
              <ArrowUpRight size={18} />
              查看做法
            </Link>
            <button
              className="text-link"
              disabled={removing}
              onClick={async () => {
                setRemoving(true)
                const saved = await adjust(selectedDish.id, 'remove')
                setRemoving(false)
                if (saved) {
                  setMenuItem('')
                  toast('已从最终菜单移除')
                }
              }}
            >
              <Trash2 size={17} />
              移出最终菜单
            </button>
          </div>
        </Modal>
      )}
      {share && (
        <Modal
          title={open ? '邀请你，到家里吃饭' : '管理邀请'}
          onClose={() => {
            setShare(false)
            if (params.has('share')) setTab(tab)
          }}
        >
          {open ? (
            <>
              {qr?.url === url && (
                <img className="qr-code" src={qr.image} alt="本次家宴邀请二维码" />
              )}
              <div className="share-url">
                <input
                  readOnly
                  value={url}
                  aria-label="邀请链接"
                  onFocus={(e) => e.target.select()}
                />
                <button aria-label="复制邀请链接" onClick={() => void copy()}>
                  <Copy size={18} />
                </button>
              </div>
              <div className="share-actions">
                <button className="btn primary" onClick={() => void copy()}>
                  复制链接
                </button>
                <Link className="btn" to={`/invite/${f.token}`}>
                  <ExternalLink size={15} />
                  预览好友端
                </Link>
              </div>
              <p className="prototype-note">
                {import.meta.env.DEV
                  ? '原型链接只在保存此数据的同一浏览器中可用。'
                  : ['localhost', '127.0.0.1'].includes(location.hostname)
                    ? '当前是本机链接，请在这台电脑的其他浏览器中打开。'
                    : '持有链接的朋友均可点菜，请只分享给受邀人。'}
              </p>
            </>
          ) : (
            <p className="muted">
              {f.status === 'closed'
                ? '邀请已关闭，重新开放后朋友可以继续点菜。'
                : '点菜已结束，延长截止时间即可重新开放。'}
            </p>
          )}
          <div className="link-management">
            <span>点菜截止时间　{formatDate(f.deadline, true)}</span>
            <div className="quick-dates">
              {[1, 3, 7].map((n) => (
                <button
                  key={n}
                  onClick={async () => {
                    if (
                      !(await patch((current) => ({
                        deadline: new Date(
                          Math.max(Date.parse(current.deadline), Date.now()) + n * 86400000,
                        ).toISOString(),
                        ...(current.status === 'ended' ? { status: 'open' as const } : {}),
                      })))
                    )
                      return
                    toast(`有效期已延长 ${n} 天`)
                  }}
                >
                  延长 {n} 天
                </button>
              ))}
            </div>
            <label>
              自定义截止时间
              <input
                type="datetime-local"
                value={extend}
                onChange={(e) => setExtend(e.target.value)}
              />
            </label>
            <button
              className="text-link"
              onClick={async () => {
                if (!extend || new Date(extend).getTime() <= Date.now()) {
                  toast('请选择未来的时间')
                  return
                }
                if (
                  !(await patch({
                    deadline: new Date(extend).toISOString(),
                    ...(f.status === 'ended' ? { status: 'open' } : {}),
                  }))
                )
                  return
                toast('截止时间已更新')
              }}
            >
              保存有效期
            </button>
            <div className="management-buttons">
              <button className="text-link" onClick={() => setConfirm('regenerate')}>
                <RefreshCw size={14} />
                重新生成链接
              </button>
              <button
                className="text-link"
                onClick={() => {
                  if (f.status === 'closed' && Date.parse(f.deadline) <= Date.now()) {
                    toast('请先延长截止时间')
                    return
                  }
                  setConfirm('close')
                }}
              >
                {f.status === 'closed' ? '重新开放邀请' : '关闭邀请链接'}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal
          title={
            confirm === 'regenerate'
              ? '重新准备一份邀请？'
              : f.status === 'closed'
                ? '重新开放这次邀请？'
                : '结束这次点菜？'
          }
          onClose={() => setConfirm('')}
        >
          <p>
            {confirm === 'regenerate'
              ? '旧链接将立即失效，已经收到的点菜单会保留。'
              : '已收到的点菜单会保留，朋友的访问权限会随链接状态更新。'}
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirm('')}>
              取消
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                if (
                  !(await patch(
                    confirm === 'regenerate'
                      ? { token: uid() }
                      : { status: f.status === 'closed' ? 'open' : 'closed' },
                  ))
                )
                  return
                setConfirm('')
                toast('邀请状态已更新')
              }}
            >
              确认
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
