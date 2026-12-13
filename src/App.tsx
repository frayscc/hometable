import { KitchenGate } from './components/KitchenGate'
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { Layout } from './components/Layout'
import { ToastProvider, Empty } from './components/ui'
import Home from './pages/Home'
import Recipes from './pages/Recipes'
import RecipeDetail from './pages/RecipeDetail'
import RecipeEditor from './pages/RecipeEditor'
import Feasts from './pages/Feasts'
import FeastEditor from './pages/FeastEditor'
import FeastDetail from './pages/FeastDetail'
import Guest from './pages/Guest'
import Settings from './pages/Settings'
function ScrollReset() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}
export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ScrollReset />
        <KitchenGate>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="recipes" element={<Recipes />} />
              <Route path="recipes/new" element={<RecipeEditor key="new" />} />
              <Route path="recipes/:id" element={<RecipeDetail />} />
              <Route path="recipes/:id/edit" element={<RecipeEditor />} />
              <Route path="feasts" element={<Feasts />} />
              <Route path="feasts/new" element={<FeastEditor key="new" />} />
              <Route path="feasts/:id" element={<FeastDetail />} />
              <Route path="feasts/:id/edit" element={<FeastEditor />} />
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
        </KitchenGate>
      </ToastProvider>
    </BrowserRouter>
  )
}
