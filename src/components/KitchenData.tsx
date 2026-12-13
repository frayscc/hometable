import { passkey, describeAuthError } from '../data/passkeys'
import { useState } from 'react'
import { backup, connected, request } from '../data/api'
import { repository, restoreKitchen, useStore } from '../data/repository'
import { useToast } from './toast-context'

export function KitchenData() {
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const toast = useToast()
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
  return (
    <>
      {connected && (
        <>
          <h2>通行密钥</h2>
          <p className="muted">登录后五分钟内，可用另一台设备或安全密钥添加备用登录方式。</p>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              perform(async () => {
                try {
                  await passkey('add')
                  toast('备用通行密钥已添加')
                } catch (e) {
                  toast(describeAuthError(e))
                }
              })
            }
          >
            添加备用通行密钥
          </button>
          <hr />
        </>
      )}
      <h2>厨房数据</h2>
      <p className="muted">
        {connected
          ? '备份包含菜谱、照片和点单，请妥善保管。仅可导入未写入的空厨房，邀请链接将重新生成。'
          : '导出后可在新版厨房中导入，原有记录会保留。'}
      </p>
      <div className="data-actions">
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
                  const count = await repository.optimize()
                  toast(count ? '已优化 ' + count + ' 张照片' : '没有待优化的照片')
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
                  if (file)
                    void perform(async () => {
                      await restoreKitchen(JSON.parse(await file.text()))
                      location.reload()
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
                    toast('已清理 ' + result.count + ' 张照片')
                  }
                })
              }
            >
              检查闲置照片
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  await request('logout', 'POST')
                  location.replace('/settings')
                })
              }
            >
              退出登录
            </button>
          </>
        )}
      </div>
      {busy && <p role="status">正在处理，请稍候…</p>}
    </>
  )
}
