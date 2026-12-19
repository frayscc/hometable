import { KitchenGate } from './components/KitchenGate'
import { BrowserRouter, Routes, Route, Link, useLocation, useParams } from 'react-router-dom'
import { Component, lazy, Suspense, useLayoutEffect, type ReactNode } from 'react'
import { Layout } from './components/Layout'
import { ToastProvider, Empty } from './components/ui'
const Home = lazy(() => import('./pages/Home'))
const Recipes = lazy(() => import('./pages/Recipes'))
const RecipeDetail = lazy(() => import('./pages/RecipeDetail'))
const RecipeEditor = lazy(() => import('./pages/RecipeEditor'))
const Feasts = lazy(() => import('./pages/Feasts'))
const FeastEditor = lazy(() => import('./pages/FeastEditor'))
const FeastDetail = lazy(() => import('./pages/FeastDetail'))
const Guest = lazy(() => import('./pages/Guest'))
const Settings = lazy(() => import('./pages/Settings'))
// A tab can outlive the asset hashes of its deployment. Suspense handles
// pending imports, while a failed import needs a fresh copy of the app shell.
class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="access">
        <section role="alert">
          <p>页面暂时无法打开，请检查网络或重新加载。</p>
          <button type="button" className="btn primary" onClick={() => location.reload()}>
            重新加载
          </button>
        </section>
      </main>
    )
  }
}

function ScrollReset() {
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const sync = () => {
      if (viewport.scale !== 1) return
      const root = document.documentElement
      const keyboard = innerHeight - viewport.height > 120
      root.toggleAttribute('data-keyboard', keyboard)
      if (keyboard) {
        root.style.setProperty('--keyboard-height', viewport.height + 'px')
        root.style.setProperty('--keyboard-top', viewport.offsetTop + 'px')
      } else {
        root.style.removeProperty('--keyboard-height')
        root.style.removeProperty('--keyboard-top')
      }
    }
    sync()
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    return () => {
      viewport.removeEventListener('resize', sync)
      viewport.removeEventListener('scroll', sync)
    }
  }, [])

  const { pathname } = useLocation()
  useLayoutEffect(() => {
    const old = history.scrollRestoration
    history.scrollRestoration = 'manual'
    return () => {
      history.scrollRestoration = old
    }
  }, [])
  useLayoutEffect(() => {
    if (pathname !== '/recipes' && pathname !== '/recipes/') window.scrollTo(0, 0)
  }, [pathname])
  return null
}
function KeyedRecipeEditor() {
  const { id } = useParams()
  return <RecipeEditor key={id || 'new'} />
}
function KeyedFeastEditor() {
  const { id } = useParams()
  return <FeastEditor key={id || 'new'} />
}
export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ScrollReset />
        <PageBoundary>
          <KitchenGate>
            <Suspense fallback={<main className="access">正在打开…</main>}>
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<Home />} />
                  <Route path="recipes" element={<Recipes />} />
                  <Route path="recipes/new" element={<KeyedRecipeEditor />} />
                  <Route path="recipes/:id" element={<RecipeDetail />} />
                  <Route path="recipes/:id/edit" element={<KeyedRecipeEditor />} />
                  <Route path="feasts" element={<Feasts />} />
                  <Route path="feasts/new" element={<KeyedFeastEditor />} />
                  <Route path="feasts/:id" element={<FeastDetail />} />
                  <Route path="feasts/:id/edit" element={<KeyedFeastEditor />} />
                  <Route path="settings" element={<Settings />} />
                  <Route
                    path="*"
                    element={
                      <Empty text="这一页，暂时还没有故事。">
                        <Link to="/">回到厨房</Link>
                      </Empty>
                    }
                  />
                </Route>
                <Route path="invite/:token/*" element={<Guest />} />
              </Routes>
            </Suspense>
          </KitchenGate>
        </PageBoundary>
      </ToastProvider>
    </BrowserRouter>
  )
}
