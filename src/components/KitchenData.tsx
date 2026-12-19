import { ArrowDownToLine, ArrowUpFromLine, LogOut } from 'lucide-react'
import { clearRecipeBrowse } from '../data/recipeBrowse'
import { SecurityTools } from './SecurityTools'
import { clearEditorDrafts } from '../data/editorDrafts'
import { passkey, describeAuthError, fetchAuthStatus } from '../data/passkeys'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { backup, connected, request, type AuthStatus } from '../data/api'
import { repository, restoreKitchen, useStore, hasKitchenData } from '../data/repository'
import type { Store } from '../types'
import { Modal } from './ui'
import { useToast } from './toast-context'

type StorageStatus = { point: number | null; photoBytes?: number; freeBytes?: number }
function space(bytes: number) {
  return bytes < 1024 ** 3
    ? Math.ceil(bytes / 1024 ** 2) + ' MB'
    : (bytes / 1024 ** 3).toFixed(1) + ' GB'
}
function counts(data: Store) {
  return [
    data.recipes.length + ' 道菜',
    data.feasts.length + ' 场家宴',
    data.orders.length + ' 笔点单',
    data.recipes.reduce((n, r) => n + r.photos.length, 0) + ' 张菜品照片',
  ].join(' · ')
}

async function logout() {
  await request('logout', 'POST')
  await clearEditorDrafts()
  clearRecipeBrowse()
  location.replace('/settings')
}

