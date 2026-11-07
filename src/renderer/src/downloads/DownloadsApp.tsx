import { useEffect, useState } from 'react'
import { useTheme } from '../theme'
import { useDownloads } from './store'
import { DownloadRow } from './DownloadRow'

const api = window.browserAPI

export function DownloadsApp() {
  useTheme()
  const items = useDownloads((s) => s.items)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [])
  useEffect(() => setNow(Date.now()), [items])

  const open = async (id: string, confirmed = false) => {
    const r = await api.invoke('downloads:open', { id, confirmed })
    setConfirmId(r === 'needs-confirm' ? id : null)
  }

  return (
    <div className="dl-page">
      <header className="dl-header">
        <h1 className="dl-title">Downloads</h1>
        <button
          type="button"
          className="btn btn-ghost st-small"
          disabled={items.every((d) => d.state === 'progressing')}
          onClick={() => void api.invoke('downloads:clear')}
        >
          Clear list
        </button>
      </header>
      <div className="dl-list">
        {items.length === 0 && <p className="dl-empty">Nothing downloaded yet.</p>}
        {items.map((d) => (
          <DownloadRow
            key={d.id}
            entry={d}
            now={now}
            confirming={confirmId === d.id}
            onOpen={() => void open(d.id)}
            onConfirmOpen={() => void open(d.id, true)}
            onDismissConfirm={() => setConfirmId(null)}
            onShow={() => void api.invoke('downloads:show', { id: d.id })}
            onCancel={() => void api.invoke('downloads:cancel', { id: d.id })}
            onRetry={() => void api.invoke('downloads:retry', { id: d.id })}
            onRemove={() => void api.invoke('downloads:remove', { id: d.id })}
          />
        ))}
      </div>
    </div>
  )
}
