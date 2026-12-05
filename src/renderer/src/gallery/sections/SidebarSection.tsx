/**
 * Gallery section for the two-column sidebar: Space rail (colour circles by default, the Lucide icon style
 * with the tinted active square), top bar, Space header with its gear, the Space settings popover, the one list (locked rows with a lock
 * and subpages with a grip, folders, the active pill, "+ New Tab"), footer, row hover actions, the Done
 * animation state, the new-Space dialog with the icon picker, the rail context menu and the Space-deleted Undo
 * toast, plus the Archive popover, Private toggle, profile picker and tab context menu. Rendered with the real
 * components and classes; the integrator mounts it once per theme.
 */
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { ExtensionInfo } from '../../../../shared/extensions'
import type { Toast } from '../../../../shared/model'
import { IconArchive, IconChevron, IconDone, IconGrip, IconInbox, IconLock, IconMore, IconPlus, IconSplit, IconUnlock } from '../../icons'
import { ArchivePanel } from '../../chrome/sidebar/BottomStrip'
import type { SidebarActions } from '../../chrome/sidebar/actions'
import { SidebarCtx, type SidebarCtxValue } from '../../chrome/sidebar/context'
import { MOCK_ARCHIVE, MOCK_NOW, MOCK_SNAPSHOT } from '../../chrome/sidebar/mock'
import { buildSpaceView, normalSpaces } from '../../chrome/sidebar/model'
import { PageTree } from '../../chrome/sidebar/PageTree'
import { IconPicker, PrivateToggle, SpaceEditor } from '../../chrome/sidebar/SpaceEditor'
import { FavoriteTile } from '../../chrome/sidebar/Favorites'
import { UrlPillView } from '../../chrome/sidebar/UrlPill'
import { ProfilePicker, ProfileSwitchConfirm } from '../../chrome/sidebar/ProfilePicker'
import { SidebarFooter } from '../../chrome/sidebar/BottomStrip'
import { RailIconButton, RailSpace, SpaceRail } from '../../chrome/sidebar/SpaceRail'
import { SpacePane } from '../../chrome/sidebar/SwipeTrack'
import { SpaceSettingsView } from '../../chrome/sidebar/SpaceSettings'
import { SpaceHeadRow, TabHeader } from '../../chrome/sidebar/TabHeader'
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

/** Static tab row with the full hover action set (⋮, lock, ✓ Done); locked rows show the lock at the right edge. */
function Row({ title, hue, state = '', chevron, count, indent, split, locked }: DemoRow) {
  return (
    <div className={`sb-row title-truncate ${state}${indent ? ' indent' : ''}${locked ? ' locked' : ''}`}>
      {indent && (
        <span className="sb-grip">
          <IconGrip />
        </span>
      )}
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
        {locked ? (
          <button className="sb-act sb-act-lock" title="Locked. Click to unlock">
            <span className="sb-lock-shut">
              <IconLock />
            </span>
            <span className="sb-lock-open">
              <IconUnlock />
            </span>
          </button>
        ) : (
          <>
            <button className="sb-act sb-act-hover" title="Lock">
              <IconLock />
            </button>
            <button className="sb-act sb-act-hover" title="Done">
              <IconDone />
            </button>
          </>
        )}
      </span>
    </div>
  )
}

const box: CSSProperties = { width: 'calc(var(--rail-width) + var(--space-16) * 4)', padding: 'var(--space-3)', borderRadius: 'var(--radius-card)', boxShadow: '0 0 0 1px var(--hairline)' }
const wide: CSSProperties = { ...box, width: 'calc(var(--space-16) * 5)' }

