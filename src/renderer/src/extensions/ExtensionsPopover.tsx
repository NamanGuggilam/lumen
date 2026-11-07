import { useCallback, useEffect, useState } from 'react'
import { MAX_PINNED_EXTENSIONS, type ExtensionInfo } from '../../../shared/extensions'
import type { Rect } from '../../../shared/ipc'
import { IconPin } from '../icons'
import { ExtBadge, ExtensionIcon } from './parts'
import { useExtensions } from './store'
import './extensions.css'

export const PIN_LIMIT_MESSAGE = `You can pin up to ${MAX_PINNED_EXTENSIONS} extensions. Unpin one to pin another.`

/** Presentational popover: the active profile's extensions with a pin toggle each. */
export function ExtensionsCard({
  list,
  note,
  onActivate,
  onPin,
  onManage,
}: {
  list: ExtensionInfo[]
  note?: string | null
  onActivate: (ext: ExtensionInfo, anchor: Rect) => void
  onPin: (ext: ExtensionInfo) => void
  onManage: () => void
}) {
  return (
    <div className="extmenu" role="dialog" aria-label="Extensions" data-testid="ext-menu">
      {list.length === 0 ? (
        <p className="extmenu-empty">No extensions yet. Add one from the Chrome Web Store in Settings.</p>
      ) : (
        <ul className="extmenu-list">
          {list.map((ext) => {
            const off = !ext.enabled || !!ext.blockedReason
            return (
              <li key={ext.id} className={`extmenu-row${off ? ' is-off' : ''}`} data-testid="ext-row" data-ext-id={ext.id}>
                <button
                  type="button"
                  className="extmenu-main"
                  disabled={off}
                  title={ext.blockedReason ?? ext.action?.title ?? ext.name}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    onActivate(ext, { x: r.x, y: r.y, width: r.width, height: r.height })
                  }}
                >
                  <ExtensionIcon name={ext.name} icon={ext.icon} />
                  <span className="extmenu-name">{ext.name}</span>
                  <ExtBadge ext={ext} />
                  {off && <span className="extmenu-state">{ext.blockedReason ? 'Not supported' : 'Off'}</span>}
                </button>
                <button
                  type="button"
                  className={`icon-btn extmenu-pin${ext.pinned ? ' is-on' : ''}`}
                  aria-pressed={ext.pinned}
                  aria-label={ext.pinned ? `Unpin ${ext.name}` : `Pin ${ext.name}`}
                  title={ext.pinned ? 'Unpin from the sidebar' : 'Pin to the sidebar'}
                  data-testid="ext-pin"
                  onClick={() => onPin(ext)}
                >
                  <IconPin />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {note && (
        <p className="extmenu-note" role="status" data-testid="ext-note">
          {note}
        </p>
      )}
      <button type="button" className="sb-link extmenu-manage" onClick={onManage} data-testid="ext-manage">
        Manage extensions
      </button>
    </div>
  )
}

/** Overlay container for kind 'extensions': anchored under the header icon, Esc / click-away closes. */
export function ExtensionsPopover({ anchor, onClose }: { anchor: Rect | null; onClose: () => void }) {
  const list = useExtensions((s) => s.list)
  const [note, setNote] = useState<string | null>(null)
  const api = window.browserAPI

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const pin = useCallback(
    (ext: ExtensionInfo) => {
      if (!ext.pinned && list.filter((e) => e.pinned).length >= MAX_PINNED_EXTENSIONS) return setNote(PIN_LIMIT_MESSAGE)
      setNote(null)
      void api.invoke('extensions:setPinned', { id: ext.id, pinned: !ext.pinned }).then((r) => {
        if (!r.ok) setNote(r.error || PIN_LIMIT_MESSAGE)
      })
    },
    [api, list],
  )

  const width = 256
  const a = anchor ?? { x: 0, y: 0, width: 0, height: 0 }
  const margin = 8
  const left = Math.max(margin, Math.min(a.x, window.innerWidth - width - margin))
  return (
    <div className="extmenu-pos" style={{ left, top: a.y + a.height + margin }} onMouseDown={(e) => e.stopPropagation()}>
      <ExtensionsCard
        list={list}
        note={note}
        onActivate={(ext, rect) => {
          void api.invoke('extensions:activate', { id: ext.id, anchor: rect })
        }}
        onPin={pin}
        onManage={() => {
          void api.invoke('settings:openSection', { section: 'extensions' })
          onClose()
        }}
      />
    </div>
  )
}
