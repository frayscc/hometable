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
  ExternalLink,
  RefreshCw,
} from 'lucide-react'
import QRCode from 'qrcode'
import { useStore, repository, formatDate, inviteStatus, uid } from '../data/repository'
import type { Feast } from '../types'
import { FoodImage, Modal, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
export default function FeastDetail() {
  const { id } = useParams()
  const { feasts, recipes, orders } = useStore()
  const f = feasts.find((f) => f.id === id)
  const [params] = useSearchParams()
  const [tab, setTab] = useState('friends')
  const [share, setShare] = useState(params.has('share'))
  const [qr, setQr] = useState('')
  const [confirm, setConfirm] = useState('')
  const [extend, setExtend] = useState('')
  const toast = useToast()
  const url = f ? `${window.location.origin}/invite/${f.token}` : ''
  useEffect(() => {
    if (url)
      void QRCode.toDataURL(url, {
        width: 220,
        margin: 2,
        color: { dark: '#353830', light: '#FDFCF8' },
      }).then(setQr)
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
  const patch = async (
    changes: Partial<Pick<Feast, 'finalMenu' | 'status' | 'deadline' | 'token'>>,
  ) => {
    try {
      await repository.patchFeast(f.id, changes)
      return true
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败')
      return false
    }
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
      <div className="detail-toolbar">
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
            邀请朋友
          </button>
        </div>
      </div>
      <section className="feast-detail-hero">
        <FoodImage priority large versions={f.versions} src={f.cover} alt={f.name} />
        <div>
          <span className={`status ${inviteStatus(f) === 'valid' ? '' : 'quiet'}`}>
            {inviteStatus(f) === 'valid'
              ? '开放点菜中'
              : f.status === 'closed'
                ? '邀请已关闭'
                : '点菜已结束'}
          </span>
          <h1>{f.name}</h1>
          <p>{f.welcome}</p>
          <div className="feast-info">
            <span>
              <CalendarDays size={16} />
              {formatDate(f.date, true)}
            </span>
            <span>
              <Users size={16} />
              {feastOrders.length} 位朋友的期待
            </span>
          </div>
        </div>
      </section>
      <div className="invite-strip">
        <span>
          <span className={`status-dot ${inviteStatus(f) !== 'valid' ? 'off' : ''}`} />{' '}
          {inviteStatus(f) === 'valid'
            ? `点菜至 ${formatDate(f.deadline, true)}`
            : '这次邀请暂时不接受点菜'}
        </span>
        <button onClick={() => setShare(true)}>
          管理邀请链接 <ArrowUpRight size={15} />
        </button>
      </div>
      <div className="category-tabs feast-tabs">
        {[
          ['friends', '朋友的点菜单'],
          ['dishes', '按菜品汇总'],
          ['final', '最终家宴菜单'],
        ].map(([k, t]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {t}
            {k === 'friends' && <small>{feastOrders.length}</small>}
          </button>
        ))}
      </div>
      {tab === 'friends' && (
        <div className="friend-orders">
          {feastOrders.map((o) => (
            <article className="friend-order" key={o.id}>
              <div className="friend-heading">
                <span className="avatar">{o.nickname.slice(0, 1)}</span>
                <div>
                  <h3>{o.nickname}</h3>
                  <small>{new Date(o.updatedAt).toLocaleDateString('zh-CN')} 点好了</small>
                </div>
                <span>{o.recipeIds.length} 道菜</span>
              </div>
              <div className="ordered-dishes">
                {o.recipeIds.map((rid) => {
                  const r = recipes.find((r) => r.id === rid)
                  return (
                    <Link key={rid} to={`/recipes/${rid}`}>
                      <FoodImage
                        versions={r?.photos[0]?.versions}
                        src={r?.photos[0]?.url}
                        alt={r?.name || '已移除的菜谱'}
                      />
                      <span>{r?.name || '已移除的菜谱'}</span>
                    </Link>
                  )
                })}
              </div>
              {o.note && (
                <div className="order-note">
                  <span>餐桌小叮嘱</span>
                  <p>{o.note}</p>
                </div>
              )}
            </article>
          ))}
          {!feastOrders.length && (
            <Empty text="邀请已经备好，等朋友来点菜。">
              <button className="btn" onClick={() => setShare(true)}>
                分享邀请
              </button>
            </Empty>
          )}
        </div>
      )}
      {tab === 'dishes' && (
        <>
          <p className="section-note">大家想吃的味道，都在这里。人数是喜好，不是制作份数。</p>
          <div className="summary-list">
            {votes.map(({ r, people }) => (
              <div key={r.id}>
                <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt={r.name} />
                <div>
                  <Link to={`/recipes/${r.id}`}>
                    <h3>{r.name}</h3>
                  </Link>
                  <p>{people.join('、')}</p>
                </div>
                <strong>
                  {people.length} <small>人想吃</small>
                </strong>
                <button
                  className={`btn ${f.finalMenu[r.id] ? 'active' : ''}`}
                  onClick={() => {
                    const nextMenu = { ...f.finalMenu }
                    if (nextMenu[r.id]) delete nextMenu[r.id]
                    else nextMenu[r.id] = 1
                    void patch({ finalMenu: nextMenu })
                  }}
                >
                  {f.finalMenu[r.id] ? (
                    <>
                      <Check size={15} />
                      已加入
                    </>
                  ) : (
                    <>
                      <Plus size={15} />
                      准备做
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
          {!votes.length && <Empty text="还没有朋友点菜，可以先准备最终菜单。" />}
        </>
      )}
      {tab === 'final' && (
        <>
          <div className="section-heading">
            <div>
              <h2>这一桌，我来准备</h2>
              <p>根据朋友的喜好决定最终做什么 · 已自动保存，随时可调整</p>
            </div>
            <button
              className="btn"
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
                <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt={r.name} />
                <div>
                  <Link to={`/recipes/${r.id}`}>
                    <h3>
                      {r.name} <ArrowUpRight size={14} />
                    </h3>
                  </Link>
                  <p>{r.category} · 查看做法</p>
                </div>
                <div className="quantity">
                  <button
                    aria-label={`减少${r.name}份数`}
                    onClick={() => {
                      if (f.finalMenu[r.id] > 1) {
                        void patch({ finalMenu: { ...f.finalMenu, [r.id]: f.finalMenu[r.id] - 1 } })
                      }
                    }}
                  >
                    <Minus size={14} />
                  </button>
                  <span>{f.finalMenu[r.id]} 份</span>
                  <button
                    aria-label={`增加${r.name}份数`}
                    onClick={() =>
                      void patch({ finalMenu: { ...f.finalMenu, [r.id]: f.finalMenu[r.id] + 1 } })
                    }
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <button
                  className="text-link muted"
                  onClick={() => {
                    const nextMenu = { ...f.finalMenu }
                    delete nextMenu[r.id]
                    void patch({ finalMenu: nextMenu })
                  }}
                >
                  移除
                </button>
              </div>
            ))}
          </div>
          <details className="add-final">
            <summary>＋ 从菜谱库再加一道</summary>
            <div>
              {recipes
                .filter((r) => !f.finalMenu[r.id])
                .map((r) => (
                  <button
                    className="btn"
                    key={r.id}
                    onClick={() => void patch({ finalMenu: { ...f.finalMenu, [r.id]: 1 } })}
                  >
                    {r.name} <Plus size={14} />
                  </button>
                ))}
            </div>
          </details>
        </>
      )}
      {share && (
        <Modal title="邀请你，到家里吃饭" onClose={() => setShare(false)}>
          <p className="muted">微信中粘贴链接，或让朋友扫一扫。</p>
          {qr && <img className="qr-code" src={qr} alt="本次家宴邀请二维码" />}
          <div className="share-url">
            <input readOnly value={url} aria-label="邀请链接" onFocus={(e) => e.target.select()} />
            <button aria-label="复制邀请链接" onClick={() => void copy()}>
              <Copy size={18} />
            </button>
          </div>
          <div className="share-actions">
            <button className="btn primary" onClick={() => void copy()}>
              复制链接 · 微信分享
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
          <div className="link-management">
            <span>有效期至 {formatDate(f.deadline, true)}</span>
            <div className="quick-dates">
              {[1, 3, 7].map((n) => (
                <button
                  key={n}
                  onClick={async () => {
                    const base = Math.max(Date.parse(f.deadline) || 0, Date.now())
                    const deadline = new Date(base + n * 86400000).toISOString()
                    if (
                      !(await patch({
                        deadline,
                        ...(f.status === 'ended' ? { status: 'open' } : {}),
                      }))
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
              <button className="text-link" onClick={() => setConfirm('close')}>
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
