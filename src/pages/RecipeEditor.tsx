import { PhotoGallery } from '../components/PhotoGallery'
import { ApiError } from '../data/api'
import { DraftConflict } from '../components/DraftConflict'
import { useEditorDraft } from '../data/editorDrafts'
import { EditConflict, mergeEdits } from '../data/mergeEdits'
import { useState, useRef, useMemo } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Plus, ImagePlus, X, GripVertical, Star, Crop } from 'lucide-react'
import { repository, useStore, uid } from '../data/repository'
import type { Recipe, Photo } from '../types'
import { FoodImage, Modal, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
import { PhotoCrop } from '../components/PhotoCrop'
import { prepareImage } from '../data/images'
export default function RecipeEditor() {
  const { id } = useParams()
  const { recipes, categories } = useStore()
  const existing = recipes.find((r) => r.id === id)
  const [baseline, setBaseline] = useState(() => existing)
  const [conflict, setConflict] = useState('')
  const [draft, setDraft] = useState<Recipe>(() =>
    existing
      ? structuredClone(existing)
      : {
          id: uid(),
          name: '',
          intro: '',
          category: categories[0] || '未分类',
          tags: [],
          photos: [],
          ingredients: '',
          method: '',
          notes: '',
          time: '',
          difficulty: '',
          favorite: false,
          createdAt: new Date().toISOString(),
        },
  )
  const [tagText, setTagText] = useState(existing?.tags.join('、') || '')
  const [mode, setMode] = useState('text')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<(Photo & { isNew?: boolean })[]>([])
  const crop = pending[0]
  const [preview, setPreview] = useState<number>()
  const [dirty, setDirty] = useState(false)
  const [leave, setLeave] = useState(false)
  const snapshot = useMemo(
    () => ({ baseline, draft, tagText, pending }),
    [baseline, draft, tagText, pending],
  )
  const { ready, discard } = useEditorDraft('recipe/' + (id || 'new'), dirty, snapshot, (saved) => {
    setBaseline(saved.baseline)
    setDraft(saved.draft)
    setTagText(saved.tagText)
    setPending(saved.pending)
    setDirty(true)
  })
  const drag = useRef(0)
  const nav = useNavigate()
  const toast = useToast()
  function field<K extends keyof Recipe>(k: K, v: Recipe[K]) {
    setDraft((d) => ({ ...d, [k]: v }))
    setDirty(true)
  }
  async function upload(input: HTMLInputElement) {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (!files.length) return
    if (files.length + draft.photos.length > 60) {
      setError('每道菜最多保存 60 张照片，请减少本次选择的数量。')
      return
    }
    setBusy(true)
    try {
      const photos: Photo[] = []
      const queue: Photo[] = []
      for (const file of files) {
        const { url, needsCrop } = await prepareImage(file)
        const photo = { id: uid(), url }
        photos.push(photo)
        if (needsCrop) queue.push(photo)
      }
      setDraft((d) => ({ ...d, photos: [...d.photos, ...photos] }))
      setDirty(true)
      setPending(queue.map((p) => ({ ...p, isNew: true })))
      setError('')
    } catch (e) {
      setError(
        e instanceof DOMException
          ? '无法读取照片，请尝试 JPG、PNG 或 WebP。'
          : (e as Error).message,
      )
    } finally {
      setBusy(false)
    }
  }
  function finishCrop(result?: Photo) {
    if (result) {
      setDraft((prev) => ({
        ...prev,
        photos: prev.photos.map((p) => (p.id === result.id ? result : p)),
      }))
      setDirty(true)
    } else if (crop?.isNew) {
      const removeId = crop.id
      setDraft((prev) => ({
        ...prev,
        photos: prev.photos.filter((p) => p.id !== removeId),
      }))
      setDirty(true)
    }
    setPending((prev) => prev.slice(1))
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || crop) return
    if (!draft.name.trim()) {
      setError('给这道菜起个名字吧。')
      return
    }
    setBusy(true)
    try {
      await repository.update((s) => {
        const value = {
          ...draft,
          name: draft.name.trim(),
          tags: tagText
            .split(/[,，、]/)
            .map((t) => t.trim())
            .filter(Boolean),
        }
        const i = s.recipes.findIndex((r) => r.id === id)
        if (id && i < 0) throw new EditConflict('这篇手记已被删除。')
        if (i >= 0) s.recipes[i] = mergeEdits(baseline, value, s.recipes[i])
        else {
          if (s.recipes.some((r) => r.id === value.id)) throw new EditConflict('这篇手记已保存。')
          s.recipes.unshift(value)
        }
        s.tags = Array.from(new Set([...s.tags, ...s.recipes[i >= 0 ? i : 0].tags]))
      })
      await discard()
      setDirty(false)
      toast('这道味道，记下了。')
      nav(`/recipes/${draft.id}`)
    } catch (e) {
      // KitchenGate handles expired access and unmounting flushes the draft.
      if (e instanceof ApiError && e.status === 401) return
      if (e instanceof EditConflict) setConflict(e.message)
      else setError(e instanceof Error ? e.message : '保存失败，请重试')
    } finally {
      setBusy(false)
    }
  }
  if (!ready) return <p role="status">正在打开…</p>
  if (id && !existing && !dirty)
    return (
      <Empty text="找不到这篇手记">
        <Link to="/recipes">返回菜谱</Link>
      </Empty>
    )
  return (
    <form onSubmit={save}>
      <div className="editor-top">
        <button
          type="button"
          className="text-link"
          onClick={() => (dirty ? setLeave(true) : nav('/recipes'))}
        >
          <ArrowLeft size={16} />
          回到菜谱
        </button>
        <span className="eyebrow">{existing ? '修改这一份味道' : '一篇新的料理手记'}</span>
        <button className="btn primary" disabled={busy} type="submit">
          {busy ? '照片处理中…' : '保存手记'}
        </button>
      </div>
      <div className="editor-layout">
        <div className="editor-main">
          <input
            className="title-input"
            aria-label="菜名（必填）"
            placeholder="今天，做了什么菜？"
            maxLength={80}
            value={draft.name}
            onChange={(e) => field('name', e.target.value)}
          />
          <textarea
            className="intro-input"
            aria-label="菜品简介"
            placeholder="一句话，记下这道菜的味道或故事…"
            value={draft.intro}
            onChange={(e) => field('intro', e.target.value)}
          />
          <section className="editor-section">
            <h2>留住刚出锅的样子</h2>
            <p className="muted">照片按 4∶3 展示，拖动排序，首张为封面。</p>
            <div className="upload-grid">
              {draft.photos.map((p, i) => (
                <div
                  className="upload-photo"
                  key={p.id}
                  draggable
                  onDragStart={() => (drag.current = i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    setDraft((prev) => {
                      const next = [...prev.photos]
                      const [m] = next.splice(drag.current, 1)
                      if (m) next.splice(i, 0, m)
                      return { ...prev, photos: next }
                    })
                    setDirty(true)
                  }}
                >
                  <button
                    type="button"
                    className="photo-preview-button"
                    onClick={() => setPreview(i)}
                  >
                    <FoodImage
                      versions={p.versions}
                      src={p.url}
                      alt={`成品照片 ${i + 1}`}
                      position={p.position}
                    />
                  </button>
                  <span className="photo-badge">{i === 0 ? '封面' : i + 1}</span>
                  <div className="photo-tools">
                    <button
                      type="button"
                      aria-label="设为封面"
                      onClick={() => {
                        setDraft((prev) => ({
                          ...prev,
                          photos: [p, ...prev.photos.filter((x) => x.id !== p.id)],
                        }))
                        setDirty(true)
                      }}
                    >
                      <Star size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={i === 0 ? '裁剪封面' : `裁剪照片 ${i + 1}`}
                      onClick={() => setPending([p])}
                    >
                      <Crop size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="删除照片"
                      onClick={() => {
                        setDraft((prev) => ({
                          ...prev,
                          photos: prev.photos.filter((x) => x.id !== p.id),
                        }))
                        setDirty(true)
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <GripVertical className="drag-indicator" size={17} />
                </div>
              ))}
              <label className="upload-target">
                <ImagePlus size={26} strokeWidth={1.2} />
                <span>{busy ? '处理中…' : '添加成品照片'}</span>
                <small>JPG、PNG、WebP</small>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => void upload(e.currentTarget)}
                  disabled={busy}
                />
              </label>
            </div>
          </section>
          <section className="editor-section">
            <div className="section-heading">
              <h2>准备的食材</h2>
              <span className="muted">支持批量粘贴，每行一种</span>
            </div>
            <textarea
              aria-label="食材及用量"
              rows={5}
              placeholder={'鸡腿肉 300克\n花生米 50克\n大葱 1根'}
              value={draft.ingredients}
              onChange={(e) => field('ingredients', e.target.value)}
            />
          </section>
          <section className="editor-section">
            <div className="section-heading">
              <h2>我的做法</h2>
              <div className="small-tabs">
                {[
                  ['text', '文字'],
                  ['markdown', 'Markdown'],
                  ['steps', '分步骤'],
                ].map(([m, t]) => (
                  <button
                    key={m}
                    type="button"
                    className={mode === m ? 'active' : ''}
                    onClick={() => setMode(m)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              aria-label="烹饪做法"
              rows={9}
              placeholder={
                mode === 'markdown'
                  ? '支持 **加粗**、标题与分段记录。'
                  : mode === 'steps'
                    ? '1. 准备食材\n2. 下锅，慢慢来\n3. 趁热上桌'
                    : '不必写得很正式，像告诉朋友一样，记下你是怎么做的。'
              }
              value={draft.method}
              onChange={(e) => field('method', e.target.value)}
            />
            {mode === 'steps' && (
              <button
                className="text-link"
                type="button"
                onClick={() => {
                  setDraft((prev) => ({
                    ...prev,
                    method:
                      prev.method + `\n${prev.method.split('\n').filter(Boolean).length + 1}. `,
                  }))
                  setDirty(true)
                }}
              >
                <Plus size={14} />
                加一步
              </button>
            )}
          </section>
          <section className="editor-section">
            <h2>一点心得</h2>
            <textarea
              aria-label="个人心得"
              rows={4}
              placeholder="下次想做的调整，或是一起吃饭的人说了什么…"
              value={draft.notes}
              onChange={(e) => field('notes', e.target.value)}
            />
          </section>
        </div>
        <aside className="editor-aside">
          <h3>给这道菜做个小标记</h3>
          <label>
            分类
            <select value={draft.category} onChange={(e) => field('category', e.target.value)}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            标签
            <input
              value={tagText}
              placeholder="家常菜、拿手菜"
              onChange={(e) => {
                setTagText(e.target.value)
                setDirty(true)
              }}
            />
            <small>用逗号或顿号分隔，自由记录</small>
          </label>
          <label>
            制作时间（分钟）
            <input
              type="number"
              min="0"
              max="9999"
              placeholder="选填"
              value={draft.time}
              onChange={(e) => field('time', e.target.value)}
            />
          </label>
          <label>
            难度
            <select value={draft.difficulty} onChange={(e) => field('difficulty', e.target.value)}>
              <option value="">不设置</option>
              <option>简单</option>
              <option>家常</option>
              <option>需要耐心</option>
            </select>
          </label>
          <label className="publish-option">
            <input
              type="checkbox"
              checked={!!draft.published}
              onChange={(e) => field('published', e.target.checked)}
            />
            公开这道菜
          </label>
          <p className="muted">访客可见菜名、分类、封面和简介。</p>
          <div className="aside-note">
            不必每项都填。
            <br />
            一张照片，几句话，
            <br />
            就是一份值得留下的手记。
          </div>
        </aside>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="editor-bottom">
        <span className="muted">{draft.published ? '公开展示' : '私人手记'} · 菜名必填</span>
        <button className="btn primary" disabled={busy}>
          保存这份味道
        </button>
      </div>
      {crop && (
        <PhotoCrop
          key={crop.id}
          photo={crop}
          remaining={pending.length - 1}
          onCancel={() => finishCrop()}
          onApply={finishCrop}
        />
      )}
      {preview !== undefined && draft.photos[preview] && (
        <PhotoGallery
          title="成品照片"
          photos={draft.photos}
          initial={preview}
          onClose={() => setPreview(undefined)}
        />
      )}
      {(conflict || (id && !existing && dirty)) && (
        <DraftConflict
          message={conflict || '这篇手记已被删除。'}
          draft={{ ...draft, tags: tagText.split(/[,，、]/) }}
          discard={discard}
          close={() => {
            setConflict('')
            if (!existing && id) nav('/recipes')
          }}
        />
      )}
      {leave && (
        <Modal title="手记还没有保存" onClose={() => setLeave(false)}>
          <p>离开后，本次编辑内容不会保存。</p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => setLeave(false)}>
              继续写
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                await discard()
                nav('/recipes')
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
