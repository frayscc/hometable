import { feastPhoto } from '../data/feastPhoto'
import { connected, request } from '../data/api'
import { useState, useEffect } from 'react'
import { Link, useParams, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ArrowLeft,
  Check,
  Plus,
  Minus,
  Search,
  CalendarDays,
  Pencil,
  X,
  Utensils,
} from 'lucide-react'
import {
  useStore,
  repository,
  inviteStatus,
  uid,
  formatDate,
  refreshInvite,
  acceptReceipt,
} from '../data/repository'
import type { GuestState, Receipt, Recipe } from '../types'
import { FoodImage, Modal, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
import { Brand, DevDock } from '../components/Layout'
export default function Guest() {
  const { token } = useParams()
  const store = useStore()
  const feast = store.feasts.find((f) => f.token === token)
  const location = useLocation()
  const nav = useNavigate()
  const toast = useToast()
  const [nickname, setNickname] = useState(feast ? store.guests[feast.id]?.nickname || '' : '')
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('全部')
  const [detail, setDetail] = useState<Recipe>()
  const [rename, setRename] = useState(false)
  const [, setClock] = useState(() => Date.now())
  const [submitting, setSubmitting] = useState(false)
  const [previewOnly, setPreviewOnly] = useState(false)
  const deadline = feast?.deadline
  useEffect(() => {
    if (!deadline) return
    let timer: number | undefined
    function checkDeadline() {
      window.clearTimeout(timer)
      if (document.hidden) return
      const remaining = Date.parse(deadline!) - Date.now()
      if (remaining > 0)
        timer = window.setTimeout(checkDeadline, Math.min(remaining, 2_147_483_647))
      else setClock(Date.now())
    }
    checkDeadline()
    document.addEventListener('visibilitychange', checkDeadline)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', checkDeadline)
    }
  }, [deadline])
  const g = feast ? store.guests[feast.id] : undefined
  const isWelcome = location.pathname === `/invite/${token}`
  const isConfirm = location.pathname.endsWith('/confirm')
  const isSuccess = location.pathname.endsWith('/success')
  const demo = import.meta.env.DEV && new URLSearchParams(location.search).has('demo')
  const status = inviteStatus(feast)
  useEffect(() => {
    if (feast && status === 'valid' && !isWelcome && !g?.nickname && !demo)
      nav(`/invite/${token}`, { replace: true })
  }, [feast, status, isWelcome, g?.nickname, demo, nav, token])
  const shell = (content: React.ReactNode) => (
    <div className="guest-app">
      <header className="guest-header">
        <Link to={`/invite/${token}`} className="guest-brand">
          <Brand />
        </Link>
        <span>来自 {store.host} 的餐桌邀请</span>
      </header>
      {content}
      <footer className="guest-footer">
        HomeTable <DevDock />
      </footer>
    </div>
  )
  if (!feast || status !== 'valid')
    return shell(
      <div className="expired-page">
        <span className="expired-art">
          <Utensils size={50} strokeWidth={1} />
        </span>
        <span className="eyebrow">期待下一次相聚</span>
        <h1>
          {status === 'missing' ? '这封邀请，暂时找不到了。' : '这次家宴的点菜时间已经结束。'}
        </h1>
        <p>
          {status === 'closed'
            ? '主人已经收起这份菜单。'
            : status === 'missing'
              ? '邀请可能已经更新，或链接不完整。'
              : '餐桌上的心意，已经好好收下了。'}
          <br />
          如需调整，请联系邀请你的朋友。
        </p>
        <div className="small-rule" />
      </div>,
    )
  function updateGuest(patch: Partial<GuestState>) {
    try {
      repository.update((s) => {
        const old = s.guests[feast!.id] || {
          visitorId: uid(),
          nickname: '',
          recipeIds: [],
          note: '',
          submitted: false,
        }
        s.guests[feast!.id] = { ...old, ...patch }
      })
    } catch {
      toast('本地保存失败，请检查浏览器存储空间。')
    }
  }
  async function enter() {
    if (connected && g?.submitted && !rename) {
      nav(`/invite/${token}/success`)
      return
    }
    const name = nickname.trim()
    if (!name || name.length > 20) {
      setError('请填写 1–20 个字的昵称。')
      return
    }
    if (rename && connected && g?.submitted) {
      if (!feast!.allowEdit) {
        setError('主人已收好菜单，这次不支持修改。')
        return
      }
      if (!g.receipt) {
        setError('请重新打开邀请确认点菜单。')
        return
      }
      if (submitting) return
      setSubmitting(true)
      setError('')
      try {
        const { receipt } = await request<{ receipt: Receipt }>(
          'invite/' + encodeURIComponent(feast!.token) + '/orders',
          'POST',
          { rename: true, nickname: name, expectedUpdatedAt: g.receipt.updatedAt },
        )
        if (!acceptReceipt(feast!.token, receipt, true)) return
        setRename(false)
        toast('昵称已更新')
      } catch (e) {
        if (token) void refreshInvite(token).catch(() => {})
        setError(e instanceof Error ? e.message : '昵称更新失败，请重试。')
      } finally {
        setSubmitting(false)
      }
      return
    }
    updateGuest({ nickname: name })
    setError('')
    if (rename) {
      setRename(false)
      const current = repository.get().guests[feast!.id]
      if (!connected && current?.submitted)
        repository.update((s) => {
          const o = s.orders.find(
            (o) => o.feastId === feast!.id && o.visitorId === current.visitorId,
          )
          if (o) o.nickname = name
          const receipt = s.guests[feast!.id].receipt
          if (receipt) receipt.nickname = name
        })
    } else nav(`/invite/${token}/${g?.submitted ? 'success' : 'menu'}`)
  }
  const available = store.recipes.filter((r) => feast.recipeIds.includes(r.id))
  const selected = (g?.recipeIds ?? []).filter((id) => feast.recipeIds.includes(id))
  const selectedRecipes = available.filter((r) => selected.includes(r.id))
  const query = q.trim().toLowerCase()
  const filteredDishes = available.filter(
    (r) =>
      (cat === '全部' || r.category === cat) &&
      (!query || [r.name, r.intro].some((t) => (t || '').toLowerCase().includes(query))),
  )
  const locked = Boolean(g?.submitted && !feast.allowEdit)
  function toggle(id: string) {
    if (submitting || !feast!.recipeIds.includes(id)) return
    if (locked) {
      toast('这次点菜单已收好，如需修改请联系主人。')
      return
    }
    if (!selected.includes(id) && feast!.max && selected.length >= feast!.max) {
      toast(`这次最多选 ${feast!.max} 道菜，把其他胃口留给惊喜吧。`)
      return
    }
    updateGuest({
      recipeIds: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id],
    })
  }
  async function submit() {
    if (submitting) return
    const latest = repository.get()
    const f = latest.feasts.find((f) => f.token === token)
    const current = f ? latest.guests[f.id] : undefined
    if (inviteStatus(f) !== 'valid') {
      setClock(Date.now())
      return
    }
    if (!current?.nickname.trim() || !selectedRecipes.length) {
      setError('请先填写昵称，并至少选一道菜。')
      return
    }
    if (f!.max && selectedRecipes.length > f!.max) {
      setError(`本次最多选择 ${f!.max} 道菜。`)
      return
    }
    if (current.submitted && !f!.allowEdit) {
      setError('主人已收好菜单，这次不支持修改。')
      return
    }
    setSubmitting(true)
    try {
      if (connected) {
        const { receipt } = await request<{ receipt: Receipt }>(
          'invite/' + encodeURIComponent(f!.token) + '/orders',
          'POST',
          {
            nickname: current.nickname,
            recipeIds: selectedRecipes.map((r) => r.id),
            note: current.note,
            expectedUpdatedAt: current.receipt?.updatedAt ?? null,
          },
        )
        if (!acceptReceipt(f!.token, receipt)) return
        nav(`/invite/${token}/success`)
        return
      }
      repository.update((s) => {
        const guest = s.guests[f!.id]
        const old = s.orders.find((o) => o.feastId === f!.id && o.visitorId === guest.visitorId)
        const order = {
          id: old?.id || uid(),
          feastId: f!.id,
          visitorId: guest.visitorId,
          nickname: guest.nickname,
          recipeIds: selectedRecipes.map((r) => r.id),
          recipeNames: Object.fromEntries(selectedRecipes.map((r) => [r.id, r.name])),
          note: guest.note,
          updatedAt: new Date().toISOString(),
        }
        if (old) s.orders[s.orders.indexOf(old)] = order
        else s.orders.push(order)
        guest.submitted = true
        guest.receipt = structuredClone(order)
      })
      nav(`/invite/${token}/success`)
    } catch (e) {
      if (connected && token) void refreshInvite(token).catch(() => {})
      setError(e instanceof Error ? e.message : '提交未保存，请重试。')
    } finally {
      setSubmitting(false)
    }
  }
  if (isWelcome)
    return shell(
      <main className="invitation">
        <div className="invitation-image">
          <FoodImage priority large {...feastPhoto(feast, store.recipes)} alt={feast.name} />
        </div>
        <div className="invitation-copy">
          <h1>{feast.name}</h1>
          <div className="invitation-date">
            <CalendarDays size={17} />
            {formatDate(feast.date, true)}
          </div>
          <p className="welcome-words">{feast.welcome}</p>
          <div className="invite-signature">—— {store.host}</div>
          <label>
            怎么称呼你？
            <input
              aria-label="你的昵称"
              value={connected && g?.submitted ? g.nickname : nickname}
              maxLength={20}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="输入你想让我看到的昵称"
              readOnly={connected && g?.submitted}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void enter()
              }}
            />
          </label>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button className="btn primary invite-start" onClick={() => void enter()}>
            {g?.submitted ? '看看我的点菜单' : '开始点菜'}
            <ArrowRight size={17} />
          </button>
        </div>
      </main>,
    )
  if (isSuccess && (g?.submitted || demo)) {
    const receipt = g?.receipt
    const shown = demo ? available.slice(0, 3).map((r) => r.id) : (receipt?.recipeIds ?? selected)
    const note = receipt?.note ?? g?.note
    return shell(
      <main className="guest-success">
        <span className="success-mark">
          <Check size={30} strokeWidth={1.4} />
        </span>
        <span className="eyebrow">{demo ? '小林' : g?.nickname}，心意收到了</span>
        <h1>点好啦，等你来吃饭。</h1>
        <p>
          想吃的菜已经记下，
          <br />
          下一件事，就是坐在一起好好吃顿饭。
        </p>
        <div className="success-ticket">
          <span className="eyebrow">{feast.name}</span>
          <h3>{formatDate(feast.date, true)}</h3>
          <div>
            {shown.map((id) => (
              <span key={id}>
                {receipt?.recipeNames?.[id] ??
                  available.find((r) => r.id === id)?.name ??
                  '已移除的菜谱'}
              </span>
            ))}
          </div>
          {note && <p>小叮嘱：{note}</p>}
        </div>
        <div className="success-actions">
          {feast.allowEdit && (
            <Link className="btn primary" to={`/invite/${token}/menu`}>
              再调整一下 <Pencil size={15} />
            </Link>
          )}
          <Link className="btn" to={`/invite/${token}/menu`}>
            回菜单看看
          </Link>
        </div>
        {!feast.allowEdit && <p className="muted">如需修改，请直接联系主人。</p>}
      </main>,
    )
  }
  return shell(
    <main className={`guest-menu ${isConfirm ? 'confirm-page' : ''}`}>
      <Link className="text-link" to={`/invite/${token}${isConfirm ? '/menu' : ''}`}>
        <ArrowLeft size={15} />
        {isConfirm ? '再看看菜单' : '回到邀请函'}
      </Link>
      <div className="guest-menu-heading">
        <h1>{isConfirm ? '确认一下，这次想吃的' : feast.name}</h1>
        <p>
          {formatDate(feast.date, true)}
          <span> / </span>
          {g?.nickname}
          <button
            aria-label="修改昵称"
            disabled={submitting || (connected && locked)}
            onClick={() => {
              setNickname(g?.nickname || '')
              setError('')
              setRename(true)
            }}
          >
            <Pencil size={13} />
          </button>
        </p>
      </div>
      {isConfirm ? (
        <div className="confirmation">
          <div className="confirmation-dishes">
            {selectedRecipes.map((r) => (
              <div key={r.id}>
                <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt={r.name} />
                <div>
                  <span className="eyebrow">{r.category}</span>
                  <h3>{r.name}</h3>
                </div>
                <button
                  className="icon-btn"
                  aria-label={`移除${r.name}`}
                  onClick={() => toggle(r.id)}
                >
                  <X size={18} />
                </button>
              </div>
            ))}
            {!selectedRecipes.length && <Empty text="还没有选菜，回去看看吧。" />}
          </div>
          <label>
            有什么想叮嘱我的？
            <textarea
              rows={4}
              maxLength={500}
              placeholder="不吃辣、不吃香菜，或是食材过敏…都可以告诉我。"
              value={g?.note || ''}
              disabled={locked || submitting}
              onChange={(e) => updateGuest({ note: e.target.value })}
            />
          </label>
          <p className="muted">忌口与过敏信息，请一定告诉主人。</p>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button
            className="btn primary full"
            onClick={() => void submit()}
            disabled={submitting || !selectedRecipes.length || locked}
          >
            {submitting ? '正在收好你的菜单…' : '就这些，告诉主人'}
            <ArrowRight size={17} />
          </button>
        </div>
      ) : (
        <>
          <div className="guest-menu-tools">
            <div className="category-tabs">
              {[
                '全部',
                ...store.categories.filter((c) => available.some((r) => r.category === c)),
              ].map((c) => (
                <button key={c} onClick={() => setCat(c)} className={cat === c ? 'active' : ''}>
                  {c}
                </button>
              ))}
            </div>
            <label className="search">
              <Search size={17} />
              <input
                aria-label="搜索菜单"
                placeholder="找一道想吃的菜"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
          </div>
          <p className="guest-selection-note">
            {locked
              ? '主人已经收好你的点菜单。'
              : feast.max
                ? `挑 ${feast.max} 道以内喜欢的，其他的留给惊喜。`
                : '把想吃的都选上吧。'}
          </p>
          <div className="guest-dish-grid">
            {filteredDishes.map((r) => (
              <article key={r.id} className={selected.includes(r.id) ? 'selected' : ''}>
                <button
                  className="guest-dish-photo"
                  onClick={() => setDetail(r)}
                  aria-label={`查看${r.name}`}
                >
                  <FoodImage
                    versions={r.photos[0]?.versions}
                    src={r.photos[0]?.url}
                    alt={r.name}
                    position={r.photos[0]?.position}
                  />
                  {selected.includes(r.id) && (
                    <span className="selection-badge">
                      <Check size={14} />
                      想吃这道
                    </span>
                  )}
                </button>
                <div className="guest-dish-caption">
                  <div>
                    <h3>
                      <button onClick={() => setDetail(r)}>{r.name}</button>
                    </h3>
                  </div>
                  <button
                    className={`select-btn ${selected.includes(r.id) ? 'checked' : ''}`}
                    aria-label={`${selected.includes(r.id) ? '取消' : '选择'}${r.name}`}
                    onClick={() => toggle(r.id)}
                    disabled={locked}
                  >
                    {selected.includes(r.id) ? <Check size={18} /> : <Plus size={19} />}
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!filteredDishes.length && <Empty text="换个关键词，再找找想吃的。" />}
          <div className="guest-bottom-bar">
            <button onClick={() => setPreviewOnly(true)}>
              <span className="selected-count">{selectedRecipes.length}</span>
              <div>
                道想吃的菜
                <small>
                  查看已选 <ArrowRight size={12} />
                </small>
              </div>
            </button>
            <button
              className="btn primary"
              disabled={!selectedRecipes.length || locked}
              onClick={() => nav(`/invite/${token}/confirm`)}
            >
              选好了，下一步 <ArrowRight size={17} />
            </button>
          </div>
        </>
      )}
      {rename && (
        <Modal
          title="怎么称呼你？"
          onClose={() => {
            setRename(false)
            setError('')
          }}
        >
          <label>
            你的昵称
            <input
              value={nickname}
              maxLength={20}
              onChange={(e) => setNickname(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void enter()
              }}
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button className="btn primary" disabled={submitting} onClick={() => void enter()}>
            {submitting ? '正在保存…' : '保存昵称'}
          </button>
        </Modal>
      )}
      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(undefined)}>
          <FoodImage
            large
            priority
            className="guest-detail-photo"
            versions={detail.photos[0]?.versions}
            src={detail.photos[0]?.url}
            alt={detail.name}
          />
          <p>{detail.intro}</p>
          <button
            className="btn primary full"
            onClick={() => {
              toggle(detail.id)
              setDetail(undefined)
            }}
          >
            {selected.includes(detail.id) ? '先不选这道' : '想吃这道菜'}
          </button>
        </Modal>
      )}
      {previewOnly && (
        <Modal
          title={`想吃的 ${selectedRecipes.length} 道菜`}
          onClose={() => setPreviewOnly(false)}
        >
          <div className="selected-list">
            {selectedRecipes.map((r) => (
              <div key={r.id}>
                <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt={r.name} />
                <span>{r.name}</span>
                <button
                  className="icon-btn"
                  aria-label={`取消${r.name}`}
                  onClick={() => toggle(r.id)}
                >
                  <Minus size={17} />
                </button>
              </div>
            ))}
          </div>
          <button
            className="btn primary full"
            disabled={!selectedRecipes.length || locked}
            onClick={() => {
              setPreviewOnly(false)
              nav(`/invite/${token}/confirm`)
            }}
          >
            确认这些菜 <ArrowRight size={16} />
          </button>
        </Modal>
      )}
    </main>,
  )
}
