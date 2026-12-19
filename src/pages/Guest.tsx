import { ZoomPhoto } from '../components/PhotoGallery'
import { feastPhoto } from '../data/feastPhoto'
import { connected, request } from '../data/api'
import { useState, useEffect } from 'react'
import { Link, Navigate, useParams, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ArrowLeft,
  ArrowRightLeft,
  Check,
  Plus,
  Minus,
  Search,
  CalendarDays,
  Clock3,
  ChevronUp,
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
import type { GuestState, Receipt } from '../types'
import { FoodImage, Modal, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
import { Brand, DevDock } from '../components/Layout'

function cutoff(value: string) {
  return new Date(value).toLocaleString('zh-CN', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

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
  const [detailId, setDetailId] = useState('')
  const [swapId, setSwapId] = useState('')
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
      return true
    } catch {
      toast('本地保存失败，请检查浏览器存储空间。')
      return false
    }
  }
  async function enter() {
    if (g?.submitted && !rename) {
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
    if (!updateGuest({ nickname: name })) return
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
  const recipes = new Map(store.recipes.map((r) => [r.id, r]))
  const available = feast.recipeIds.flatMap((id) => recipes.get(id) ?? [])
  const offered = new Map(available.map((r) => [r.id, r]))
  const selected = (g?.recipeIds ?? []).filter((id) => offered.has(id))
  const selectedRecipes = selected.map((id) => offered.get(id)!)
  const detail = offered.get(detailId)
  const full = feast.max > 0 && selected.length === feast.max
  const over = feast.max > 0 && selected.length > feast.max
  const locked = Boolean(g?.submitted && !feast.allowEdit)
  const swap = full && !locked && !selected.includes(swapId) ? offered.get(swapId) : undefined
  const categories = [
    '全部',
    ...store.categories.filter((c) => available.some((r) => r.category === c)),
  ]
  const category = categories.includes(cat) ? cat : '全部'
  const query = q.trim().toLowerCase()
  const filteredDishes = available.filter(
    (r) =>
      (category === '全部' || r.category === category) &&
      (!query || [r.name, r.intro].some((t) => (t || '').toLowerCase().includes(query))),
  )
  function toggle(id: string) {
    if (submitting || !feast!.recipeIds.includes(id)) return
    if (locked) {
      toast('这次点菜单已收好，如需修改请联系主人。')
      return
    }
    if (!selected.includes(id)) {
      if (over) return setPreviewOnly(true)
      if (full) {
        toast('')
        return setSwapId(id)
      }
    }
    setError('')
    return updateGuest({
      recipeIds: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id],
    })
  }
  function confirmSelection() {
    toast('')
    setPreviewOnly(false)
    setError('')
    nav(`/invite/${token}/confirm`)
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
        nav(`/invite/${token}/success`, { replace: true })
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
      nav(`/invite/${token}/success`, { replace: true })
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
            <CalendarDays aria-hidden size={17} />
            <span>开饭时间</span>
            <time dateTime={feast.date || undefined}>{formatDate(feast.date, true)}</time>
            <Clock3 aria-hidden size={17} />
            <span>点菜截止</span>
            <time dateTime={deadline}>{cutoff(feast.deadline)}</time>
          </div>
          <p className="welcome-words">{feast.welcome}</p>
          <div className="invite-signature">—— {store.host}</div>
          <label>
            {g?.submitted ? '你的昵称' : '怎么称呼你？'}
            <input
              aria-label="你的昵称"
              value={g?.submitted ? g.nickname : nickname}
              maxLength={20}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="输入昵称"
              readOnly={g?.submitted}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void enter()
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
        <section className="success-ticket">
          <p className="receipt-greeting">{demo ? '小林' : receipt?.nickname || g?.nickname}，</p>
          <h1 aria-label="点好啦，等你来吃饭。">
            <span>点好啦，</span>
            <span>等你来吃饭。</span>
          </h1>
          <h2>{feast.name}</h2>
          <time dateTime={feast.date || undefined}>{formatDate(feast.date, true)}</time>
          <ul aria-label="已提交的菜品">
            {shown.map((id) => (
              <li key={id}>
                {receipt?.recipeNames?.[id] ?? offered.get(id)?.name ?? '已移除的菜谱'}
              </li>
            ))}
          </ul>
          {note && <p className="receipt-note">小叮嘱：{note}</p>}
          <div className="receipt-signature">
            {store.host}
            <span aria-hidden>收悉</span>
          </div>
        </section>
        <div className="success-actions">
          <Link className="text-link" to={`/invite/${token}/menu`}>
            {feast.allowEdit ? (
              <>
                再调整一下 <Pencil size={15} />
              </>
            ) : (
              <>
                回菜单看看 <ArrowRight size={16} />
              </>
            )}
          </Link>
        </div>
        <p className="muted">
          {feast.allowEdit ? cutoff(feast.deadline) + ' 前可修改' : '如需修改，请直接联系主人。'}
        </p>
      </main>,
    )
  }
  if (isConfirm && locked) return <Navigate replace to={`/invite/${token}/success`} />
  return shell(
    <main className={`guest-menu ${isConfirm ? 'confirm-page' : ''}`}>
      <Link className="text-link" to={`/invite/${token}${isConfirm ? '/menu' : ''}`}>
        <ArrowLeft size={15} />
        {isConfirm ? '再看看菜单' : '回到邀请函'}
      </Link>
      <div className="guest-menu-heading">
        <h1>{isConfirm ? '确认点菜单' : feast.name}</h1>
        <p>
          {isConfirm || locked ? (
            <time dateTime={feast.date || undefined}>{formatDate(feast.date, true)}</time>
          ) : (
            <time dateTime={deadline}>{cutoff(feast.deadline)} 截止点菜</time>
          )}
          <span className="guest-name">
            {g?.nickname}
            {!locked && (
              <button
                aria-label="修改昵称"
                disabled={submitting}
                onClick={() => {
                  setNickname(g?.nickname || '')
                  setError('')
                  setRename(true)
                }}
              >
                <Pencil size={16} />
              </button>
            )}
          </span>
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
            {!selectedRecipes.length && (
              <Empty text="还没有选菜。">
                <Link className="btn" to={`/invite/${token}/menu`}>
                  返回选菜
                </Link>
              </Empty>
            )}
          </div>
          <label>
            忌口与叮嘱（选填）
            <textarea
              rows={3}
              maxLength={500}
              placeholder="不吃辣、不吃香菜，或是食材过敏…都可以告诉我。"
              value={g?.note || ''}
              disabled={locked || submitting}
              onChange={(e) => updateGuest({ note: e.target.value })}
            />
          </label>
          {over && (
            <p className="form-error" role="alert">
              这次最多选 {feast.max} 道，请再移除 {selected.length - feast.max} 道。
            </p>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button
            className="btn primary full"
            onClick={() => void submit()}
            disabled={submitting || !selectedRecipes.length || over}
          >
            {submitting ? '正在收好你的菜单…' : '就这些，告诉主人'}
            <ArrowRight size={17} />
          </button>
        </div>
      ) : (
        <>
          <div className="guest-menu-tools">
            <div className="category-tabs">
              {categories.map((c) => (
                <button
                  key={c}
                  onClick={() => setCat(c)}
                  aria-pressed={category === c}
                  className={category === c ? 'active' : ''}
                >
                  {c}
                </button>
              ))}
            </div>
            <label className="search">
              <Search size={17} />
              <input
                type="search"
                aria-label="搜索菜单"
                placeholder="找一道想吃的菜"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
          </div>
          {locked && <p className="guest-selection-note">已提交，如需修改请联系主人。</p>}
          <div className="guest-dish-grid">
            {filteredDishes.map((r) => (
              <article key={r.id} className={selected.includes(r.id) ? 'selected' : ''}>
                <button
                  className="guest-dish-photo"
                  onClick={() => setDetailId(r.id)}
                  aria-label={`查看${r.name}`}
                >
                  <FoodImage
                    versions={r.photos[0]?.versions}
                    src={r.photos[0]?.url}
                    alt={r.name}
                    position={r.photos[0]?.position}
                  />
                  {locked && selected.includes(r.id) && (
                    <span className="selection-badge">
                      <Check size={14} />
                      已点
                    </span>
                  )}
                </button>
                <div className="guest-dish-caption">
                  <div>
                    <h3>
                      <button onClick={() => setDetailId(r.id)}>{r.name}</button>
                    </h3>
                  </div>
                  {!locked && (
                    <button
                      className={`select-btn ${selected.includes(r.id) ? 'checked' : ''}`}
                      aria-label={`${selected.includes(r.id) ? '取消' : '选择'}${r.name}`}
                      onClick={() => toggle(r.id)}
                      aria-pressed={selected.includes(r.id)}
                      aria-haspopup={full && !selected.includes(r.id) ? 'dialog' : undefined}
                    >
                      {selected.includes(r.id) ? (
                        <Check size={20} />
                      ) : full ? (
                        <ArrowRightLeft size={18} />
                      ) : (
                        <Plus size={21} />
                      )}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          {!filteredDishes.length && (
            <Empty text={available.length ? '没有找到这道菜。' : '主人还在准备菜单。'}>
              {!!available.length && (
                <button
                  className="btn"
                  onClick={() => {
                    setQ('')
                    setCat('全部')
                  }}
                >
                  看全部菜品
                </button>
              )}
            </Empty>
          )}
          <div className="guest-bottom-bar">
            {locked ? (
              <Link className="btn primary full" to={`/invite/${token}/success`}>
                查看我的点单 <ArrowRight size={17} />
              </Link>
            ) : (
              <>
                <button
                  className="guest-summary"
                  aria-haspopup="dialog"
                  disabled={!selected.length}
                  onClick={() => {
                    toast('')
                    setPreviewOnly(true)
                  }}
                >
                  <span aria-live="polite" aria-atomic="true">
                    已选 <span className="selected-count">{selected.length}</span>
                    {feast.max > 0 && <> / {feast.max}</>} 道
                  </span>
                  <ChevronUp size={16} aria-hidden />
                </button>
                {over ? (
                  <button className="btn primary" onClick={() => setPreviewOnly(true)}>
                    再减 {selected.length - feast.max} 道
                  </button>
                ) : (
                  <button
                    className="btn primary"
                    disabled={!selected.length}
                    onClick={confirmSelection}
                  >
                    选好了，下一步 <ArrowRight size={17} />
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
      {rename && !locked && (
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
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void enter()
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
        <Modal title={detail.name} onClose={() => setDetailId('')}>
          <ZoomPhoto src={detail.photos[0]?.url} name={detail.name}>
            <FoodImage
              large
              priority
              className="guest-detail-photo"
              versions={detail.photos[0]?.versions}
              src={detail.photos[0]?.url}
              position={detail.photos[0]?.position}
              alt={detail.name}
            />
          </ZoomPhoto>
          {detail.intro && <p>{detail.intro}</p>}
          {!locked && (
            <button
              className="btn primary full"
              onClick={() => {
                toggle(detail.id)
                setDetailId('')
              }}
            >
              {selected.includes(detail.id)
                ? '先不选这道'
                : full
                  ? '已选满，换成这道'
                  : over
                    ? '调整已选'
                    : '想吃这道菜'}
            </button>
          )}
        </Modal>
      )}
      {(previewOnly || swap) && !locked && (
        <Modal
          title={swap ? '换掉哪一道？' : `已选 ${selected.length} 道菜`}
          onClose={() => {
            setPreviewOnly(false)
            setSwapId('')
          }}
        >
          {swap && (
            <p className="guest-swap-note">
              已选满 {feast.max} 道，点一道换成「{swap.name}」。
            </p>
          )}
          {over && (
            <p className="guest-swap-note">
              这次最多选 {feast.max} 道，请再移除 {selected.length - feast.max} 道。
            </p>
          )}
          <div className="selected-list">
            {selectedRecipes.map((r) => (
              <div key={r.id}>
                <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt={r.name} />
                <span>{r.name}</span>
                {swap ? (
                  <button
                    className="swap-dish"
                    aria-label={`用${swap.name}换掉${r.name}`}
                    onClick={() => {
                      const recipeIds = selected.map((id) => (id === r.id ? swap.id : id))
                      if (!updateGuest({ recipeIds })) return
                      setSwapId('')
                      toast(`已换成${swap.name}`)
                    }}
                  >
                    <ArrowRightLeft size={17} />
                    换掉
                  </button>
                ) : (
                  <button
                    className="icon-btn"
                    aria-label={`取消${r.name}`}
                    onClick={() => {
                      if (toggle(r.id) && selected.length === 1) setPreviewOnly(false)
                    }}
                  >
                    <Minus size={17} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {previewOnly && (
            <button
              className="btn primary full"
              disabled={!selected.length || over}
              onClick={confirmSelection}
            >
              确认这些菜 <ArrowRight size={16} />
            </button>
          )}
        </Modal>
      )}
    </main>,
  )
}
