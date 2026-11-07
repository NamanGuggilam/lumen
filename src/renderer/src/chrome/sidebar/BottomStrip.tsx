import { useCallback, useEffect, useRef, useState } from 'react'
import type { ArchivedTab } from '../../../../shared/model'
import { DEFAULT_SHORTCUTS } from '../../../../shared/commands'
import { IconArchive, IconBlocks, IconHelp, IconSettings, IconShield, IconSnooze } from '../../icons'
import { formatAcceleratorText } from '../../settings/shortcuts'
import type { SnoozedItem } from './actions'
import { wakeLabel } from './snooze'
import { useSidebar } from './context'
import { useDismiss, useHold } from './menu'
import { ARCHIVE_FILTER_MS, faviconFor, relativeTime, tabLabel } from './model'
import { Favicon } from './parts'
import { FooterDownloads } from './DownloadsIndicator'

/** Presentational Archive popover: filter input + recent archived tabs with one-click Restore. */
export function ArchivePanel({
  items,
  query,
  now,
  onQuery,
  onRestore,
  onClose,
  snoozed = [],
  onOpenNow,
}: {
  /** Snoozed tabs, shown in a section above the archive. */
  snoozed?: SnoozedItem[]
  onOpenNow?: (id: string) => void
  items: ArchivedTab[]
  query: string
  now: number
  onQuery: (q: string) => void
  onRestore: (id: string) => void
  onClose: () => void
}) {
  return (
    <div className="sb-pop sb-archive" role="dialog" aria-label="Archive" data-edge-hold="archive">
      <input
        className="sb-input"
        autoFocus
        placeholder="Filter archive"
        aria-label="Filter archive"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onClose()
        }}
      />
      {snoozed.length > 0 && !query && (
        <div className="sb-archive-list sb-snoozed" role="group" aria-label="Snoozed">
          <span className="caps sb-section-label">Snoozed</span>
          {snoozed.map((s) => (
            <div key={s.id} className="sb-row sb-archive-row" title={s.url}>
              <Favicon url={faviconFor(s)} />
              <span className="sb-title">{tabLabel(s)}</span>
              <span className="sb-time sb-wake">
                <span className="sb-wake-icon">
                  <IconSnooze />
                </span>
                {wakeLabel(s.snoozedUntil, now)}
              </span>
              <button className="sb-link" onClick={() => onOpenNow?.(s.id)}>
                Open now
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="sb-archive-list">
        {items.length === 0 && <span className="sb-pinned-hint">{query ? 'No matches' : 'Nothing archived yet'}</span>}
        {items.map((a) => (
          <div key={a.id} className="sb-row sb-archive-row" title={a.url}>
            <Favicon url={faviconFor(a)} />
            <span className="sb-title">{tabLabel(a)}</span>
            <span className="sb-time tnum">{relativeTime(a.archivedAt, now)}</span>
            <button className="sb-link" onClick={() => onRestore(a.id)}>
              Restore
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function ArchivePopover({ onClose }: { onClose: () => void }) {
  const { actions } = useSidebar()
  const ref = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<ArchivedTab[]>([])
  const [snoozed, setSnoozed] = useState<SnoozedItem[]>([])
  const seq = useRef(0)
  const [now] = useState(() => Date.now())
  useHold('archive', true)
  useDismiss(ref, onClose)

  useEffect(() => {
    const id = ++seq.current
    const t = setTimeout(
      () => {
        void Promise.resolve(actions.listArchive(query.trim() || undefined)).then((r) => {
          if (id === seq.current) setItems(r ?? [])
        })
      },
      query ? ARCHIVE_FILTER_MS : 0,
    )
    return () => clearTimeout(t)
  }, [query, actions])

  useEffect(() => {
    void Promise.resolve(actions.listSnoozed()).then((r) => setSnoozed(r ?? []))
  }, [actions])

  const openNow = useCallback(
    async (id: string) => {
      setSnoozed((xs) => xs.filter((x) => x.id !== id))
      await actions.unsnoozeTab(id)
      void actions.activateTab(id)
      onClose()
    },
    [actions, onClose],
  )

  const restore = useCallback(
    (id: string) => {
      void actions.restoreArchived([id])
      setItems((xs) => xs.filter((x) => x.id !== id))
    },
    [actions],
  )

  return (
    <div ref={ref} className="sb-pop-anchor">
      <ArchivePanel
        items={items}
        snoozed={snoozed}
        onOpenNow={openNow}
        query={query}
        now={now}
        onQuery={setQuery}
        onRestore={restore}
        onClose={onClose}
      />
    </div>
  )
}

/**
 * Footer: a faint row of small icon buttons at the bottom of the tab column. Archive (popover), Downloads (with
 * its progress ring while something downloads), Help (keyboard shortcuts) and Settings.
 */
export function SidebarFooter() {
  const { actions, snapshot } = useSidebar()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const settingsHint = formatAcceleratorText(snapshot.settings.shortcuts?.['settings.open'] ?? DEFAULT_SHORTCUTS['settings.open'], snapshot.platform)

  return (
    <footer className="sb-foot" data-testid="sidebar-footer">
      <button
        className={'icon-btn sb-foot-btn' + (open ? ' active' : '')}
        title="Archive"
        aria-label="Archive"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="footer-archive"
        onClick={() => setOpen((o) => !o)}
      >
        <IconArchive />
      </button>
      <FooterDownloads />
      <span className="sb-spacer" />
      {/* Moved here from the top bar so it matches SigmaOS (toggle · Quick Search · Search only). */}
      <button className="icon-btn sb-foot-btn" title="Site info" aria-label="Site info" disabled={!snapshot.activeTabId} onClick={() => actions.openSiteInfo()}>
        <IconShield />
      </button>
      <button
        className="icon-btn sb-foot-btn"
        title="Extensions"
        aria-label="Extensions"
        data-testid="ext-header-btn"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          void actions.openExtensionsMenu({ x: r.x, y: r.y, width: r.width, height: r.height })
        }}
      >
        <IconBlocks />
      </button>
      <button className="icon-btn sb-foot-btn" title="Keyboard shortcuts" aria-label="Keyboard shortcuts" data-testid="footer-help" onClick={() => void actions.openSettingsSection('shortcuts')}>
        <IconHelp />
      </button>
      <button className="icon-btn sb-foot-btn" title={`Settings  ${settingsHint}`} aria-label="Settings" data-testid="footer-settings" onClick={() => void actions.openSettings()}>
        <IconSettings />
      </button>
      {open && <ArchivePopover onClose={close} />}
    </footer>
  )
}
