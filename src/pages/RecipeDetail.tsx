import { useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Pencil, Heart, Clock3, Trash2, Expand } from 'lucide-react'
import { repository, useStore } from '../data/repository'
import { FoodImage, Modal, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
export default function RecipeDetail() {
  const { id } = useParams()
  const { recipes } = useStore()
  const r = recipes.find((r) => r.id === id)
  const [photo, setPhoto] = useState<string>()
  const [remove, setRemove] = useState(false)
  const nav = useNavigate()
  const toast = useToast()
  if (!r)
    return (
      <Empty text="这道菜还没有记录">
        <Link to="/recipes">返回菜谱</Link>
      </Empty>
    )
  return (
    <>
      <div className="detail-toolbar">
        <Link to="/recipes" className="text-link">
          <ArrowLeft size={16} /> 回到菜谱
        </Link>
        <div>
          <button
            className="btn subtle"
            onClick={() =>
              repository
                .update((s) => {
                  s.recipes.find((x) => x.id === id)!.favorite = !r.favorite
                })
                ?.catch((e) => toast(e.message))
            }
          >
            <Heart size={17} fill={r.favorite ? 'currentColor' : 'none'} />
            {r.favorite ? '已收藏' : '收藏'}
          </button>
          <Link className="btn" to={`/recipes/${id}/edit`}>
            <Pencil size={15} />
            编辑手记
          </Link>
          <button className="icon-btn" aria-label="删除菜谱" onClick={() => setRemove(true)}>
            <Trash2 size={17} />
          </button>
        </div>
      </div>
      <div className="recipe-detail">
        <div className="detail-photos">
          <button
            className="cover-button"
            onClick={() => r.photos[0] && setPhoto(r.photos[0].source ?? r.photos[0].url)}
            disabled={!r.photos.length}
            aria-label="查看封面大图"
          >
            <FoodImage
              priority
              large
              versions={r.photos[0]?.versions}
              src={r.photos[0]?.url}
              alt={r.name}
              position={r.photos[0]?.position}
            />
            {r.photos.length > 0 && (
              <span>
                <Expand size={17} />
              </span>
            )}
          </button>
          <div className="photo-thumbs">
            {r.photos.slice(1).map((p) => (
              <button key={p.id} onClick={() => setPhoto(p.source ?? p.url)}>
                <FoodImage versions={p.versions} src={p.url} alt={r.name} />
              </button>
            ))}
          </div>
          {r.photos.some((p) => (p.source ?? p.url).startsWith('/demo/')) && (
            <p className="photo-credit">示例摄影 / TheMealDB · 仅供原型体验</p>
          )}
          {r.notes && (
            <div className="cooking-note">
              <h2>厨房里的小心得</h2>
              <p>{r.notes}</p>
            </div>
          )}
        </div>
        <article className="detail-copy">
          <span className="eyebrow">
            {[r.published ? '已公开' : '', r.category, ...r.tags].filter(Boolean).join(' · ')}
          </span>
          <h1>{r.name}</h1>
          {r.intro && <p className="detail-intro">{r.intro}</p>}
          {(r.time || r.difficulty) && (
            <div className="recipe-meta">
              {r.time && (
                <span>
                  <Clock3 size={16} />
                  {r.time} 分钟
                </span>
              )}
              {r.difficulty && <span>难度 · {r.difficulty}</span>}
            </div>
          )}
          {r.ingredients && (
            <section>
              <h2>准备这些食材</h2>
              <div className="ingredients">
                {r.ingredients
                  .split('\n')
                  .filter(Boolean)
                  .map((line, i) => (
                    <label key={i}>
                      <input type="checkbox" />
                      {line}
                    </label>
                  ))}
              </div>
            </section>
          )}
          {r.method && (
            <section>
              <h2>在厨房，慢慢来</h2>
              <div className="method">
                {r.method
                  .split('\n')
                  .filter(Boolean)
                  .map((line, i) => (
                    <div key={i}>
                      <span>{String(i + 1).padStart(2, '0')}</span>
                      <p>
                        {line
                          .replace(/^\d+[.、]\s*/, '')
                          .replace(/^#+\s*/, '')
                          .split(/(\*\*.*?\*\*)/g)
                          .map((t, k) =>
                            t.startsWith('**') ? <strong key={k}>{t.slice(2, -2)}</strong> : t,
                          )}
                      </p>
                    </div>
                  ))}
              </div>
            </section>
          )}
        </article>
      </div>
      {photo && (
        <Modal title={r.name} onClose={() => setPhoto(undefined)} wide>
          <img className="lightbox" src={photo} alt={r.name} />
        </Modal>
      )}
      {remove && (
        <Modal title="删除这篇料理手记？" onClose={() => setRemove(false)}>
          <p>这道菜会从菜谱库移除，已收到的点菜单仍保留记录。</p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setRemove(false)}>
              再想想
            </button>
            <button
              className="btn danger"
              onClick={async () => {
                try {
                  await repository.update((s) => {
                    s.recipes = s.recipes.filter((x) => x.id !== id)
                  })
                  toast('料理手记已删除')
                  nav('/recipes')
                } catch (e) {
                  toast(e instanceof Error ? e.message : '保存失败')
                }
              }}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
