import type { Recipe, Feast } from '../types'
import { Modal } from './ui'

export function DraftConflict({
  message,
  draft,
  discard,
  close,
}: {
  message: string
  draft: Recipe | Feast
  discard: () => Promise<void>
  close: () => void
}) {
  function download() {
    const data = JSON.stringify(draft, (key, value) => (key === 'token' ? undefined : value), 2)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
    link.download = 'HomeTable-未保存草稿.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  return (
    <Modal title="这份记录有更新" onClose={close}>
      <p>{message}</p>
      <p>可先下载草稿留作对照，再载入最新记录。草稿含私人内容，请妥善保管。</p>
      <div className="modal-actions">
        <button className="btn" type="button" onClick={close}>
          保留草稿
        </button>
        <button className="btn" type="button" onClick={download}>
          下载草稿
        </button>
        <button
          className="btn danger"
          type="button"
          onClick={async () => {
            await discard()
            location.reload()
          }}
        >
          放弃草稿并重新加载
        </button>
      </div>
    </Modal>
  )
}
