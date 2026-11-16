/**
 * Page tools: the card under the ⋯ by the address (⌥⌘P), like Arc's and Vivaldi's page menus. The site and its
 * settings, quick actions (translate, find, Ask Claude, Read Later), zoom, your extensions (open one, add the one
 * whose Chrome Web Store page you're on, get more), then the page commands with their shortcuts.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { COMMANDS, DEFAULT_SHORTCUTS, type CommandId } from '../../../shared/commands'
import { parseWebStoreInput, type ExtensionInfo, type InstallPreview } from '../../../shared/extensions'
import type { Rect } from '../../../shared/ipc'
import { urlPillInfo } from '../../../shared/favorites'
import { isTranslatedUrl, languageName, originalUrl } from '../../../shared/translate'
import { ExtensionIcon } from '../extensions/parts'
import { PermissionCard } from '../extensions/PermissionCard'
import { useExtensions } from '../extensions/store'
import {
  IconAsk,
  IconDevtools,
  IconDownload,
  IconLink,
  IconLock,
  IconMin,
  IconPlus,
  IconPrint,
  IconReadLaterAdd,
  IconSave,
  IconSearch,
  IconSettings,
  IconShield,
  IconSource,
  IconStore,
  IconTranslate,
  IconVolume,
  IconVolumeOff,
  IconWarning,
} from '../icons'
import { formatAcceleratorText } from '../settings/shortcuts'
import { useUi } from '../stores/ui'
import './pageTools.css'

const api = window.browserAPI
export const WEB_STORE_URL = 'https://chromewebstore.google.com/'

export interface PageToolsModel {
  url: string
  /** Page language offered for translation ("fr"), from the tab. */
  translateFrom: string | null
  muted: boolean
  zoom: number
  extensions: ExtensionInfo[]
  /** The extension whose Chrome Web Store page is open, when it isn't installed yet. */
  storeId: string | null
  shortcut(id: CommandId): string
}

export interface PageToolsActions {
  run(id: CommandId): void
  siteSettings(): void
  zoom(delta: -1 | 0 | 1): void
  mute(muted: boolean): void
  activateExtension(ext: ExtensionInfo, anchor: Rect): void
  getExtensions(): void
  manageExtensions(): void
  /** Preview installing the store page's extension (permissions), then install on confirm. */
  previewInstall(): Promise<{ ok: true; preview: InstallPreview } | { ok: false; error: string }>
  install(id: string): Promise<{ ok: boolean; error?: string }>
}

const QUICK: { id: CommandId; label: string; Icon: () => ReactElement }[] = [
  { id: 'page.translate', label: 'Translate', Icon: IconTranslate },
  { id: 'find.open', label: 'Find', Icon: IconSearch },
  { id: 'page.askClaude', label: 'Ask Claude', Icon: IconAsk },
  { id: 'tab.readLater', label: 'Read Later', Icon: IconReadLaterAdd },
]

const COMMAND_ROWS: { id: CommandId; Icon: () => ReactElement }[] = [
  { id: 'page.print', Icon: IconPrint },
  { id: 'page.save', Icon: IconSave },
  { id: 'downloads.open', Icon: IconDownload },
  { id: 'page.viewSource', Icon: IconSource },
  { id: 'page.devtools', Icon: IconDevtools },
  { id: 'settings.open', Icon: IconSettings },
]

