import { KitchenGate } from './components/KitchenGate'
import { BrowserRouter, Routes, Route, Link, useLocation, useParams } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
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
function ScrollReset() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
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
      </ToastProvider>
    </BrowserRouter>
  )
}
