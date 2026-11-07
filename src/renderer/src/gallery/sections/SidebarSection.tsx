/**
 * Gallery section for the two-column sidebar: Space rail (active / hover / emoji), tab column header, folder
 * rows (open / closed with count), subpages, row hover actions, the Done animation state, the new-Space
 * dialog, the rail context menu and the Space-deleted Undo toast, plus the pieces that stayed (bottom strip,
 * Archive popover, Private toggle, profile picker, tab context menu). Rendered with the real components and
 * classes; the integrator mounts it once per theme.
 */
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { ExtensionInfo } from '../../../../shared/extensions'
import type { Toast } from '../../../../shared/model'
import { IconArchive, IconChevron, IconDone, IconFolder, IconLock, IconMore, IconPlus, IconSearch, IconSplit } from '../../icons'
import { ArchivePanel } from '../../chrome/sidebar/BottomStrip'
import type { SidebarActions } from '../../chrome/sidebar/actions'
import { SidebarCtx, type SidebarCtxValue } from '../../chrome/sidebar/context'
import { MOCK_ARCHIVE, MOCK_NOW, MOCK_SNAPSHOT } from '../../chrome/sidebar/mock'
import { buildSpaceView, normalSpaces } from '../../chrome/sidebar/model'
import { PageTree } from '../../chrome/sidebar/PageTree'
import { PrivateToggle, SpaceEditor } from '../../chrome/sidebar/SpaceEditor'
import { ProfilePicker, ProfileSwitchConfirm } from '../../chrome/sidebar/ProfilePicker'
import { RailCircle, RailIconButton } from '../../chrome/sidebar/SpaceRail'
import { TabHeader } from '../../chrome/sidebar/TabHeader'
import { ToastCard } from '../../chrome/sidebar/Toasts'

const fav = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 35% 52%)"/></svg>`)}`

const noop = () => {}
const actions = new Proxy({}, { get: () => noop }) as SidebarActions

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="g-section">
      <h2 className="caps">{title}</h2>
      {children}
    </section>
  )
}

/** Real sidebar context over the mock snapshot, so real rows / header / dialog render in the gallery. */
function Demo({ children, snapshot = MOCK_SNAPSHOT, extensions = [] }: { children: ReactNode; snapshot?: typeof MOCK_SNAPSHOT; extensions?: SidebarCtxValue['extensions'] }) {
  const value = useMemo<SidebarCtxValue>(
    () => ({
      snapshot,
      actions,
      extensions,
      drag: null,
      beginDrag: noop,
      beginFolderDrag: noop,
      editing: null,
      setEditing: noop,
      openSpaceEditor: noop,
      newFolder: noop,
      openMenu: noop,
      openSnoozePicker: noop,
    }),
    [snapshot, extensions],
  )
  return <SidebarCtx.Provider value={value}>{children}</SidebarCtx.Provider>
}

interface DemoRow {
  title: string
  hue: number
  state?: string
  chevron?: 'open' | 'closed'
  count?: number
  indent?: boolean
  split?: boolean
  locked?: boolean
}

/** Static tab row with the full hover action set (⋮, lock, ✓ Done). */
function Row({ title, hue, state = '', chevron, count, indent, split }: DemoRow) {
  return (
    <div className={`sb-row title-truncate ${state}${indent ? ' indent' : ''}`}>
      {state.includes('active') && <span className="sb-marker" />}
      {chevron && (
        <span className={`sb-chevron${chevron === 'open' ? ' open' : ''}`}>
          <IconChevron />
        </span>
      )}
      <span className="sb-favicon">
        <img src={fav(hue)} alt="" />
      </span>
      <span className="sb-title">{title}</span>
      {count !== undefined && <span className="sb-count">{count}</span>}
      {split && (
        <span className="sb-split" title="In split view">
          <IconSplit />
        </span>
      )}
      <span className="sb-actions">
        <button className="sb-act sb-act-hover" title="More">
          <IconMore />
        </button>
        <button className="sb-act sb-act-hover" title="Lock">
          <IconLock />
        </button>
        <button className="sb-act sb-act-hover" title="Done">
          <IconDone />
        </button>
      </span>
    </div>
  )
}

const box: CSSProperties = { width: 'calc(var(--rail-width) + var(--space-16) * 4)', padding: 'var(--space-3)', borderRadius: 'var(--radius-card)', boxShadow: '0 0 0 1px var(--hairline)' }
const wide: CSSProperties = { ...box, width: 'calc(var(--space-16) * 5)' }