/** Presentational card (the gallery renders it with fixed data). */
export function PageToolsCard({ m, a, onDone }: { m: PageToolsModel; a: PageToolsActions; onDone: () => void }) {
  const translated = isTranslatedUrl(m.url)
  const site = urlPillInfo(translated ? originalUrl(m.url) : m.url)
  const web = /^https?:/i.test(m.url)
  const [install, setInstall] = useState<{ preview?: InstallPreview; error?: string; busy?: boolean } | null>(null)
  // Close first, then act: an action that opens its own overlay (Find, Site settings) must not be closed by the card.
  const act = (fn: () => void) => () => {
    onDone()
    fn()
  }
  const translateLabel = translated ? 'Original' : 'Translate'
  const translateTitle = translated ? 'Show the original page' : m.translateFrom ? `Translate from ${languageName(m.translateFrom)}` : 'Translate this page'

  if (install?.preview || install?.error) {
    const p = install.preview
    return (
      <div className="pt-card" role="dialog" aria-label="Add extension" data-testid="page-tools">
        {p ? (
          <PermissionCard
            autoFocus
            name={p.name}
            icon={p.icon}
            version={p.version}
            permissions={p.permissions}
            kind="install"
            blockedReason={p.blockedReason}
            busy={install.busy}
            error={install.error}
            onConfirm={() => {
              setInstall({ ...install, busy: true, error: undefined })
              void a.install(p.id).then((r) => (r.ok ? onDone() : setInstall({ preview: p, error: r.error ?? 'Could not add this extension.' })))
            }}
            onCancel={() => setInstall(null)}
          />
        ) : (
          <p className="pt-error" role="alert">
            {install.error}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="pt-card" role="dialog" aria-label="Page tools" data-testid="page-tools">
      <div className="pt-site">
        <span className={`pt-site-icon${site && !site.secure ? ' warn' : ''}`}>{site ? site.secure ? <IconLock /> : <IconWarning /> : <IconShield />}</span>
        <span className="pt-site-name" title={m.url}>
          {site?.domain ?? 'New tab'}
          {translated && <span className="pt-site-note"> · translated</span>}
        </span>
        <button className="icon-btn" title={`Copy link (${m.shortcut('url.copy')})`} aria-label="Copy link" disabled={!web} onClick={act(() => a.run('url.copy'))} data-testid="pt-copy">
          <IconLink />
        </button>
        <button className="icon-btn" title="Site settings" aria-label="Site settings" disabled={!web} onClick={act(a.siteSettings)} data-testid="pt-site-settings">
          <IconShield />
        </button>
      </div>

      <div className="pt-quick">
        {QUICK.map(({ id, label, Icon }) => (
          <button
            key={id}
            className={`pt-tile${id === 'page.translate' && (translated || m.translateFrom) ? ' is-hot' : ''}`}
            disabled={!web}
            title={id === 'page.translate' ? translateTitle : `${COMMANDS[id].label} (${m.shortcut(id)})`}
            data-testid={`pt-${id}`}
            onClick={act(() => a.run(id))}
          >
            <Icon />
            <span>{id === 'page.translate' ? translateLabel : label}</span>
          </button>
        ))}
      </div>

      <div className="pt-row pt-zoom">
        <span className="pt-label">Zoom</span>
        <button className="icon-btn" aria-label="Zoom out" title={`Zoom out (${m.shortcut('zoom.out')})`} disabled={!web} onClick={() => a.zoom(-1)} data-testid="pt-zoom-out">
          <IconMin />
        </button>
        <button className="pt-zoom-value" title={`Actual size (${m.shortcut('zoom.reset')})`} disabled={!web || m.zoom === 100} onClick={() => a.zoom(0)} data-testid="pt-zoom-value">
          {m.zoom}%
        </button>
        <button className="icon-btn" aria-label="Zoom in" title={`Zoom in (${m.shortcut('zoom.in')})`} disabled={!web} onClick={() => a.zoom(1)} data-testid="pt-zoom-in">
          <IconPlus />
        </button>
      </div>

      <div className="pt-section">
        <p className="caps pt-head">Extensions</p>
        {m.extensions.length > 0 ? (
          <ul className="pt-exts">
            {m.extensions.map((ext) => {
              const off = !ext.enabled || !!ext.blockedReason
              return (
                <li key={ext.id}>
                  <button
                    className="pt-ext"
                    disabled={off}
                    title={ext.blockedReason ?? ext.action?.title ?? ext.name}
                    data-testid="pt-ext"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect()
                      a.activateExtension(ext, { x: r.x, y: r.y, width: r.width, height: r.height })
                    }}
                  >
                    <ExtensionIcon name={ext.name} icon={ext.icon} />
                    <span className="pt-ext-name">{ext.name}</span>
                    {off && <span className="pt-ext-state">{ext.blockedReason ? 'Not supported' : 'Off'}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="pt-empty">No extensions yet.</p>
        )}
        {m.storeId && (
          <button
            className="btn btn-primary pt-add"
            data-testid="pt-add-extension"
            onClick={() => {
              setInstall({ busy: true })
              void a.previewInstall().then((r) => setInstall(r.ok ? { preview: r.preview } : { error: r.error }))
            }}
          >
            Add this extension to Lumen
          </button>
        )}
        <div className="pt-links">
          <button className="sb-link" onClick={act(a.getExtensions)} data-testid="pt-get-extensions">
            <IconStore /> Chrome Web Store
          </button>
          <button className="sb-link" onClick={act(a.manageExtensions)} data-testid="pt-manage-extensions">
            Manage
          </button>
        </div>
      </div>

      <ul className="pt-list">
        <li>
          <button className="pt-cmd" disabled={!web} onClick={() => a.mute(!m.muted)} data-testid="pt-mute">
            {m.muted ? <IconVolume /> : <IconVolumeOff />}
            <span className="pt-cmd-label">{m.muted ? 'Unmute Tab' : 'Mute Tab'}</span>
          </button>
        </li>
        {COMMAND_ROWS.map(({ id, Icon }) => (
          <li key={id}>
            <button className="pt-cmd" disabled={!web && id !== 'downloads.open' && id !== 'settings.open'} onClick={act(() => a.run(id))} data-testid={`pt-${id}`}>
              <Icon />
              <span className="pt-cmd-label">{COMMANDS[id].label}</span>
              <kbd className="pt-kbd">{m.shortcut(id)}</kbd>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Overlay container for kind 'pageTools': anchored under the ⋯ (or the page's corner), Esc / click-away closes. */
export function PageToolsLayer({ anchor, onClose }: { anchor: Rect | null; onClose: () => void }) {
  const state = useUi((s) => s.state)
  const extensions = useExtensions((s) => s.list)
  const [zoom, setZoom] = useState(100)
  const refreshZoom = useCallback(() => void Promise.resolve(api.invoke('pagetools:zoom')).then((z) => typeof z === 'number' && setZoom(z)), [])
  useEffect(() => refreshZoom(), [refreshZoom])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const tab = state?.tabs.find((t) => t.id === state.activeTabId)
  const url = tab?.url ?? ''
  const storeId = (() => {
    try {
      if (new URL(url).hostname !== 'chromewebstore.google.com') return null
    } catch {
      return null
    }
    const id = parseWebStoreInput(url)
    return id && !extensions.some((e) => e.id === id) ? id : null
  })()
  const platform = state?.platform ?? 'darwin'
  const m: PageToolsModel = {
    url,
    translateFrom: tab?.translateFrom ?? null,
    muted: !!tab?.muted,
    zoom,
    extensions,
    storeId,
    shortcut: (id) => formatAcceleratorText(state?.settings.shortcuts?.[id] ?? DEFAULT_SHORTCUTS[id], platform),
  }
  const a: PageToolsActions = {
    run: (id) => void api.invoke('command:run', { id }),
    siteSettings: () => void api.invoke('siteinfo:open'),
    zoom: (d) => void Promise.resolve(api.invoke('command:run', { id: d < 0 ? 'zoom.out' : d > 0 ? 'zoom.in' : 'zoom.reset' })).then(refreshZoom),
    mute: (muted) => tab && void api.invoke('tab:mute', { tabId: tab.id, muted }),
    activateExtension: (ext, rect) => void api.invoke('extensions:activate', { id: ext.id, anchor: rect }),
    getExtensions: () => void api.invoke('tab:create', { url: WEB_STORE_URL }),
    manageExtensions: () => void api.invoke('settings:openSection', { section: 'extensions' }),
    previewInstall: () => api.invoke('extensions:installPreview', { input: url }),
    install: (id) => api.invoke('extensions:install', { id }),
  }

  const width = 300
  const margin = 8
  const at = anchor ?? { x: margin, y: margin, width: 0, height: 0 }
  const left = Math.max(margin, Math.min(at.x, window.innerWidth - width - margin))
  return (
    // data-edge-hold: opened from the floating sidebar, the card keeps it revealed while open.
    <div className="overlay-root" data-edge-hold="menu" onMouseDown={onClose}>
      <div className="pt-pos" style={{ left, top: Math.min(at.y + at.height + margin, window.innerHeight - margin * 4), width }} onMouseDown={(e) => e.stopPropagation()}>
        <PageToolsCard m={m} a={a} onDone={onClose} />
      </div>
    </div>
  )
}
