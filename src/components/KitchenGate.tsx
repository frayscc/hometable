import { useState, useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { connected, ApiError, request } from '../data/api'
import { loadKitchen, refreshOrders, refreshInvite } from '../data/repository'
import { Brand } from './Layout'

export function KitchenGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const token = pathname.match(/^\/invite\/([^/]+)/)?.[1] ?? ''
  if (!connected) return children
  return (
    <Access key={token} token={token}>
      {children}
    </Access>
  )
}

function Access({ token, children }: { token: string; children: ReactNode }) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'login' | 'error'>('loading')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    loadKitchen(token)
      .then(() => {
        if (live) setPhase('ready')
      })
      .catch((e) => {
        if (live) setPhase(e instanceof ApiError && e.status === 401 ? 'login' : 'error')
      })
    return () => {
      live = false
    }
  }, [token, attempt])
  useEffect(() => {
    if (phase !== 'ready') return
    const refresh = () => {
      if (!document.hidden)
        void (token ? refreshInvite(token) : refreshOrders()).catch((e) => {
          if (e instanceof ApiError && e.status === 401) setPhase('login')
        })
    }
    const interval = setInterval(refresh, 10000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', refresh)
    }
  }, [token, phase])
  if (phase === 'ready') return children
  const retry = () => {
    setPhase('loading')
    setAttempt((a) => a + 1)
  }
  return (
    <main className="access">
      <section>
        <Brand />
        {phase === 'login' ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setError('')
              try {
                await request('login', 'POST', { password })
                setPassword('')
                retry()
              } catch (e) {
                setError(e instanceof Error ? e.message : '登录失败')
              }
            }}
          >
            <h1>回到厨房</h1>
            <label>
              厨房密码
              <input
                autoComplete="current-password"
                autoFocus
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="btn primary full">进入厨房</button>
          </form>
        ) : phase === 'error' ? (
          <button className="btn" onClick={retry}>
            连接失败，点击重试
          </button>
        ) : (
          <p>正在打开…</p>
        )}
      </section>
    </main>
  )
}