const SPACES = normalSpaces(MOCK_SNAPSHOT.spaces)
const mkSpace = (id: string, name: string, color: string, icon: string) => ({ id, name, color, icon, order: 0, createdAt: 0, partition: 'persist:' + id })
/** A rail like the reference: mic, work, leaf, school, briefcase. */
const RAIL_SPACES = [
  mkSpace('r1', 'Voice', '#b9848c', 'lucide:mic'),
  mkSpace('r2', 'Work', '#c2a878', 'lucide:briefcase'),
  mkSpace('r3', 'Physics', '#6b7f99', 'lucide:flask-conical'),
  mkSpace('r4', 'Reading', '#8a9a7b', 'lucide:leaf'),
  mkSpace('r5', 'School', '#b5735a', 'lucide:graduation-cap'),
]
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
const privateSnapshot = {
  ...railSnapshot,
  activeSpaceId: 'space-2',
  spaces: railSnapshot.spaces.map((s) => (s.id === 'space-2' ? { ...s, private: true } : s)),
}
const kn = railSnapshot.tabs.find((t) => t.title === 'kn-isco: issue #4')!
const subpageActive = { ...railSnapshot, activeTabId: kn.id }
const gext = (id: string, name: string, hue: number, pinned: boolean): ExtensionInfo => ({ ...ext(id, name, hue), pinnedSpaceIds: pinned ? ['space-1'] : [] })
const SETTINGS_STATES: { key: string; props: Omit<Parameters<typeof SpaceSettingsView>[0], 'onReset' | 'onSeparate' | 'onIncognito' | 'onUnpin' | 'onPin' | 'onConfirm' | 'onCancelConfirm'> }[] = [
  { key: 'none', props: { space: SPACES[0]!, separate: false, extensions: [] } },
  { key: 'pinned', props: { space: SPACES[0]!, separate: true, profileName: 'Physics', extensions: [gext('a', 'Tidy Tabs', 150, true), gext('b', 'Price Tracker', 30, true), gext('c', 'Dark Reader', 260, false)], initialAdding: false } },
  { key: 'adding', props: { space: SPACES[0]!, separate: false, extensions: [gext('a', 'Tidy Tabs', 150, true), gext('b', 'Price Tracker', 30, false), gext('c', 'Dark Reader', 260, false)], initialAdding: true } },
  { key: 'incognito-warn', props: { space: SPACES[0]!, separate: false, extensions: [], confirm: 'incognito' } },
  { key: 'incognito', props: { space: { ...SPACES[1]!, private: true }, separate: false, extensions: [] } },
  { key: 'reset', props: { space: SPACES[0]!, separate: true, profileName: 'Physics', extensions: [gext('a', 'Tidy Tabs', 150, true)], confirm: 'reset' } },
]
const mkFav = (id: string, title: string, hue: number, extra: Partial<Parameters<typeof FavoriteTile>[0]['fav']> = {}) => ({
  id,
  title,
  url: `https://${title.toLowerCase().replace(/\W+/g, '')}.com/`,
  faviconUrl: fav(hue),
  away: false,
  audible: false,
  tabId: null as string | null,
  ...extra,
})
const FAVS = [mkFav('f1', 'Mail', 20, { tabId: 't1' }), mkFav('f2', 'Calendar', 210), mkFav('f3', 'Notes', 90, { tabId: 't3', away: true }), mkFav('f4', 'Figures', 330), mkFav('f5', 'Music', 270, { tabId: 't5', audible: true }), mkFav('f6', 'News', 150)]
const noopBack = () => {}
/** Live tiles: unread count from the title, loading, playing (speaker; pause on hover), paused. */
const LIVE_FAVS = [
  mkFav('l1', 'Mail', 20, { tabId: 't1', badge: 3 }),
  mkFav('l2', 'Chat', 210, { tabId: 't2', badge: 128 }),
  mkFav('l3', 'Docs', 90, { tabId: 't3', loading: true }),
  mkFav('l4', 'Music', 270, { tabId: 't4', audible: true, media: { title: 'Clair de Lune', artist: 'Debussy', playing: true } }),
  mkFav('l5', 'Radio', 330, { tabId: 't5', audible: true, media: { title: 'Evening show', playing: true } }),
  mkFav('l6', 'Video', 150, { tabId: 't6', media: { title: 'Lecture 7', playing: false } }),
]
const deleted: Toast = { id: 'u', kind: 'spaceDeleted', text: 'Space “Apps” deleted', archivedIds: [], spaceId: 'space-2' }