export function KitchenData({ children }: { children?: ReactNode }) {
  const [unused, setUnused] = useState(0)
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [authStatus, setAuthStatus] = useState<AuthStatus>()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [pendingRestore, setPendingRestore] = useState<{ data: Store; reviewed: Store }>()
  const [storage, setStorage] = useState<StorageStatus>()
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!connected) return
    let live = true
    request<StorageStatus>('owner/storage')
      .then((s) => {
        if (live) setStorage(s)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [version, store.avatar])
  const toast = useToast()
  const isWorkersDev =
    typeof window !== 'undefined' && window.location.hostname.endsWith('.workers.dev')
  const refreshAuth = useCallback(async () => {
    if (!connected) return
    try {
      setAuthStatus(await fetchAuthStatus())
    } catch {
      /* Auth status is optional when offline or unauthenticated. */
    }
  }, [])
  useEffect(() => {
    if (!connected) return
    let live = true
    fetchAuthStatus()
      .then((status) => {
        if (live) setAuthStatus(status)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  async function perform(operation: () => Promise<void>) {
    setBusy(true)
    try {
      await operation()
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }
  async function runRestore(data: Store, overwrite: boolean, reviewed = store) {
    const { skippedDemo } = await restoreKitchen(data, overwrite, reviewed)
    await clearEditorDrafts()
    clearRecipeBrowse()
    setVersion((n) => n + 1)
    toast(skippedDemo ? `备份已导入，已跳过 ${skippedDemo} 张不可用的示例照片` : '备份已导入')
  }

  const scan = (remove: boolean) =>
    request<{ count: number }>('owner/unused-photos', 'POST', { remove })
  return (
    <>
      {connected && (
        <section id="security" className="settings-section" aria-labelledby="security-title">
          <h2 id="security-title">账号安全</h2>
          <div>
            <div className="settings-row">
              <div>
                <h3>通行密钥</h3>
                {isWorkersDev && (
                  <p className="auth-note">
                    密钥会绑定到当前 workers.dev 域名，建议先设置正式域名。
                  </p>
                )}
                <p className="muted">
                  {authStatus?.hasPasskey
                    ? '登录后 5 分钟内，可添加其他设备或安全密钥。'
                    : '登录后 5 分钟内绑定，可用面容、指纹或安全密钥登录。'}
                </p>
              </div>
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  perform(async () => {
                    try {
                      const hasPasskey = Boolean(authStatus?.hasPasskey)
                      await passkey('add')
                      await refreshAuth()
                      toast(hasPasskey ? '备用通行密钥已添加' : '通行密钥已绑定')
                    } catch (e) {
                      toast(describeAuthError(e))
                    }
                  })
                }
              >
                {authStatus?.hasPasskey ? '添加备用通行密钥' : '绑定通行密钥'}
              </button>
            </div>
            <SecurityTools logout={logout} status={authStatus} refreshAuth={refreshAuth} />
            <div className="settings-row password-settings">
              <h3>登录密码</h3>
              <p className="muted">改密后其他设备需重新登录。</p>
              <form
                className="auth-form settings-fields"
                onSubmit={(e) => {
                  e.preventDefault()
                  const next = newPassword.trim()
                  if (next.length < 8) {
                    toast('新密码至少需要 8 位字符')
                    return
                  }
                  void perform(async () => {
                    await request('owner/password', 'POST', {
                      currentPassword: currentPassword.trim() || undefined,
                      newPassword: next,
                    })
                    setCurrentPassword('')
                    setNewPassword('')
                    await refreshAuth()
                    toast('登录密码已更新')
                  })
                }}
              >
                {authStatus?.hasPassword && (
                  <label>
                    当前密码 <span className="muted">登录超过 5 分钟需填</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  新登录密码
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    placeholder="至少 8 位字符"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </label>
                <button className="btn" disabled={busy}>
                  {authStatus?.hasPassword ? '修改登录密码' : '设置登录密码'}
                </button>
              </form>
              {authStatus && (
                <div className="auth-policy">
                  {authStatus.passwordEnabled ? (
                    <>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy || !authStatus.hasPasskey}
                        onClick={() =>
                          perform(async () => {
                            await request('owner/password-policy', 'POST', {
                              passwordEnabled: false,
                            })
                            await refreshAuth()
                            toast('已关闭密码登录，仅允许通行密钥登录')
                          })
                        }
                      >
                        仅允许通行密钥登录（关闭密码登录）
                      </button>
                      {!authStatus.hasPasskey && (
                        <p className="muted">先绑定通行密钥，才能关闭密码登录。</p>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy || !authStatus.hasPassword}
                        onClick={() =>
                          perform(async () => {
                            await request('owner/password-policy', 'POST', {
                              passwordEnabled: true,
                            })
                            await refreshAuth()
                            toast('已开启密码登录')
                          })
                        }
                      >
                        开启密码登录
                      </button>
                      {!authStatus.hasPassword && (
                        <p className="muted">设置密码后可开启密码登录。</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
            <button
              className="text-link settings-logout"
              disabled={busy}
              onClick={() => perform(logout)}
            >
              <LogOut size={16} />
              退出登录
            </button>
          </div>
        </section>
      )}
      <section id="data" className="settings-section" aria-labelledby="data-title">
        <h2 id="data-title">数据管理</h2>
        <div>
          <div className="settings-row">
            <div>
              <h3>厨房数据</h3>
              <p className="muted">
                {connected
                  ? '备份含照片和点单，请妥善保管。导入后需重发邀请。'
                  : '可将备份导入新版厨房，保留这里的记录。'}
              </p>
            </div>
            <div className="data-actions">
              <button className="btn" disabled={busy} onClick={() => perform(() => backup(store))}>
                <ArrowDownToLine size={17} />
                导出备份
              </button>
              {connected && (
                <label className="btn settings-file">
                  <ArrowUpFromLine size={17} />
                  导入备份
                  <input
                    type="file"
                    accept=".json"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.currentTarget.files?.[0]
                      e.currentTarget.value = ''
                      if (!file) return
                      void perform(async () => {
                        const { validateBackup } = await import('../data/validateBackup')
                        const data = await validateBackup(JSON.parse(await file.text()))
                        if (hasKitchenData()) {
                          setPendingRestore({ data, reviewed: store })
                          return
                        }
                        await runRestore(data, false)
                      })
                    }}
                  />
                </label>
              )}
            </div>
          </div>
          {!!storage?.point && (
            <div className="settings-row">
              <p className="muted">
                覆盖时间 · {new Date(storage.point * 1000).toLocaleString('zh-CN')}
              </p>
              <button
                className="text-link"
                disabled={busy}
                onClick={() => perform(() => backup(store, true))}
              >
                <ArrowDownToLine size={17} />
                下载上次覆盖前的备份
              </button>
            </div>
          )}
          {connected && (
            <div className="settings-row">
              <div>
                <h3>照片管理</h3>
                {storage?.photoBytes !== undefined && storage.freeBytes !== undefined && (
                  <p className="muted">
                    照片占用 {space(storage.photoBytes)} · 磁盘可用 {space(storage.freeBytes)}
                  </p>
                )}
              </div>
              <div className="data-actions">
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    perform(async () => {
                      const { processed, remaining } = await repository.optimize()
                      if (processed) setVersion((n) => n + 1)
                      toast(
                        !processed
                          ? '没有待优化的照片'
                          : remaining
                            ? `已优化 ${processed} 张照片，还有 ${remaining} 张待优化`
                            : `已优化 ${processed} 张照片，全部完成`,
                      )
                    })
                  }
                >
                  优化旧照片
                </button>

                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    perform(async () => {
                      const { count } = await scan(false)
                      if (!count) return toast('没有可清理的照片')
                      setUnused(count)
                    })
                  }
                >
                  检查闲置照片
                </button>
              </div>
            </div>
          )}
          {children}
          {busy && <p role="status">正在处理，请稍候…</p>}
        </div>
      </section>
      {unused > 0 && (
        <Modal title="清理闲置照片？" onClose={() => setUnused(0)}>
          <p>将删除 {unused} 张上传超过 7 天且未被引用的照片。删除后无法撤销。</p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setUnused(0)}>
              取消
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => {
                setUnused(0)
                void perform(async () => {
                  const result = await scan(true)
                  setVersion((n) => n + 1)
                  toast('已清理 ' + result.count + ' 张照片')
                })
              }}
            >
              确认清理
            </button>
          </div>
        </Modal>
      )}
      {pendingRestore && (
        <Modal title="覆盖当前厨房数据？" onClose={() => setPendingRestore(undefined)}>
          <p>
            {pendingRestore.reviewed.kitchenName || pendingRestore.reviewed.host} ·{' '}
            {counts(pendingRestore.reviewed)}
          </p>
          <p>
            将换成 {pendingRestore.data.kitchenName || pendingRestore.data.host} ·{' '}
            {counts(pendingRestore.data)}
          </p>
          <p className="muted">
            原邀请链接会失效，本机草稿会清空。系统只保留最近一次覆盖前的备份。
          </p>
          <div className="modal-actions">
            <button className="btn" disabled={busy} onClick={() => setPendingRestore(undefined)}>
              取消
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => {
                const target = pendingRestore
                setPendingRestore(undefined)
                void perform(() => runRestore(target.data, true, target.reviewed))
              }}
            >
              确认覆盖
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
