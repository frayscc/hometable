import { feastPhoto } from '../data/feastPhoto'
import { ApiError } from '../data/api'
import { DraftConflict } from '../components/DraftConflict'
import { useEditorDraft } from '../data/editorDrafts'
import { EditConflict, mergeEdits } from '../data/mergeEdits'
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Search, Check, ImagePlus } from 'lucide-react'
import { useStore, repository, uid, localDateTime } from '../data/repository'
import type { Feast } from '../types'
import { PageTitle, FoodImage, Empty, Modal } from '../components/ui'
import { useToast } from '../components/toast-context'
import { localPhoto } from '../data/images'
export default function FeastEditor() {
  const { id } = useParams()
  const { recipes, categories, feasts } = useStore()
  const existing = feasts.find((f) => f.id === id)
  const [baseline, setBaseline] = useState(() => existing)
  const [conflict, setConflict] = useState('')
  const [leave, setLeave] = useState(false)
  const [d, setD] = useState<Feast>(() =>
    existing
      ? {
          ...structuredClone(existing),
          date: existing.date ? localDateTime(existing.date) : '',
          deadline: localDateTime(existing.deadline),
        }
      : {
          id: uid(),
          name: '',
          welcome: '想吃什么，尽管点。\n剩下的交给我。',
          date: '',
          deadline: localDateTime(Date.now() + 3 * 86400000),
          cover: '',
          recipeIds: [],
          max: 5,
          allowEdit: true,
          token: uid(),
          status: 'open',
          finalMenu: {},
        },
  )
  const [original] = useState(d)
  const dirty = d !== original
  const snapshot = useMemo(() => ({ baseline, d }), [baseline, d])
  const { ready, discard } = useEditorDraft('feast/' + (id || 'new'), dirty, snapshot, (saved) => {
    setBaseline(saved.baseline)
    setD(saved.d)
  })
  const [cat, setCat] = useState('全部')
  const [q, setQ] = useState('')
  const [only, setOnly] = useState(false)
  const [error, showError] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const toast = useToast()
  function setError(message: string) {
    showError(message)
    toast(message)
  }
  const { src: cover, versions } = feastPhoto(d, recipes)
  function field<K extends keyof Feast>(k: K, v: Feast[K]) {
    setD((prev) => ({ ...prev, [k]: v }))
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!d.name.trim()) {
      setError('给这场相聚起个名字吧。')
      return
    }
    const initialDeadline = existing ? localDateTime(existing.deadline) : ''
    const deadlineChanged = !existing || d.deadline !== initialDeadline
    if (!d.deadline || (deadlineChanged && new Date(d.deadline).getTime() <= Date.now())) {
      setError('请选择未来的点菜截止时间。')
      return
    }
    if (d.recipeIds.some((id) => !recipes.some((r) => r.id === id))) {
      setD((prev) => ({
        ...prev,
        recipeIds: prev.recipeIds.filter((id) => recipes.some((r) => r.id === id)),
      }))
      setError('部分菜谱已删除，请确认当前菜品后再保存。')
      return
    }
    if (!d.recipeIds.length) {
      setError('至少选一道想做给朋友吃的菜。')
      return
    }
    setBusy(true)
    try {
      await repository.update((s) => {
        const index = s.feasts.findIndex((f) => f.id === id)
        const value = { ...d, name: d.name.trim() }
        if (id && index < 0) throw new EditConflict('这场家宴已被删除。')
        if (index >= 0) {
          const current = s.feasts[index]
          const next = mergeEdits(baseline, value, current)
          if (
            current.status === 'ended' &&
            deadlineChanged &&
            Date.parse(next.deadline) > Math.max(Date.now(), Date.parse(current.deadline))
          )
            next.status = 'open'
          s.feasts[index] = next
        } else {
          if (s.feasts.some((f) => f.id === value.id)) throw new EditConflict('这场家宴已保存。')
          s.feasts.unshift(value)
        }
      })
      await discard()
      toast(existing ? '家宴已更新' : '邀请函准备好了。')
      nav(`/feasts/${d.id}?share=1`)
    } catch (e) {
      // KitchenGate handles expired access and unmounting flushes the draft.
      if (e instanceof ApiError && e.status === 401) return
      if (e instanceof EditConflict) setConflict(e.message)
      else setError(e instanceof Error ? e.message : '保存失败，请重试')
    } finally {
      setBusy(false)
    }
  }
  const query = q.trim().toLowerCase()
  if (!ready) return <p role="status">正在打开…</p>
  if (id && !existing && !dirty) return <Empty text="找不到这场家宴" />
  const choices = recipes.filter(
    (r) =>
      (cat === '全部' || r.category === cat) &&
      (!query || [r.name, r.category].some((t) => t.toLowerCase().includes(query))) &&
      (!only || d.recipeIds.includes(r.id)),
  )
  return (
    <form className="host-editor" onSubmit={save} onChange={() => showError('')}>
      <button
        type="button"
        className="text-link"
        onClick={() => (dirty ? setLeave(true) : nav('/feasts'))}
      >
        <ArrowLeft size={16} />
        回到家宴
      </button>
      <PageTitle title={existing ? '编辑家宴' : '新建家宴'}>
        <button className="btn primary" disabled={busy}>
          {existing ? '保存家宴' : '准备邀请函'}
        </button>
      </PageTitle>
      <div className="feast-editor">
        <div className="feast-fields">
          <label>
            家宴名称 <span className="muted">必填</span>
            <input
              placeholder="比如：周六，来家里吃饭"
              maxLength={60}
              value={d.name}
              onChange={(e) => field('name', e.target.value)}
            />
          </label>
          <label>
            写给朋友的话
            <textarea
              rows={4}
              value={d.welcome}
              onChange={(e) => field('welcome', e.target.value)}
            />
          </label>
          <div className="field-row">
            <label>
              用餐时间
              <input
                type="datetime-local"
                value={d.date}
                onChange={(e) => field('date', e.target.value)}
              />
            </label>
            <label>
              点菜截止时间
              <input
                type="datetime-local"
                required
                value={d.deadline}
                onChange={(e) => field('deadline', e.target.value)}
              />
            </label>
          </div>
          <div className="quick-dates">
            {[
              [1, '24 小时'],
              [3, '3 天'],
              [7, '7 天'],
            ].map(([n, t]) => (
              <button
                type="button"
                key={n}
                onClick={() =>
                  field(
                    'deadline',
                    new Date(
                      Date.now() + Number(n) * 86400000 - new Date().getTimezoneOffset() * 60000,
                    )
                      .toISOString()
                      .slice(0, 16),
                  )
                }
              >
                {t}
              </button>
            ))}
          </div>
          <div className="field-row">
            <label>
              每位朋友最多选几道
              <input
                type="number"
                min="0"
                max="99"
                value={d.max}
                onChange={(e) => field('max', Number(e.target.value))}
              />
              <small>0 表示不限</small>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={d.allowEdit}
                onChange={(e) => field('allowEdit', e.target.checked)}
              />
              允许朋友修改点菜单
            </label>
          </div>
        </div>
        <div className="feast-cover-field">
          <FoodImage versions={versions} src={cover} alt="家宴封面" />
          <label className="btn">
            <ImagePlus size={16} />
            更换家宴封面
            <input
              disabled={busy}
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) {
                  setBusy(true)
                  try {
                    const cover = await localPhoto(f)
                    setD((prev) => ({ ...prev, cover, versions: undefined }))
                  } catch (err) {
                    setError((err as Error).message)
                  } finally {
                    setBusy(false)
                  }
                }
              }}
            />
          </label>
          {d.cover ? (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setD((prev) => ({ ...prev, cover: '', versions: undefined }))}
            >
              改用第一道菜
            </button>
          ) : (
            <small>默认使用第一道已选菜的照片</small>
          )}
        </div>
      </div>
      <div className="section-heading">
        <h2>家宴菜品</h2>
        <button
          type="button"
          aria-pressed={only}
          className={`btn ${only ? 'active' : ''}`}
          onClick={() => setOnly(!only)}
        >
          {only ? '查看全部' : `已选 ${d.recipeIds.length} 道`}
        </button>
      </div>
      <div className="category-tabs">
        {['全部', ...categories].map((c) => (
          <button
            type="button"
            key={c}
            className={cat === c ? 'active' : ''}
            aria-pressed={cat === c}
            onClick={() => setCat(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <label className="search picker-search">
        <Search size={17} />
        <input
          type="search"
          aria-label="搜索家宴菜品"
          placeholder="搜索菜谱"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault()
          }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <div className="dish-picker">
        {choices.map((r) => (
          <button
            type="button"
            key={r.id}
            aria-pressed={d.recipeIds.includes(r.id)}
            className={d.recipeIds.includes(r.id) ? 'selected' : ''}
            onClick={() =>
              setD((prev) => ({
                ...prev,
                recipeIds: prev.recipeIds.includes(r.id)
                  ? prev.recipeIds.filter((x) => x !== r.id)
                  : [...prev.recipeIds, r.id],
              }))
            }
          >
            <FoodImage
              versions={r.photos[0]?.versions}
              src={r.photos[0]?.url}
              position={r.photos[0]?.position}
              alt=""
            />
            <div>
              <strong>{r.name}</strong>
              <small>{r.category}</small>
            </div>
            <span className="check-square">
              {d.recipeIds.includes(r.id) && <Check size={15} />}
            </span>
          </button>
        ))}
      </div>
      {!choices.length && (
        <Empty
          text={
            !recipes.length
              ? '还没有菜谱'
              : only && !d.recipeIds.length
                ? '还没有选菜'
                : '没有符合条件的菜品'
          }
        >
          {recipes.length ? (
            <button
              className="btn"
              type="button"
              onClick={() => {
                setOnly(false)
                setQ('')
                setCat('全部')
              }}
            >
              查看全部菜品
            </button>
          ) : (
            <Link className="btn" to="/recipes/new">
              记一道菜
            </Link>
          )}
        </Empty>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="editor-bottom">
        <span>已选 {d.recipeIds.length} 道菜</span>
        <button className="btn primary" disabled={busy}>
          {existing ? '保存修改' : '创建家宴，生成邀请'}
        </button>
      </div>
      {(conflict || (id && !existing && dirty)) && (
        <DraftConflict
          message={conflict || '这场家宴已被删除。'}
          draft={d}
          discard={discard}
          close={() => {
            setConflict('')
            if (!existing && id) nav('/feasts')
          }}
        />
      )}
      {leave && (
        <Modal title="家宴还没有保存" onClose={() => setLeave(false)}>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => setLeave(false)}>
              继续编辑
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                await discard()
                nav('/feasts')
              }}
            >
              放弃编辑
            </button>
          </div>
        </Modal>
      )}
    </form>
  )
}
