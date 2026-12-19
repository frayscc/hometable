import { PhotoGallery } from '../components/PhotoGallery'
import { useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Pencil, Heart, Clock3, Trash2, Expand } from 'lucide-react'
import { repository, useStore } from '../data/repository'
import { FoodImage, Modal, Empty } from '../components/ui'
import { useToast } from '../components/toast-context'
function renderInline(text: string) {
  return text
    .split(/(\*\*.*?\*\*)/g)
    .map((t, k) =>
      t.startsWith('**') && t.endsWith('**') && t.length > 4 ? (
        <strong key={k}>{t.slice(2, -2)}</strong>
      ) : (
        t
      ),
    )
}
function renderMethod(method: string) {
  let step = 0
  return method
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i) => {
      const heading = line.match(/^#{1,6}\s+(.+)$/)
      if (heading) {
        return (
          <h3 key={i} style={{ margin: `${i === 0 ? 0 : 24}px 0 12px` }}>
            {renderInline(heading[1])}
          </h3>
        )
      }
      const numbered = line.match(/^\d+[.、]\s*(.+)$/)
      if (numbered) {
        step += 1
        return (
          <div key={i}>
            <span>{String(step).padStart(2, '0')}</span>
            <p>{renderInline(numbered[1])}</p>
          </div>
        )
      }
      return (
        <p key={i} style={{ marginBottom: 14 }}>
          {renderInline(line)}
        </p>
      )
    })
}
export default function RecipeDetail() {
  const { id } = useParams()
  const { recipes } = useStore()
  const r = recipes.find((r) => r.id === id)
  const [photo, setPhoto] = useState<number>()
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
        <Link to="/recipes" state={{ resumeRecipes: true }} className="text-link">
          <ArrowLeft size={16} /> 回到菜谱
        </Link>
        <div>
          <button
            className="btn subtle"
            onClick={() =>
              repository
                .toggleFavorite(r.id, !r.favorite)
                .catch((e) => toast(e instanceof Error ? e.message : '操作失败'))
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
            onClick={() => setPhoto(0)}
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
            {r.photos.slice(1).map((p, i) => (
              <button
                key={p.id}
                aria-label={`查看第 ${i + 2} 张照片`}
                onClick={() => setPhoto(i + 1)}
              >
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
              <div className="method">{renderMethod(r.method)}</div>
            </section>
          )}
        </article>
      </div>
      {photo !== undefined && r.photos[photo] && (
        <PhotoGallery
          title={r.name}
          photos={r.photos}
          initial={photo}
          onClose={() => setPhoto(undefined)}
        />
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
                    for (const f of s.feasts) {
                      f.recipeIds = f.recipeIds.filter((rid) => rid !== id)
                      if (id) delete f.finalMenu[id]
                    }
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
