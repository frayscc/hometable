import { ZoomPhoto } from '../components/PhotoGallery'
import { useState, useEffect, useRef } from 'react'
import { Brand } from '../components/Layout'
import { FoodImage, Modal } from '../components/ui'
import { connected, request } from '../data/api'
import { useStore } from '../data/repository'
import { publicMenu, type Menu } from '../data/menu'

export default function MenuPage({ initial }: { initial?: Menu }) {
  const store = useStore()
  const [remote, setRemote] = useState<Menu | undefined>(initial)
  const [failed, setFailed] = useState(false)
  const [selected, select] = useState('')
  const [filter, filterBy] = useState('')
  const refreshImages = useRef<() => void>(() => {})
  useEffect(() => {
    if (!connected) return
    let active = true,
      pending = false
    const refresh = (background = false) => {
      if (!document.hidden && !pending) {
        pending = true
        void request<Menu>('menu')
          .then((menu) => {
            if (active) {
              setRemote(menu)
              setFailed(false)
            }
          })
          .catch(() => {
            if (active && !background) setFailed(true)
          })
          .finally(() => {
            pending = false
          })
      }
    }
    // Recheck the menu after an image becomes unavailable. Coalesce
    // simultaneous failures and retain the menu if the refresh is offline.
    let retryAfter = 0
    refreshImages.current = () => {
      if (pending || Date.now() < retryAfter) return
      retryAfter = Date.now() + 15000
      refresh(true)
    }
    const onVisibility = () => refresh()
    if (!initial) refresh()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      active = false
      refreshImages.current = () => {}
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [initial])
  const menu = connected ? remote : publicMenu(store, store.recipes)
  const dishes = menu?.dishes ?? []
  const categories = [...new Set(dishes.map((d) => d.category).filter(Boolean))]
  const current = categories.includes(filter) ? filter : ''
  const detail = dishes.find((d) => d.id === selected)
  return (
    <div className="kitchen">
      <main className="journal open-menu">
        <header>
          <Brand />
          <a className="text-link" href={connected ? '/settings' : '/'}>
            {connected ? '主人入口' : '回到厨房'}
          </a>
        </header>
        {failed && !menu ? (
          <button className="btn" onClick={() => location.reload()}>
            重新加载菜单
          </button>
        ) : !menu ? (
          <p>正在打开…</p>
        ) : (
          <>
            <section className="menu-title">
              {menu.avatar && (
                <img src={menu.avatar} alt="主人头像" onError={() => refreshImages.current()} />
              )}
              <div>
                <p>{menu.host}</p>
                <h1>{menu.kitchenName || '家常菜单'}</h1>
              </div>
            </section>
            {categories.length > 1 && (
              <div className="menu-filters">
                {['', ...categories].map((c) => (
                  <button key={c} aria-pressed={c === current} onClick={() => filterBy(c)}>
                    {c || '全部'}
                  </button>
                ))}
              </div>
            )}
            {!dishes.length && <p className="muted">菜单还在准备中，改天再来看看。</p>}
            <div className="recipe-grid">
              {dishes
                .filter((d) => !current || current === d.category)
                .map((d, i) => (
                  <button className="menu-dish" key={d.id} onClick={() => select(d.id)}>
                    <div className="recipe-image">
                      <FoodImage
                        priority={i === 0}
                        onUnavailable={() => refreshImages.current()}
                        versions={d.versions}
                        src={d.cover}
                        position={d.position}
                        alt=""
                      />
                    </div>
                    <strong>{d.name}</strong>
                    <span className="muted">{d.category}</span>
                  </button>
                ))}
            </div>
            {detail && (
              <Modal title={detail.name} onClose={() => select('')}>
                <div className="recipe-image">
                  <ZoomPhoto name={detail.name} src={detail.cover}>
                    <FoodImage
                      large
                      priority
                      onUnavailable={() => refreshImages.current()}
                      versions={detail.versions}
                      src={detail.cover}
                      alt={detail.name}
                      position={detail.position}
                    />
                  </ZoomPhoto>
                </div>
                <p className="menu-intro">{detail.intro || detail.category}</p>
              </Modal>
            )}
          </>
        )}
      </main>
    </div>
  )
}
