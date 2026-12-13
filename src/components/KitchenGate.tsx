import { passkey, describeAuthError, fetchAuthStatus } from '../data/passkeys'
import { Fingerprint } from 'lucide-react'
import { useState, useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { connected, ApiError, request, type AuthStatus } from '../data/api'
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
  const [initialPassword, setInitialPassword] = useState('')
  const [password, setPassword] = useState('')
  const [authStatus, setAuthStatus] = useState<AuthStatus>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (phase === 'login' && pathname !== '/')
      fetchAuthStatus()
        .then(setAuthStatus)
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
    setAuthStatus(undefined)
    setPhase('loading')
    setAttempt((a) => a + 1)
  }
  const syncAuthStatus = () => {
    void fetchAuthStatus()
      .then(setAuthStatus)
      .catch(() => {})
  }
  return (
    <main className="access">
      <section>
        <Brand />
        {phase === 'login' && authStatus !== undefined ? (
          !authStatus.initialized ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                const nextPassword = password.trim()
                if (nextPassword.length < 8) {
                  setError('厨房登录密码至少需要 8 位字符')
                  return
                }
                setError('')
                setBusy(true)
                try {
                  await request('auth/setup', 'POST', {
                    initialPassword: initialPassword.trim(),
                    newPassword: nextPassword,
                  })
                  setInitialPassword('')
                  setPassword('')
                  retry()
                } catch (err) {
                  setError(describeAuthError(err))
                  syncAuthStatus()
                } finally {
                  setBusy(false)
                }
              }}
            >
              <h1>开启厨房</h1>
              <label>
                初始化密码
                <input
                  type="password"
                  autoComplete="one-time-code"
                  value={initialPassword}
                  onChange={(e) => setInitialPassword(e.target.value)}
                  required
                />
              </label>
              <label>
                设置厨房登录密码
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  placeholder="至少 8 位字符"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
              <p className="muted">
                设置密码后即可进入厨房；绑好正式域名后可在「厨房设置」绑定通行密钥。
              </p>
              {error && <p role="alert">{error}</p>}
              <button disabled={busy} className="btn primary full">
                {busy ? '正在开启…' : '开启厨房'}
              </button>
            </form>
          ) : (
            <div className="access-panel">
              <h1>回到厨房</h1>
              {authStatus.canPasswordLogin && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault()
                    setError('')
                    setBusy(true)
                    try {
                      await request('auth/login', 'POST', { password: password.trim() })
                      setPassword('')
                      retry()
                    } catch (err) {
                      setError(describeAuthError(err))
                      syncAuthStatus()
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  <label>
                    厨房登录密码
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </label>
                  {error && <p role="alert">{error}</p>}
                  <button disabled={busy} className="btn primary full">
                    {busy ? '正在登录…' : '密码登录'}
                  </button>
                </form>
              )}
              {authStatus.canPasswordLogin && authStatus.hasPasskey && (
                <div className="access-divider">
                  <span>或</span>
                </div>
              )}
              {authStatus.hasPasskey && (
                <>
                  {!authStatus.canPasswordLogin && error && <p role="alert">{error}</p>}
                  <button
                    type="button"
                    disabled={busy}
                    className={authStatus.canPasswordLogin ? 'btn full' : 'btn primary full'}
                    onClick={async () => {
                      setError('')
                      setBusy(true)
                      try {
                        await passkey('login')
                        retry()
                      } catch (err) {
                        setError(describeAuthError(err))
                        syncAuthStatus()
                      } finally {
                        setBusy(false)
                      }
                    }}
                  >
                    <Fingerprint size={21} />
                    {busy ? '等待设备验证…' : '使用通行密钥登录'}
                  </button>
                </>
              )}
              {!authStatus.canPasswordLogin && !authStatus.hasPasskey && (
                <p role="alert">当前没有可用的登录方式，请检查服务配置。</p>
              )}
            </div>
          )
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
