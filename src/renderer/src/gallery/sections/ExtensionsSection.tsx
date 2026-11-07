/** Gallery: extensions UI (header icon + pinned icons, popover, popup card frame, permission cards, Settings block). */
import { PROXY_BLOCKED_MESSAGE, type ExtensionInfo } from '../../../../shared/extensions'
import type { SidebarActions } from '../../chrome/sidebar/actions'
import { Sidebar } from '../../chrome/sidebar'
import { MOCK_SNAPSHOT } from '../../chrome/sidebar/mock'
import { ExtensionsCard } from '../../extensions/ExtensionsPopover'
import { PermissionCard } from '../../extensions/PermissionCard'
import { ExtensionsPanel } from '../../settings/ExtensionsBlock'
import '../../extensions/extensions.css'
import '../../settings/controls.css'
import '../../settings/settings.css'

const noop = () => {}
const actions = new Proxy({}, { get: () => noop }) as SidebarActions
const snapshot = { ...MOCK_SNAPSHOT, toasts: [], sidebar: { width: 260, collapsed: false } }

const tile = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 40% 48%)"/></svg>`)}`

const mk = (id: string, name: string, hue: number, extra: Partial<ExtensionInfo> = {}): ExtensionInfo => ({
  id: id.repeat(32),
  name,
  version: '1.4.2',
  icon: tile(hue),
  profileId: 'personal',
  enabled: true,
  pinned: false,
  allowPrivate: false,
  permissions: ['Read and change your data on all websites', 'Show notifications'],
  action: null,
  ...extra,
})
const badge = (text: string) => ({ title: '', icon: null, badgeText: text, badgeColor: null, hasPopup: true })

const pinHere = ['space-1']
const tidy = mk('a', 'Tidy Tabs', 150, { pinned: true, pinnedSpaceIds: pinHere, action: badge('') })
const price = mk('b', 'Price Tracker', 30, { pinned: true, pinnedSpaceIds: pinHere, spaces: ['space-1', 'space-3'], action: badge('3') })
const reader = mk('e', 'Reader Mode', 260, { pinned: true, pinnedSpaceIds: pinHere, action: badge('new from today') })
const vpn = mk('c', 'Safe VPN', 210, { enabled: false, blockedReason: PROXY_BLOCKED_MESSAGE, permissions: ['Control your proxy settings'] })
const all = [tidy, price, reader, vpn]

const galleryScopeSpaces = [
  { id: 'space-1', name: 'Physics' },
  { id: 'space-2', name: 'Apps' },
  { id: 'space-3', name: 'School' },
]
const stage = { position: 'relative', height: 'calc(var(--space-16) * 3)', transform: 'translateZ(0)' } as const

export function ExtensionsSection() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div className="g-window shell side-left" style={{ height: 'calc(var(--space-16) * 4)' }}>
        <div className="window-glass" />
        <Sidebar snapshot={snapshot} actions={actions} extensions={all} focused />
        <main className="content-slot">
          <div className="page-card" />
        </main>
      </div>
      <div className="g-window shell side-left" style={{ height: 'calc(var(--space-16) * 2)' }}>
        <div className="window-glass" />
        <Sidebar snapshot={snapshot} actions={actions} extensions={[]} focused />
        <main className="content-slot">
          <div className="page-card" />
        </main>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', alignItems: 'flex-start' }}>
        <ExtensionsCard list={all} onActivate={noop} spaces={galleryScopeSpaces} activeSpaceId="space-1" onPinToSpace={noop} onSetSpaces={async () => ({ ok: false, error: 'Password managers must stay on in every Space.' })} onManage={noop} />
        <ExtensionsCard list={[tidy, price]} note="You can pin up to 3 extensions. Unpin one to pin another." onActivate={noop} spaces={galleryScopeSpaces} activeSpaceId="space-1" onPinToSpace={noop} onSetSpaces={async () => ({ ok: false, error: 'Password managers must stay on in every Space.' })} onManage={noop} />
        <ExtensionsCard list={[]} onActivate={noop} spaces={galleryScopeSpaces} activeSpaceId="space-1" onPinToSpace={noop} onSetSpaces={async () => ({ ok: false, error: 'Password managers must stay on in every Space.' })} onManage={noop} />
      </div>

      <div style={stage}>
        <div className="extpopup-frame" style={{ position: 'absolute', left: 'var(--space-4)', top: 'var(--space-2)', width: 'calc(var(--space-8) * 8)', height: 'calc(var(--space-16) * 2)' }}>
          <div style={{ padding: 'var(--space-4)', color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>Extension popup (native view sits here)</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', alignItems: 'flex-start' }}>
        <PermissionCard name="Fresh Notes" icon={tile(280)} version="0.9.0" permissions={['Read and change your data on all websites', 'Talk to apps on this Mac']} kind="install" onConfirm={noop} onCancel={noop} />
        <PermissionCard name="Tidy Tabs" icon={tile(150)} permissions={['Read and change your data on github.com', 'Show notifications']} kind="runtime" onConfirm={noop} onCancel={noop} />
      </div>

      <div className="st-card">
        <div className="st-row st-row-stack">
          <div className="st-row-text">
            <div className="st-label">Chrome extensions</div>
            <div className="st-desc">Add, turn on or off, pin and remove extensions for a profile.</div>
          </div>
          <ExtensionsPanel
            profiles={[
              { id: 'personal', name: 'Personal', partition: 'persist:panels', color: '#7c6cff', createdAt: 0 },
              { id: 'work', name: 'Work', partition: 'persist:work', color: '#3b82f6', createdAt: 0 },
            ]}
            profileId="personal"
            onProfile={noop}
            list={all}
            onEnable={noop}
            onPin={noop}
            onAllowPrivate={noop}
            onRemove={noop}
            input="https://chromewebstore.google.com/detail/safe-vpn/cccccccccccccccccccccccccccccccc"
            onInput={noop}
            onPreview={noop}
            preview={{ id: vpn.id, name: vpn.name, version: vpn.version, icon: vpn.icon, permissions: vpn.permissions, blockedReason: PROXY_BLOCKED_MESSAGE }}
            onInstall={noop}
            onCancelPreview={noop}
            onCheckUpdates={noop}
            updateResult="Everything is up to date."
          />
        </div>
      </div>
    </div>
  )
}