/** Mid-swipe: the current Space 40% of the way out, the next one sliding in beside it, the rail square between the two. */
function SwipeDemo({ progress }: { progress: number }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const list = normalSpaces(railSnapshot.spaces)
  const next = list[1]!
  const cur = list[0]!
  const curView = buildSpaceView(railSnapshot, cur.id)
  useLayoutEffect(() => {
    const track = trackRef.current
    const ind = rootRef.current?.querySelector<HTMLElement>('.sb-rail-ind')
    const btns = [...(rootRef.current?.querySelectorAll<HTMLElement>('.sb-rail-stack [data-space-id]') ?? [])]
    if (!track || !ind || btns.length < 2) return
    track.style.transform = `translate3d(${-progress * track.clientWidth}px, 0, 0)`
    const step = btns[1]!.offsetTop - btns[0]!.offsetTop
    ind.style.transform = `translate3d(0, ${btns[0]!.offsetTop + progress * step}px, 0)`
    ind.style.setProperty('--dot', `color-mix(in srgb, ${cur.color} ${(1 - progress) * 100}%, ${next.color})`)
  }, [progress, cur.color, next.color])
  return (
    <Demo snapshot={railSnapshot}>
      <div ref={rootRef} style={{ ...box, width: 'calc(var(--space-16) * 5)', height: 'calc(var(--space-16) * 7)' }} className="sb-root glass-surface" data-side="left" data-swiping="1">
        <SpaceRail />
        <div className="sb-col">
          <TabHeader />
          <div className="sb-swipe">
            <div className="sb-track" ref={trackRef}>
              <SpaceHeadRow />
              <div className="sb-body">
                <div className="sb-pane">
                  <PageTree view={curView} />
                </div>
              </div>
              <SpacePane space={next} role="next" />
            </div>
          </div>
        </div>
      </div>
    </Demo>
  )
}

