import { ChevronDown } from 'lucide-react'
import { Modal } from './ui'
import { useEffect, useState } from 'react'
import { request, type AuthStatus } from '../data/api'
import { useToast } from './toast-context'

interface Devices {
  keys: { id: string; name: string; domain: string; created: number; lastUsed: number | null }[]
  sessions: { id: string; device: string | null; expires: number; current: number }[]
  hasRecovery: boolean
}

const confirmations = {
  remove: { title: '移除密钥？', detail: '使用它登录的其他设备将退出。', submit: '移除密钥' },
  signoutAll: {
    title: '退出全部设备？',
    detail: '包含当前设备，所有设备都需重新登录。',
    submit: '全部退出',
  },
  recovery: { title: '重新生成恢复码？', detail: '之前的恢复码会立即失效。', submit: '重新生成' },
}
type Action =
  | { action: 'rename'; id: string; name: string }
  | { action: 'remove'; id: string }
  | { action: 'recovery' | 'signoutAll' }

const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('zh-CN')

export function SecurityTools({
  status,
  refreshAuth,
  logout,
}: {
  logout: () => Promise<void>
  status?: AuthStatus
  refreshAuth: () => Promise<void>
}) {
  const [pending, setPending] = useState<Action>()
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Devices>()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const toast = useToast()
  useEffect(() => {
    if (!open) return
    let live = true
    request<Devices>('owner/devices')
      .then((d) => {
        if (live) {
          setData(d)
          setFailed(false)
        }
      })
      .catch((e) => {
        if (live) {
          toast(e.message)
          setFailed(true)
        }
      })
    return () => {
      live = false
    }
  }, [open, status, reload, toast])

  async function update(action: string, id?: string, name?: string) {
    setBusy(true)
    try {
      const res = await request<{ code?: string }>('owner/devices', 'POST', { action, id, name })
      setPending(undefined)
      if (action === 'signoutAll') return await logout()
      if (res.code) setCode(res.code)
      if (action === 'remove') await refreshAuth()
      setReload((n) => n + 1)
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败，请重试')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <details
        className="security-tools"
        onToggle={(e) => {
          setOpen(e.currentTarget.open)
          if (!e.currentTarget.open) {
            setFailed(false)
            setCode('')
            setData(undefined)
          }
        }}
      >
        <summary>
          登录设备与恢复码 <ChevronDown size={18} />
        </summary>
        {open && failed && (
          <button
            className="text-link"
            onClick={() => {
              setFailed(false)
              setReload((n) => n + 1)
            }}
          >
            重新加载设备
          </button>
        )}
        {open && !failed && !data && <p role="status">正在读取登录设备…</p>}
        {open && data && (
          <>
            <p className="muted">请在登录后 5 分钟内管理设备和恢复码。</p>
            {data.keys.map((key, i) => (
              <div className="security-row" key={key.id}>
                <span>
                  {key.name || '通行密钥 ' + (i + 1)} · {key.domain || '域名待验证'}
                  <br />
                  <span className="muted">
                    {key.lastUsed
                      ? '上次使用 ' + date(key.lastUsed)
                      : '添加于 ' + date(key.created)}
                  </span>
                </span>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => setPending({ action: 'rename', id: key.id, name: key.name })}
                >
                  重命名
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => setPending({ action: 'remove', id: key.id })}
                >
                  移除密钥
                </button>
              </div>
            ))}
            {data.sessions.map((s) => (
              <div className="security-row" key={s.id}>
                <span>
                  {s.device || '已登录设备'}
                  {s.current ? '（当前）' : ''}
                  <br />
                  <span className="muted">{date(s.expires)} 到期</span>
                </span>
                {!s.current && (
                  <button className="btn" disabled={busy} onClick={() => update('signout', s.id)}>
                    退出该设备
                  </button>
                )}
              </div>
            ))}
            {data.sessions.length > 1 && (
              <div className="security-row">
                <button className="btn" disabled={busy} onClick={() => update('signoutOthers')}>
                  退出其他设备
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => setPending({ action: 'signoutAll' })}
                >
                  退出全部设备
                </button>
              </div>
            )}
            <div className="security-row">
              {code ? (
                <>
                  <span role="status">
                    仅显示一次，请离线保存。
                    <br />
                    <code>{code}</code>
                  </span>
                  <button className="btn" onClick={() => setCode('')}>
                    已保存
                  </button>
                </>
              ) : (
                <>
                  <span>
                    {data.hasRecovery ? '已有一次性恢复码' : '无法登录时，可用恢复码重设密码。'}
                  </span>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      data.hasRecovery
                        ? setPending({ action: 'recovery' })
                        : void update('recovery')
                    }
                  >
                    {data.hasRecovery ? '重新生成恢复码' : '生成恢复码'}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </details>
      {pending?.action === 'rename' ? (
        <Modal title="重命名通行密钥" onClose={() => setPending(undefined)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (pending.name.trim()) void update('rename', pending.id, pending.name.trim())
            }}
          >
            <label>
              密钥名称（最多 30 字）
              <input
                value={pending.name}
                maxLength={30}
                disabled={busy}
                onChange={(e) => setPending({ ...pending, name: e.target.value })}
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setPending(undefined)}
              >
                取消
              </button>
              <button className="btn primary" disabled={busy || !pending.name.trim()}>
                保存名称
              </button>
            </div>
          </form>
        </Modal>
      ) : (
        pending && (
          <Modal title={confirmations[pending.action].title} onClose={() => setPending(undefined)}>
            <p>{confirmations[pending.action].detail}</p>
            <div className="modal-actions">
              <button className="btn" disabled={busy} onClick={() => setPending(undefined)}>
                取消
              </button>
              <button
                className="btn danger"
                disabled={busy}
                onClick={() => update(pending.action, 'id' in pending ? pending.id : undefined)}
              >
                {confirmations[pending.action].submit}
              </button>
            </div>
          </Modal>
        )
      )}
    </>
  )
}
