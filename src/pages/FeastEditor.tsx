import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Search, Check, ImagePlus } from 'lucide-react'
import { useStore, repository, uid, localDateTime } from '../data/repository'
import type { Feast } from '../types'
import { PageTitle, FoodImage, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
import { localPhoto } from '../data/images'
export default function FeastEditor() {
  const { id } = useParams()
  const { recipes, categories, feasts } = useStore()
  const existing = feasts.find((f) => f.id === id)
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
          cover: recipes[0]?.photos[0]?.url || '',
          versions: recipes[0]?.photos[0]?.versions,
          recipeIds: [],
          max: 5,
          allowEdit: true,
          token: uid(),
          status: 'open',
          finalMenu: {},
        },
  )
  const [cat, setCat] = useState('全部')
  const [q, setQ] = useState('')
  const [only, setOnly] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const toast = useToast()
  function field<K extends keyof Feast>(k: K, v: Feast[K]) {
    setD((prev) => ({ ...prev, [k]: v }))
  }
  async function save(e: FormEvent) {
    e.preventDefault()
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
    if (!d.recipeIds.length) {
      setError('至少选一道想做给朋友吃的菜。')
      return
    }
    setBusy(true)
    try {
      const nextStatus =
        existing && existing.status === 'ended' && new Date(d.deadline).getTime() > Date.now()
          ? 'open'
          : d.status
      await repository.update((s) => {
        const index = s.feasts.findIndex((f) => f.id === id)
        if (index >= 0) s.feasts[index] = { ...d, name: d.name.trim(), status: nextStatus }
        else s.feasts.unshift({ ...d, name: d.name.trim(), status: nextStatus })
      })
      toast(existing ? '家宴已更新' : '邀请函准备好了。')
      nav(`/feasts/${d.id}?share=1`)
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请重试')
    } finally {
      setBusy(false)
    }
  }
  const query = q.trim().toLowerCase()
  if (id && !existing) return <Empty text="找不到这场家宴" />
  return (
    <form onSubmit={save}>
      <Link to="/feasts" className="text-link">
        <ArrowLeft size={16} />
        回到家宴
      </Link>
      <PageTitle
        title={existing ? '修改这次相聚' : '留一个晚上，一起吃饭'}
        description="一张邀请函，几道拿手菜，就很好。"
      >
        <button className="btn primary" disabled={busy}>
          {' '}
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
          <FoodImage versions={d.versions} src={d.cover} alt="家宴封面" />
          <label className="btn">
            <ImagePlus size={16} />
            更换家宴封面
            <input
              hidden
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const f = e.target.files?.[0]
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
          <small>或直接使用第一道菜的照片</small>
        </div>
      </div>
      <div className="section-heading">
        <div>
          <h2>这次，想做些什么？</h2>
          <p>从料理手记里，选几道想招待朋友的菜。</p>
        </div>
        <button
          type="button"
          className={`btn ${only ? 'active' : ''}`}
          onClick={() => setOnly(!only)}
        >
          已选 {d.recipeIds.length} 道 {only ? '· 查看全部' : ''}
        </button>
      </div>
      <div className="category-tabs">
        {['全部', ...categories].map((c) => (
          <button
            type="button"
            key={c}
            className={cat === c ? 'active' : ''}
            onClick={() => setCat(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <label className="search picker-search">
        <Search size={17} />
        <input placeholder="搜索菜谱" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="dish-picker">
        {recipes
          .filter(
            (r) =>
              (cat === '全部' || r.category === cat) &&
              (!query || [r.name, r.category].some((t) => t.toLowerCase().includes(query))) &&
              (!only || d.recipeIds.includes(r.id)),
          )
          .map((r) => (
            <button
              type="button"
              key={r.id}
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
              <FoodImage versions={r.photos[0]?.versions} src={r.photos[0]?.url} alt={r.name} />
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
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="editor-bottom">
        <span>已准备 {d.recipeIds.length} 道菜，等朋友来点。</span>
        <button className="btn primary" disabled={busy}>
          {existing ? '保存修改' : '创建家宴，生成邀请'}
        </button>
      </div>
    </form>
  )
}
