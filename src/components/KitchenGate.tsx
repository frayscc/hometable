import { passkey, describeAuthError } from '../data/passkeys'
import { Fingerprint } from 'lucide-react'
import { useState, useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { connected, ApiError, request } from '../data/api'
import { loadKitchen, refreshOrders, refreshInvite } from '../data/repository'
import type { Menu } from '../data/menu'
import MenuPage from '../pages/MenuPage'
import { Brand } from './Layout'

export function KitchenGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const token = pathname.match(/^\/invite\/([^/]+)/)?.[1] ?? ''
  if (pathname === '/menu') return <MenuPage />
  if (!connected) return children
  return (
    <Access key={token} token={token}>
      {children}
    </Access>
  )
}

function Access({ token, children }: { token: string; children: ReactNode }) {
  const { pathname } = useLocation()
  const [initial, setInitial] = useState<Menu>()
  const [home] = useState(pathname === '/')
  const [phase, setPhase] = useState<'loading' | 'ready' | 'login' | 'error'>('loading')
  const [password, setPassword] = useState('')
  const [first, setFirst] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (phase === 'login' && pathname !== '/')
      request<{ initialized: boolean }>('auth/status')
        .then((r) => setFirst(!r.initialized))
        .catch(() => setPhase('error'))
  }, [phase, pathname])
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    loadKitchen(token, home)
      .then((menu) => {
        if (live) {
          setInitial(menu)
          setPhase(menu ? 'login' : 'ready')
        }
      })
      .catch((e) => {
        if (live && e instanceof ApiError && e.status !== 401) setError(e.message)
        if (live) setPhase(e instanceof ApiError && e.status === 401 ? 'login' : 'error')
      })
    return () => {
      live = false
    }
  }, [token, attempt, home])
  useEffect(() => {
    if (phase !== 'ready') return
    let pending = false
    const refresh = () => {
      if (!document.hidden && !pending) {
        pending = true
        void (token ? refreshInvite(token) : refreshOrders())
          .catch((e) => {
            if (e instanceof ApiError && e.status === 401) setPhase('login')
          })
          .finally(() => {
            pending = false
          })
      }
    }
    const interval = setInterval(refresh, 10000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [token, phase])
  if (phase === 'ready') return children
  if (phase === 'login' && pathname === '/') return <MenuPage initial={initial} />
  const retry = () => {
    setPhase('loading')
    setAttempt((a) => a + 1)
  }
  return (
    <main className="access">
      <section>
        <Brand />
        {phase === 'login' && first !== undefined ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setError('')
              setBusy(true)
              try {
                await passkey(first ? 'first' : 'login', first ? password.trim() : undefined)
                setPassword('')
                setFirst(false)
                retry()
              } catch (e) {
                setError(describeAuthError(e))
                void request<{ initialized: boolean }>('auth/status')
                  .then((r) => setFirst(!r.initialized))
                  .catch(() => {})
              } finally {
                setBusy(false)
              }
            }}
          >
            <h1>{first ? '开启厨房' : '回到厨房'}</h1>
            {first && (
              <>
                <label>
                  初始化密码
                  <input
                    type="password"
                    autoComplete="one-time-code"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </label>
                <p className="muted">首次设置成功后，初始化密码立即失效。</p>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="btn primary full">
              <Fingerprint size={21} />
              {busy ? '等待设备验证…' : first ? '创建通行密钥' : '使用通行密钥登录'}
            </button>
          </form>
        ) : phase === 'error' ? (
          <button className="btn" onClick={retry}>
            {error || '连接失败'}，点击重试
          </button>
        ) : (
          <p>正在打开…</p>
        )}
      </section>
    </main>
  )
}
