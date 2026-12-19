import { prepareImage } from '../data/images'
import { connected } from '../data/api'
import { KitchenData } from '../components/KitchenData'
import { useState } from 'react'
import { ArrowUp, ArrowDown, Plus, X, Pencil, ArrowUpRight } from 'lucide-react'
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
  const [removeTag, setRemoveTag] = useState('')
  const toast = useToast()
  const update = async (fn: Parameters<typeof repository.update>[0]) => {
    setSaving(true)
    try {
      await repository.update(fn)
      return true
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败')
      return false
    } finally {
      setSaving(false)
    }
  }
  async function add(kind: 'categories' | 'tags') {
    const value = (kind === 'tags' ? tag : cat).trim()
    if (!value || store[kind].includes(value)) {
      toast(kind === 'tags' ? '请填写一个新的标签' : '请填写一个新的分类名称')
      return
    }
    if (
      await update((s) => {
        s[kind].push(value)
      })
    ) {
      if (kind === 'tags') setTag('')
      else setCat('')
    }
  }
  function moveCategory(index: number, step: number) {
    void update((s) => {
      const position = index + step
      ;[s.categories[index], s.categories[position]] = [s.categories[position], s.categories[index]]
    })
  }
  async function deleteTag(name: string) {
    if (
      await update((s) => {
        s.tags = s.tags.filter((t) => t !== name)
        s.recipes.forEach((r) => {
          r.tags = r.tags.filter((t) => t !== name)
        })
      })
    )
      setRemoveTag('')
  }
  return (
    <>
      <PageTitle title="厨房设置">
        <nav className="settings-index" aria-label="设置目录">
          <a href="#profile">个人资料</a>
          <a href="#collection">菜谱管理</a>
          {connected && <a href="#security">账号安全</a>}
          <a href="#data">数据管理</a>
        </nav>
      </PageTitle>
      <div className="settings-layout">
        <section id="profile" className="settings-section" aria-labelledby="profile-title">
          <h2 id="profile-title">个人资料</h2>
          <div>
            <div className="portrait-row">
              <span className="avatar">
                {store.avatar ? (
                  <img src={store.avatar} alt="主人头像" />
                ) : (
                  Array.from(store.host)[0]
                )}
              </span>
              <div className="portrait-actions">
                <label className="btn settings-file">
                  {store.avatar ? '更换头像' : '上传头像'}
                  <input
                    type="file"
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
                <a className="text-link" href="/menu" target="_blank" rel="noreferrer">
                  公开菜单
                  <ArrowUpRight size={16} />
                </a>
              </p>
            </div>
            <form
              className="settings-fields"
              onSubmit={async (e) => {
                e.preventDefault()
                if (!host.trim()) {
                  toast('昵称不能为空')
                  return
                }
                const kitchenName = name.trim()
                const nickname = host.trim()
                if (
                  await update((s) => {
                    s.kitchenName = kitchenName || undefined
                    s.host = nickname
                  })
                ) {
                  setHost(nickname)
                  setName(kitchenName)
                  toast('资料已保存')
                }
              }}
            >
              <label>
                厨房名称
                <input
                  maxLength={30}
                  disabled={saving}
                  placeholder="家常菜单"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                主人昵称
                <input
                  disabled={saving}
                  value={host}
                  maxLength={20}
                  onChange={(e) => setHost(e.target.value)}
                />
              </label>
              <button className="btn primary" disabled={saving}>
                保存资料
              </button>
            </form>
          </div>
        </section>
        <section id="collection" className="settings-section" aria-labelledby="collection-title">
          <h2 id="collection-title">菜谱管理</h2>
          <div className="collection-columns">
            <div>
              <h3>菜品分类</h3>
              <div className="manage-list">
                {store.categories.map((c, i) => (
                  <div key={c}>
                    <button
                      className="category-name"
                      title="修改分类名称"
                      disabled={saving}
                      onClick={() => {
                        setEditing(c)
                        setNewName(c)
                      }}
                    >
                      {c}
                      <Pencil size={14} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={`上移${c}`}
                      disabled={saving || i === 0}
                      onClick={() => moveCategory(i, -1)}
                    >
                      <ArrowUp size={17} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={`下移${c}`}
                      disabled={saving || i === store.categories.length - 1}
                      onClick={() => moveCategory(i, 1)}
                    >
                      <ArrowDown size={17} />
                    </button>
                    <button
                      className="icon-btn"
                      disabled={saving}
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
                      <X size={17} />
                    </button>
                  </div>
                ))}
              </div>
              <form
                className="inline-input"
                onSubmit={(e) => {
                  e.preventDefault()
                  void add('categories')
                }}
              >
                <input
                  aria-label="添加一个分类"
                  placeholder="添加一个分类"
                  maxLength={15}
                  value={cat}
                  disabled={saving}
                  onChange={(e) => setCat(e.target.value)}
                />
                <button className="btn" disabled={saving}>
                  <Plus size={16} />
                  添加
                </button>
              </form>
            </div>
            <div>
              <h3>菜谱标签</h3>
              <div className="tag-manager">
                {store.tags.map((t) => (
                  <span key={t}>
                    <span>{t}</span>
                    <button
                      aria-label={`删除标签${t}`}
                      disabled={saving}
                      onClick={() => {
                        if (store.recipes.some((r) => r.tags.includes(t))) setRemoveTag(t)
                        else void deleteTag(t)
                      }}
                    >
                      <X size={16} />
                    </button>
                  </span>
                ))}
              </div>
              <form
                className="inline-input"
                onSubmit={(e) => {
                  e.preventDefault()
                  void add('tags')
                }}
              >
                <input
                  placeholder="新标签"
                  aria-label="新标签"
                  maxLength={15}
                  value={tag}
                  disabled={saving}
                  onChange={(e) => setTag(e.target.value)}
                />
                <button className="btn" disabled={saving}>
                  <Plus size={16} />
                  添加
                </button>
              </form>
            </div>
          </div>
        </section>
        <KitchenData>
          {!connected && (
            <div className="settings-row">
              <div>
                <h3>关于这份原型</h3>
                <p className="muted">记录仅在当前浏览器保存。示例摄影来自 TheMealDB。</p>
                <a className="text-link" href="/demo/sources.json" target="_blank" rel="noreferrer">
                  查看摄影来源记录 <ArrowUpRight size={16} />
                </a>
              </div>
              {import.meta.env.DEV && (
                <button className="btn" onClick={() => setReset(true)}>
                  恢复演示数据
                </button>
              )}
            </div>
          )}
        </KitchenData>
      </div>
      {reset && (
        <Modal title="恢复最初的厨房？" onClose={() => setReset(false)}>
          <p>当前浏览器的编辑、照片和点单将被演示数据替换，此操作不能撤销。</p>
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
      {removeTag && (
        <Modal title="删除标签？" onClose={() => setRemoveTag('')}>
          <p>
            「{removeTag}」会从 {store.recipes.filter((r) => r.tags.includes(removeTag)).length}{' '}
            道菜谱中移除，菜谱会保留。
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setRemoveTag('')}>
              取消
            </button>
            <button className="btn danger" disabled={saving} onClick={() => deleteTag(removeTag)}>
              删除标签
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <Modal title="修改分类名称" onClose={() => setEditing('')}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const value = newName.trim()
              if (!value || (value !== editing && store.categories.includes(value))) {
                toast('分类名称不能为空或重复')
                return
              }
              if (
                await update((s) => {
                  s.categories = s.categories.map((c) => (c === editing ? value : c))
                  s.recipes.forEach((r) => {
                    if (r.category === editing) r.category = value
                  })
                })
              )
                setEditing('')
            }}
          >
            <label>
              分类名称
              <input
                value={newName}
                maxLength={15}
                disabled={saving}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setEditing('')}>
                取消
              </button>
              <button className="btn primary" disabled={saving}>
                保存名称
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