export function SidebarSection() {
  const [priv, setPriv] = useState(true)
  const [q, setQ] = useState('')
  const items = MOCK_ARCHIVE.filter((a) => a.title.toLowerCase().includes(q.toLowerCase()))
  const view = buildSpaceView(railSnapshot, 'space-1')
  const viewSubActive = buildSpaceView(subpageActive, 'space-1')
  return (
    <>
      <style>{`.g-sb-static .sb-pop{position:static;animation:none}.g-sb-static .sb-menu{position:static}.g-sb-static .sb-submenu{position:absolute}.g-sb-rail .sb-rail{height:auto;padding-top:0}.g-sb-rail .sb-rail-top{display:none}.g-sb-rail .sb-rail-fill{flex:none;height:var(--space-4)}.g-gear-on .sb-gear-btn{opacity:1}.g-list .sb-scroll{overflow:visible}.g-sb-static .sb-root,.sb-root.g-sb-static,.sb-root.g-list{height:auto}.g-sb-static .sb-foot{position:relative}`}</style>

      <Group title="Space rail: colour circles (default; active one raised) and the icon style (monochrome glyphs) · hover tooltip · drop target · Inbox below +">
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
          <div style={{ ...box, width: 'calc(var(--space-16) * 3)' }} className="g-sb-rail sb-root" data-side="left">
            <nav className="sb-rail" aria-label="Spaces (icon style)">
              <div className="sb-rail-stack">
                {RAIL_SPACES.map((sp, i) => (
                  <RailSpace key={sp.id} space={sp} style="icon" active={i === 2} className={i === 1 ? 'force-hover show-tip' : i === 3 ? 'drop-over' : ''} />
                ))}
                <RailSpace space={{ id: 'p', name: 'Scratch', color: '#8a6a8c', private: true }} style="icon" />
                <button className="sb-rail-btn sb-rail-add" aria-label="New Space">
                  <IconPlus />
                </button>
                <RailIconButton icon={<IconInbox />} tip="Inbox" count={2} />
              </div>
            </nav>
          </div>
          <div style={{ ...box, width: 'calc(var(--space-16) * 3)' }} className="g-sb-rail sb-root" data-side="left">
            <nav className="sb-rail" aria-label="Spaces (circle style)">
              <div className="sb-rail-stack">
                {RAIL_SPACES.slice(0, 4).map((sp, i) => (
                  <RailSpace key={sp.id} space={sp} style="circle" active={i === 0} />
                ))}
                <button className="sb-rail-btn sb-rail-add" aria-label="New Space">
                  <IconPlus />
                </button>
              </div>
            </nav>
          </div>
        </div>
      </Group>

      <Group title="URL pill (secure: lock · not secure: warning · no page) between the top bar and Favorites">
        <div style={wide} className="sb-root g-sb-static" data-side="left">
          <div className="sb-col">
            <UrlPillView info={{ domain: 'howtogeek.com', secure: true }} />
            <UrlPillView info={{ domain: 'example.com', secure: false }} />
            <UrlPillView info={null} />
            <UrlPillView info={{ domain: 'lemonde.fr', secure: true }} translate={{ state: 'offer', from: 'fr' }} onTools={() => {}} onTranslate={() => {}} />
            <UrlPillView info={{ domain: 'lemonde.fr', secure: true }} translate={{ state: 'translated' }} onTools={() => {}} onTranslate={() => {}} />
            <UrlPillView info={{ domain: 'arxiv.org', secure: true }} onTools={() => {}} />
          </div>
        </div>
      </Group>

      <Group title="Favorites: one row · two rows (active ring · away shows Back to <domain> · audio) · hover tooltip · drop target · empty drop zone">
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={wide} className="sb-root g-sb-static g-fav" data-side="left">
            <div className="sb-col">
              <div className="sb-favs-wrap">
                <div className="sb-favs" aria-label="Favorites (live: unread 3 · 99+ · loading · playing · pause on hover · paused)">
                  {LIVE_FAVS.map((f, i) => (
                    <FavoriteTile key={f.id} fav={f} onMedia={noopBack} className={i === 4 ? 'g-fav-media-hover' : ''} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div style={wide} className="sb-root g-sb-static g-fav" data-side="left">
            <div className="sb-col">
              <div className="sb-favs-wrap">
                <div className="sb-favs" aria-label="Favorites (one row)">
                  {FAVS.slice(0, 3).map((f, i) => (
                    <FavoriteTile key={f.id} fav={f} active={i === 0} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div style={wide} className="sb-root g-sb-static g-fav" data-side="left">
            <div className="sb-col">
              <div className="sb-favs-wrap">
                <div className="sb-favs" aria-label="Favorites (two rows)">
                  {FAVS.map((f, i) => (
                    <FavoriteTile key={f.id} fav={f} active={i === 2} className={i === 2 ? 'force-hover' : ''} onBack={noopBack} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div style={{ ...wide, paddingBottom: 'var(--space-8)' }} className="sb-root g-sb-static g-fav" data-side="left">
            <div className="sb-col">
              <div className="sb-favs-wrap">
                <div className="sb-favs" aria-label="Favorites (hover tooltip)">
                  {FAVS.slice(0, 3).map((f, i) => (
                    <FavoriteTile key={f.id} fav={f} className={i === 1 ? 'force-hover show-tip' : ''} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div style={wide} className="sb-root g-sb-static g-fav" data-side="left">
            <div className="sb-col">
              <div className="sb-favs-wrap">
                <div className="sb-favs drop-over" aria-label="Favorites (drop target)">
                  {FAVS.slice(0, 3).map((f, i) => (
                    <FavoriteTile key={f.id} fav={f} className={i === 1 ? 'insert-before' : ''} />
                  ))}
                </div>
              </div>
              <div className="sb-favs-wrap">
                <div className="sb-favs-empty drop-over">
                  <IconPlus />
                  <span>Drop a tab to add a favorite</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Group>

      <Group title="Top bar (sidebar toggle · site info · extensions · Quick Search · search) and Space header (name, icon, hover gear)">
        <div style={wide} className="sb-root g-sb-static g-gear-on" data-side="left">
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
        <div style={wide} className="sb-root g-sb-static" data-side="left">
          <div className="sb-col">
            <Demo snapshot={privateSnapshot}>
              <TabHeader />
            </Demo>
          </div>
        </div>
      </Group>

      <Group title="Space settings popover (Preferences · Pinned extensions · Reset)">
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'flex-start' }} className="g-sb-static">
          {SETTINGS_STATES.map((st) => (
            <div key={st.key} style={wide} className="sb-root">
              <div className="sb-col">
                <SpaceSettingsView {...st.props} onReset={noop} onSeparate={noop} onIncognito={noop} onUnpin={noop} onPin={noop} onConfirm={noop} onCancelConfirm={noop} onEdit={noop} onOpenImport={noop} />
              </div>
            </div>
          ))}
        </div>
      </Group>

      <Group title="The one list: locked rows (lock at the right) with subpages (grip), folders (open · closed with count), active pill, + New Tab">
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ ...wide, background: 'rgb(var(--bg-rgb) / var(--glass-alpha))' }} className="sb-root g-list">
            <div className="sb-col">
              <Demo snapshot={railSnapshot}>
                <PageTree view={view} />
              </Demo>
            </div>
          </div>
          <div style={{ ...wide, background: 'rgb(var(--bg-rgb) / var(--glass-alpha))' }} className="sb-root g-list">
            <div className="sb-col">
              <Demo snapshot={subpageActive}>
                <PageTree view={viewSubActive} />
              </Demo>
            </div>
          </div>
        </div>
      </Group>

      <Group title="Two-finger Space swipe, mid-gesture (column follows the fingers, next Space beside it, rail square between the two)">
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <SwipeDemo progress={0.4} />
        </div>
      </Group>

      <Group title="Footer (Archive · Downloads · Help · Settings)">
        <div style={wide} className="sb-root g-sb-static" data-side="left">
          <div className="sb-col">
            <Demo snapshot={railSnapshot}>
              <SidebarFooter />
            </Demo>
          </div>
        </div>
      </Group>

      <Group title="Rows: subpages, hover actions (⋮ · lock · ✓), Done animation state, split">
        <div style={{ ...wide, background: 'rgb(var(--bg-rgb) / var(--glass-alpha))' }}>
          <Row title="Locked: lock at the right edge, open lock on hover" hue={200} locked />
          <Row title="Locked and active" hue={200} locked state="active" />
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

      <Group title="New Space dialog (name · colour circles · searchable Lucide icon picker with Automatic · profile incl. New profile… · Private)">
        <div style={wide} className="sb-root g-sb-static" data-side="left">
          <div className="sb-col" style={{ minHeight: 'calc(var(--space-16) * 5)' }}>
            <Demo snapshot={railSnapshot}>
              <SpaceEditor onClose={noop} />
            </Demo>
          </div>
        </div>
        <div style={wide} className="g-sb-static">
          <div className="sb-pop" role="group" aria-label="Icon picker with search (filtered by a keyword)">
            <IconPicker value="lucide:dumbbell" onChange={noop} initialQuery="fitness" />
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

      <Group title="Archive popover">
        <div style={box} className="g-sb-static">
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
                <button role="menuitem">Apps</button>
                <button role="menuitem">School</button>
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
