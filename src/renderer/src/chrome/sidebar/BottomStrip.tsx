import { useCallback, useEffect, useRef, useState } from 'react'
import type { ArchivedTab } from '../../../../shared/model'
import { IconArchive, IconInbox, IconSettings, IconSnooze } from '../../icons'
import type { SnoozedItem } from './actions'
import { wakeLabel } from './snooze'
import { useSidebar } from './context'
import { useDismiss, useHold } from './menu'
import { ARCHIVE_FILTER_MS, faviconFor, inboxSpace, relativeTime, tabLabel } from './model'
import { Favicon } from './parts'
import { DownloadsIndicator } from './DownloadsIndicator'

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

/** Bottom strip: Inbox (with a count) and Archive. */
export function BottomStrip() {
  const { snapshot, actions, drag } = useSidebar()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const inbox = inboxSpace(snapshot.spaces)
  const count = inbox ? snapshot.tabs.filter((t) => t.spaceId === inbox.id && t.snoozedUntil === undefined).length : 0
  const over = !!inbox && drag?.target?.zone === 'space' && drag.target.spaceId === inbox.id

  return (
    <div className="sb-strip no-drag">
      {inbox && (
        <button
          className={'sb-row sb-strip-btn' + (snapshot.activeSpaceId === inbox.id ? ' active' : '') + (over ? ' drop-into' : '')}
          data-dnd-space={inbox.id}
          onClick={() => actions.openInbox()}
        >
          <span className="sb-favicon">
            <IconInbox />
          </span>
          <span className="sb-title">Inbox</span>
          {count > 0 && <span className="sb-count tnum">{count}</span>}
        </button>
      )}
      <button
        className={'sb-row sb-strip-btn' + (open ? ' active' : '')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="sb-favicon">
          <IconArchive />
        </span>
        <span className="sb-title">Archive</span>
      </button>
      <DownloadsIndicator />
      <button className="icon-btn sb-gear" title="Settings (⌘,)" aria-label="Settings" onClick={() => actions.openSettings()}>
        <IconSettings />
      </button>
      {open && <ArchivePopover onClose={close} />}
    </div>
  )
}
