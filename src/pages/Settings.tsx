import { prepareImage } from '../data/images'
import { connected } from '../data/api'
import { KitchenData } from '../components/KitchenData'
import { useState } from 'react'
import { ArrowUp, ArrowDown, Plus, X } from 'lucide-react'
import { useStore, repository } from '../data/repository'
import { PageTitle, Modal } from '../components/ui'
import { useToast } from '../components/toast-context'
export default function Settings() {
  const store = useStore()
  const [saving, setSaving] = useState(false)
  const [synced, setSynced] = useState({
    kitchenName: store.kitchenName ?? '',
    host: store.host,
  })
  const [name, setName] = useState(synced.kitchenName)
  const [host, setHost] = useState(synced.host)
  const nextKitchenName = store.kitchenName ?? ''
  if (synced.kitchenName !== nextKitchenName || synced.host !== store.host) {
    setSynced({ kitchenName: nextKitchenName, host: store.host })
    setName(nextKitchenName)
    setHost(store.host)
  }
  const [cat, setCat] = useState('')
  const [tag, setTag] = useState('')
  const [reset, setReset] = useState(false)
  const [editing, setEditing] = useState('')
  const [newName, setNewName] = useState('')
  const toast = useToast()
  const update = async (fn: Parameters<typeof repository.update>[0]) => {
    try {
      await repository.update(fn)
      return true
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败')
      return false
    }
  }
  return (
    <>
      <PageTitle title="厨房设置" description="一点整理，让记录更自在。" />
      <div className="settings-layout">
        <section className="settings-section">
          <h2>这是谁的厨房</h2>
          <div className="portrait-row">
            <span className="avatar">
              {store.avatar ? <img src={store.avatar} alt="主人头像" /> : store.host.slice(0, 1)}
            </span>
            <label className="btn">
              {saving ? '保存中…' : store.avatar ? '更换头像' : '上传头像'}
              <input
                type="file"
                hidden
                disabled={saving}
                aria-label="选择头像"
                accept="image/jpeg,image/png,image/webp"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  setSaving(true)
                  try {
                    const { url } = await prepareImage(file, true)
                    if (
                      await update((s) => {
                        s.avatar = url
                      })
                    )
                      toast('头像已保存')
                  } catch {
                    toast('头像读取失败，请选择 20 MB 以内的照片')
                  } finally {
                    setSaving(false)
                  }
                }}
              />
            </label>
            {store.avatar && (
              <button
                disabled={saving}
                className="text-link"
                onClick={() =>
                  update((s) => {
                    delete s.avatar
                  })
                }
              >
                移除头像
              </button>
            )}
          </div>
          <p className="muted">
            头像和昵称会显示在
            <a className="text-link" href="/menu">
              公开菜单
            </a>
            。
          </p>
          <label>
            厨房名称
            <input
              maxLength={30}
              placeholder="家常菜单"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            主人昵称
            <input value={host} maxLength={20} onChange={(e) => setHost(e.target.value)} />
          </label>
          <button
            className="btn primary"
            onClick={async () => {
              if (!host.trim()) {
                toast('昵称不能为空')
                return
              }
              if (
                !(await update((s) => {
                  s.kitchenName = name.trim() || undefined
                  s.host = host.trim()
                }))
              )
                return
              toast('资料已保存')
            }}
          >
            保存资料
          </button>
        </section>
        <section className="settings-section">
          <h2>菜品分类</h2>
          <p className="muted">点击名称可修改，调整顺序也很轻松。</p>
          <div className="manage-list">
            {store.categories.map((c, i) => (
              <div key={c}>
                <button
                  className="category-name"
                  onClick={() => {
                    setEditing(c)
                    setNewName(c)
                  }}
                >
                  {c}
                </button>
                <button
                  className="icon-btn"
                  aria-label={`上移${c}`}
                  disabled={i === 0}
                  onClick={() =>
                    update((s) => {
                      ;[s.categories[i - 1], s.categories[i]] = [
                        s.categories[i],
                        s.categories[i - 1],
                      ]
                    })
                  }
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={`下移${c}`}
                  disabled={i === store.categories.length - 1}
                  onClick={() =>
                    update((s) => {
                      ;[s.categories[i + 1], s.categories[i]] = [
                        s.categories[i],
                        s.categories[i + 1],
                      ]
                    })
                  }
                >
                  <ArrowDown size={15} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={`删除分类${c}`}
                  onClick={() => {
                    if (store.recipes.some((r) => r.category === c)) {
                      toast('这个分类还有菜谱，请先更改菜谱分类。')
                      return
                    }
                    update((s) => {
                      s.categories = s.categories.filter((x) => x !== c)
                    })
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
          <div className="inline-input">
            <input
              placeholder="添加一个分类"
              maxLength={15}
              value={cat}
              onChange={(e) => setCat(e.target.value)}
            />
            <button
              className="btn"
              onClick={() => {
                if (!cat.trim() || store.categories.includes(cat.trim())) {
                  toast('请填写一个新的分类名称')
                  return
                }
                update((s) => {
                  s.categories.push(cat.trim())
                })
                setCat('')
              }}
            >
              <Plus size={16} />
              添加
            </button>
          </div>
        </section>
        <section className="settings-section">
          <h2>自由的小标签</h2>
          <div className="tag-manager">
            {store.tags.map((t) => (
              <span key={t}>
                {t}
                <button
                  aria-label={`删除标签${t}`}
                  onClick={() =>
                    update((s) => {
                      s.tags = s.tags.filter((x) => x !== t)
                      s.recipes.forEach((r) => {
                        r.tags = r.tags.filter((x) => x !== t)
                      })
                    })
                  }
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
          <div className="inline-input">
            <input
              placeholder="新标签"
              maxLength={15}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            />
            <button
              className="btn"
              onClick={() => {
                if (!tag.trim() || store.tags.includes(tag.trim())) {
                  toast('请填写一个新的标签')
                  return
                }
                update((s) => {
                  s.tags.push(tag.trim())
                })
                setTag('')
              }}
            >
              添加
            </button>
          </div>
        </section>
        <section className="settings-section">
          <KitchenData />
          {!connected && (
            <>
              <h2>关于这份原型</h2>
              <p>
                料理、家宴和点菜单仅保存在当前浏览器。
                <br />
                示例摄影来自 TheMealDB，不是主人的真实作品。
              </p>
              <a className="text-link" href="/demo/sources.json" target="_blank" rel="noreferrer">
                查看摄影来源记录 ↗
              </a>
              {import.meta.env.DEV && (
                <>
                  <hr />
                  <button className="btn" onClick={() => setReset(true)}>
                    恢复演示数据
                  </button>
                  <p className="muted">会移除当前浏览器中的编辑、上传照片和点单。</p>
                </>
              )}
            </>
          )}
        </section>
      </div>
      {reset && (
        <Modal title="恢复最初的厨房？" onClose={() => setReset(false)}>
          <p>当前浏览器中的修改将被演示数据替换，此操作不能撤销。</p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setReset(false)}>
              保留记录
            </button>
            <button
              className="btn danger"
              onClick={() => {
                try {
                  repository.reset()
                  setReset(false)
                  setHost(repository.get().host)
                  setName(repository.get().kitchenName ?? '')
                  toast('演示数据已恢复')
                } catch {
                  toast('恢复失败，请检查存储空间')
                }
              }}
            >
              确认恢复
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <Modal title="修改分类名称" onClose={() => setEditing('')}>
          <label>
            分类名称
            <input value={newName} maxLength={15} onChange={(e) => setNewName(e.target.value)} />
          </label>
          <button
            className="btn primary"
            onClick={() => {
              if (
                !newName.trim() ||
                (newName !== editing && store.categories.includes(newName.trim()))
              ) {
                toast('分类名称不能为空或重复')
                return
              }
              update((s) => {
                s.categories = s.categories.map((c) => (c === editing ? newName.trim() : c))
                s.recipes.forEach((r) => {
                  if (r.category === editing) r.category = newName.trim()
                })
              })
              setEditing('')
            }}
          >
            保存名称
          </button>
        </Modal>
      )}
    </>
  )
}
