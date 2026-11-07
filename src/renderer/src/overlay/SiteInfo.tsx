import { useCallback, useEffect, useState } from 'react'
import type { SiteInfo } from '../../../shared/ipc'
import { IconLock, IconShield, IconShieldOff } from '../icons'
import { useUi } from '../stores/ui'
import { Toggle } from '../settings/controls'
import '../settings/controls.css'
import './siteinfo.css'

const api = window.browserAPI

/** Presentational card: host, connection, blocked count, per-site switch. */
export function SiteInfoCard({
  info,
  onToggle,
  onManage,
}: {
  info: SiteInfo | null
  onToggle: (block: boolean) => void
  onManage: () => void
}) {
  if (!info) return null
  if (!info.supported)
    return (
      <div className="siteinfo" role="dialog" aria-label="Site info">
        <p className="siteinfo-note">Nothing to block on this page.</p>
      </div>
    )
  const blockingHere = info.adblockEnabled && !info.allowed
  return (
    <div className="siteinfo" role="dialog" aria-label="Site info">
      <div className="siteinfo-head">
        <span className="siteinfo-icon">{blockingHere ? <IconShield /> : <IconShieldOff />}</span>
        <span className="siteinfo-host" data-testid="siteinfo-host">
          {info.host}
        </span>
      </div>
      <div className="siteinfo-line">
        <span className="siteinfo-icon">
          <IconLock />
        </span>
        <span data-testid="siteinfo-secure">{info.secure ? 'Connection is secure' : 'Connection is not secure'}</span>
      </div>
      <div className="siteinfo-line">
        <span className="tnum" data-testid="siteinfo-blocked">
          Blocked on this page: {info.blocked}
        </span>
      </div>
      <label className="siteinfo-switch">
        <span>Block ads and trackers on {info.host}</span>
        <Toggle checked={blockingHere} disabled={!info.adblockEnabled} label={`Block ads and trackers on ${info.host}`} onChange={onToggle} />
      </label>
      {!info.adblockEnabled && <p className="siteinfo-note">Ad blocking is off in Settings.</p>}
      <button type="button" className="sb-link siteinfo-manage" onClick={onManage}>
        Manage exceptions
      </button>
    </div>
  )
}

/** Fetches the active tab's info, applies the switch, and opens Settings → Privacy. Esc closes. */
export function SiteInfoPopover({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<SiteInfo | null>(null)

  // Refetch whenever the active tab finishes loading: the count belongs to the page that just loaded.
  const loading = useUi((s) => s.state?.tabs.find((t) => t.id === s.state?.activeTabId)?.loading ?? false)
  useEffect(() => {
    if (!loading) void api.invoke('siteinfo:get', {}).then(setInfo)
  }, [loading])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const toggle = useCallback((block: boolean) => {
    setInfo((i) => (i ? { ...i, allowed: !block } : i)) // optimistic; main reloads the tab
    void api.invoke('siteinfo:setBlocking', { block }).then(setInfo)
  }, [])

  const manage = useCallback(() => {
    void api.invoke('settings:openSection', { section: 'privacy' })
    onClose()
  }, [onClose])

  return <SiteInfoCard info={info} onToggle={toggle} onManage={manage} />
}