const SPACES = normalSpaces(MOCK_SNAPSHOT.spaces)
const railSnapshot = { ...MOCK_SNAPSHOT, toasts: [], sidebar: { width: 260, collapsed: false } }
const ext = (id: string, name: string, hue: number): ExtensionInfo => ({
  id: id.repeat(32),
  name,
  version: '1.0.0',
  icon: fav(hue),
  profileId: 'personal',
  enabled: true,
  pinned: false,
  pinnedSpaceIds: ['space-1'],
  allowPrivate: false,
  permissions: [],
  action: null,
})
const headerExts = [ext('a', 'Tidy Tabs', 150), ext('b', 'Price Tracker', 30)]
const schoolSnapshot = {
  ...railSnapshot,
  activeSpaceId: 'space-3',
  spaces: railSnapshot.spaces.map((s) => (s.id === 'space-3' ? { ...s, profileId: 'school' } : s)),
  settings: { ...railSnapshot.settings, sidebar: { ...railSnapshot.settings.sidebar, showSpaceNames: false } },
}
const deleted: Toast = { id: 'u', kind: 'spaceDeleted', text: 'Space “Apps” deleted', archivedIds: [], spaceId: 'space-2' }

export function SidebarSection() {
  const [priv, setPriv] = useState(true)
  const [q, setQ] = useState('')
  const items = MOCK_ARCHIVE.filter((a) => a.title.toLowerCase().includes(q.toLowerCase()))
  const view = buildSpaceView(railSnapshot, 'space-1')
  return (
    <>
      <style>{`.g-sb-static .sb-pop{position:static;animation:none}.g-sb-static .sb-menu{position:static}.g-sb-static .sb-submenu{position:absolute}.g-sb-rail .sb-rail{height:auto;padding-top:0}.g-sb-rail .sb-rail-top{display:none}.g-sb-rail .sb-rail-fill{flex:none;height:var(--space-4)}`}</style>

      <Group title="Space rail: circles (active ring · hover tooltip · drop target)">
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
          <div style={{ ...box, width: 'calc(var(--space-16) * 3)', paddingBottom: 'var(--space-8)' }} className="g-sb-rail sb-root" data-side="left">
            <nav className="sb-rail" aria-label="Spaces (circle style)">
              <div className="sb-rail-stack">
                <RailCircle space={SPACES[0]!} style="circle" active />
                <RailCircle space={SPACES[1]!} style="circle" className="force-hover show-tip" />
                <RailCircle space={SPACES[2]!} style="circle" className="drop-over" />
                <RailCircle space={{ id: 'p', name: 'Scratch', color: '#8a6a8c', private: true }} style="circle" />
                <button className="sb-rail-btn sb-rail-add" aria-label="New Space" data-tip="New Space">
                  <IconPlus />
                </button>
              </div>
              <div className="sb-rail-fill" />
              <div className="sb-rail-bottom">
                <RailIconButton icon={<IconSearch />} tip="Quick Search  ⌥⌘K" />
                <RailIconButton icon={<IconArchive />} tip="Inbox" count={2} />
              </div>
            </nav>
          </div>
          <div style={{ ...box, width: 'calc(var(--space-16) * 3)' }} className="g-sb-rail sb-root" data-side="left">
            <nav className="sb-rail" aria-label="Spaces (emoji style)">
              <div className="sb-rail-stack">
                {SPACES.map((s, i) => (
                  <RailCircle key={s.id} space={s} style="emoji" active={i === 1} />
                ))}
                <button className="sb-rail-btn sb-rail-add" aria-label="New Space">
                  <IconPlus />
                </button>
              </div>
            </nav>
          </div>
        </div>
      </Group>

      <Group title="Tab column header (back · forward · reload · Space name · + · pinned extensions · profile)">
        <div style={wide} className="sb-root g-sb-static" data-side="left">
          <div className="sb-col">
            <Demo snapshot={railSnapshot} extensions={headerExts}>
              <TabHeader />
            </Demo>
          </div>
        </div>
        <div style={wide} className="sb-root g-sb-static" data-side="left">
          <div className="sb-col">
            <Demo snapshot={schoolSnapshot}>
              <TabHeader />
            </Demo>
          </div>
        </div>
      </Group>

      <Group title="Tabs section: folders (open · closed with count), subpages, active row">
        <div style={{ ...wide, background: 'rgb(var(--bg-rgb) / var(--glass-alpha))' }} className="sb-root">
          <div className="sb-col">
            <Demo snapshot={railSnapshot}>
              <PageTree view={view} />
            </Demo>
          </div>
        </div>
      </Group>

      <Group title="Rows: subpages, hover actions (⋮ · lock · ✓), Done animation state, split">
        <div style={{ ...wide, background: 'rgb(var(--bg-rgb) / var(--glass-alpha))' }}>
          <Row title="Papers (renamed)" hue={20} chevron="open" />
          <Row title="Catastrophe theory: swallowtail" hue={140} indent />
          <Row title="ER=EPR (Maldacena, Susskind)" hue={210} indent state="active" />
          <Row title="Kerr geodesics" hue={260} chevron="closed" count={2} />
          <Row title="Hover shows ⋮, lock and ✓" hue={40} state="force-hover" />
          <Row title="Done: struck through, fading" hue={90} state="done-preview" />
          <Row title="In split view" hue={330} split />
          <div className="sb-row sb-folder" style={{ marginTop: 'var(--space-2)' }}>
            <span className="sb-chevron open">
              <IconChevron />
            </span>
            <span className="sb-favicon">
              <IconFolder />
            </span>
            <span className="sb-title">
              Mail <span className="sb-folder-count">(3 tabs)</span>
            </span>
          </div>
          <div className="sb-row drop-into" style={{ marginTop: 'var(--space-2)' }}>
            <span className="sb-favicon">
              <img src={fav(90)} alt="" />
            </span>
            <span className="sb-title">Drop target: becomes a subpage / goes into the folder</span>
          </div>
        </div>
      </Group>

      <Group title="New Space dialog (name · colour · profile incl. New profile… · Private)">
        <div style={wide} className="sb-root g-sb-static" data-side="left">
          <div className="sb-col" style={{ minHeight: 'calc(var(--space-16) * 5)' }}>
            <Demo snapshot={railSnapshot}>
              <SpaceEditor onClose={noop} />
            </Demo>
          </div>
        </div>
        <div style={box} className="g-sb-static">
          <div className="sb-pop" role="group" aria-label="New Space (Private toggle)">
            <input className="sb-input sb-pop-name" defaultValue="Scratch" />
            <PrivateToggle checked={priv} onChange={setPriv} />
          </div>
        </div>
        <div style={box} className="g-sb-static">
          <div className="sb-pop" role="group" aria-label="Space editor profile picker">
            <ProfilePicker
              profiles={[
                { id: 'personal', name: 'Personal', partition: 'persist:p', color: '#7c6cff', createdAt: 0 },
                { id: 'school', name: 'School', partition: 'persist:s', color: '#2f9e6f', createdAt: 0 },
              ]}
              value="school"
              onChange={() => {}}
            />
            <ProfileSwitchConfirm profileName="School" onConfirm={() => {}} onCancel={() => {}} />
          </div>
        </div>
        <div style={box} className="g-sb-static">
          <div className="sb-pop" role="group" aria-label="Private Space has no profile">
            <ProfilePicker profiles={[]} value="" onChange={() => {}} isPrivate />
          </div>
        </div>
      </Group>

      <Group title="Rail context menu and Space-deleted Undo toast">
        <div style={{ ...box, display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'flex-start' }} className="g-sb-static">
          <div className="sb-menu" role="menu">
            <button role="menuitem">Edit Space…</button>
            <button role="menuitem" className="danger">
              Delete Space
            </button>
          </div>
          <div className="sb-menu" role="menu">
            <button role="menuitem">New Tab</button>
            <button role="menuitem">New Folder</button>
            <button role="menuitem">Edit Space…</button>
          </div>
        </div>
        <div style={{ position: 'relative', height: 'calc(var(--space-16) + var(--space-4))' }}>
          <div className="toasts" style={{ position: 'absolute' }}>
            <ToastCard toast={deleted} actions={actions} />
          </div>
        </div>
      </Group>

      <Group title="Bottom strip (Archive, downloads) + Archive popover">
        <div style={box} className="g-sb-static">
          <div className="sb-strip" style={{ padding: 0 }}>
            <button className="sb-row sb-strip-btn active">
              <span className="sb-favicon">
                <IconArchive />
              </span>
              <span className="sb-title">Archive</span>
            </button>
          </div>
          <ArchivePanel items={items} query={q} now={MOCK_NOW} onQuery={setQ} onRestore={() => {}} onClose={() => {}} />
        </div>
      </Group>

      <Group title="Tab context menu">
        <div style={{ ...box, display: 'flex', gap: 'var(--space-2)', minHeight: 'calc(var(--space-16) * 4)' }} className="g-sb-static">
          <div className="sb-menu" role="menu">
            <button role="menuitem">Lock</button>
            <button role="menuitem">Rename</button>
            <button role="menuitem">Reset to site title</button>
            <button role="menuitem">Duplicate</button>
            <button role="menuitem">Make subpage</button>
            <div className="sb-menu-item">
              <button role="menuitem" className="sb-menu-parent" style={{ background: 'var(--hover)' }}>
                <span>Move to Space</span>
                <IconChevron />
              </button>
              <div className="sb-menu sb-submenu" role="menu">
                <button role="menuitem">🧩 Apps</button>
                <button role="menuitem">🎓 School</button>
                <button role="menuitem">Inbox</button>
              </div>
            </div>
            <button role="menuitem">New Folder with this tab</button>
            <button role="menuitem">Open in split view</button>
            <button role="menuitem">Done</button>
            <button role="menuitem" className="danger">
              Close without archiving
            </button>
          </div>
        </div>
      </Group>
    </>
  )
}
