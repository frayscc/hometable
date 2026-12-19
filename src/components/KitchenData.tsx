import { SecurityTools } from './SecurityTools'
import { clearEditorDrafts } from '../data/editorDrafts'
import { passkey, describeAuthError, fetchAuthStatus } from '../data/passkeys'
import { useCallback, useEffect, useState } from 'react'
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
  location.replace('/settings')
}

export function KitchenData() {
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
  }, [version])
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
    setVersion((n) => n + 1)
    toast(skippedDemo ? `备份已导入，已跳过 ${skippedDemo} 张不可用的示例照片` : '备份已导入')
  }
  return (
    <>
      {connected && (
        <>
          <h2>通行密钥</h2>
          {isWorkersDev && (
            <p className="auth-note">
              当前正在使用 workers.dev
              临时域名，通行密钥会绑定到当前域名。建议先绑定正式自定义域名，再添加通行密钥。
            </p>
          )}
          <p className="muted">
            {authStatus?.hasPasskey
              ? '登录后五分钟内，可用另一台设备或安全密钥添加备用登录方式。'
              : '绑定通行密钥后，可在当前设备或安全密钥上免密登录厨房（需在登录后五分钟内操作）。'}
          </p>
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
          <SecurityTools logout={logout} status={authStatus} refreshAuth={refreshAuth} />
          <hr />
          <h2>登录密码</h2>
          <p className="muted">
            改密后其他设备需重新登录。绑定当前域名的通行密钥后，可关闭密码登录。
          </p>
          <form
            className="auth-form"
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
                当前密码（若距登录超过 5 分钟需填写）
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
                        await request('owner/password-policy', 'POST', { passwordEnabled: false })
                        await refreshAuth()
                        toast('已关闭密码登录，仅允许通行密钥登录')
                      })
                    }
                  >
                    仅允许通行密钥登录（关闭密码登录）
                  </button>
                  {!authStatus.hasPasskey && (
                    <p className="muted">请先绑定至少一个通行密钥，再关闭密码登录。</p>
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
                        await request('owner/password-policy', 'POST', { passwordEnabled: true })
                        await refreshAuth()
                        toast('已开启密码登录')
                      })
                    }
                  >
                    开启密码登录
                  </button>
                  {!authStatus.hasPassword && (
                    <p className="muted">请先在上方设置登录密码，再开启密码登录。</p>
                  )}
                </>
              )}
            </div>
          )}
          <hr />
        </>
      )}
      <h2>厨房数据</h2>
      <p className="muted">
        {connected
          ? '备份包含菜谱、照片和点单，请妥善保管。导入备份时邀请链接将重新生成。'
          : '导出后可在新版厨房中导入，原有记录会保留。'}
      </p>
      {storage?.photoBytes !== undefined && storage.freeBytes !== undefined && (
        <p className="muted">
          照片占用 {space(storage.photoBytes)} · 磁盘可用 {space(storage.freeBytes)}
        </p>
      )}
      <div className="data-actions">
        {!!storage?.point && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => perform(() => backup(store, true))}
          >
            下载上次覆盖前的备份
          </button>
        )}
        <button className="btn" disabled={busy} onClick={() => perform(() => backup(store))}>
          导出备份
        </button>
        {connected && (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  const { processed, remaining } = await repository.optimize()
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
            <label className="btn">
              导入备份
              <input
                type="file"
                accept=".json"
                hidden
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
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  const scan = (remove: boolean) =>
                    request<{ count: number }>('owner/unused-photos', 'POST', { remove })
                  const { count } = await scan(false)
                  if (!count) return toast('没有可清理的照片')
                  if (
                    window.confirm(
                      '删除 ' + count + ' 张上传超过 7 天且未被引用的照片？删除后无法撤销。',
                    )
                  ) {
                    const result = await scan(true)
                    setVersion((n) => n + 1)
                    toast('已清理 ' + result.count + ' 张照片')
                  }
                })
              }
            >
              检查闲置照片
            </button>
            <button className="btn" disabled={busy} onClick={() => perform(logout)}>
              退出登录
            </button>
          </>
        )}
      </div>
      {busy && <p role="status">正在处理，请稍候…</p>}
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
