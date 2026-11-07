import { useState, type CSSProperties } from 'react'
import { DEFAULT_SHORTCUTS } from '../../../../shared/commands'
import { PERSONAL_PROFILE_ID, type Profile } from '../../../../shared/profiles'
import { IconBlocks, IconClose, IconLock, IconMax, IconMin, IconPanelLeft, IconQuick, IconSearch, IconSettings, IconShield } from '../../icons'
import { PinnedExtensions } from '../../extensions/PinnedExtensions'
import { headerExtensions } from '../../extensions/store'
import { formatAcceleratorText } from '../../settings/shortcuts'
import { useSidebar } from './context'
import { FavoritesGrid } from './Favorites'
import { RenameInput } from './parts'
import { SpaceGlyph } from './spaceIcons'
import { UrlPill } from './UrlPill'

/** Small avatar showing which profile a Space uses (initial on the profile colour; a lock for private Spaces). */
export function ProfileAvatar({ profile, isPrivate, onClick }: { profile?: Pick<Profile, 'name' | 'color'>; isPrivate?: boolean; onClick?: () => void }) {
  const label = isPrivate ? 'Incognito Space: no profile' : `Profile: ${profile?.name ?? 'Personal'}`
  return (
    <button
      type="button"
      className={'sb-avatar' + (isPrivate ? ' private' : '')}
      style={{ '--swatch': profile?.color } as CSSProperties}
      title={label}
      aria-label={label}
      data-testid="profile-avatar"
      onClick={onClick}
    >
      {isPrivate ? <IconLock /> : (profile?.name ?? 'P').trim().charAt(0).toUpperCase()}
    </button>
  )
}

/**
 * Top bar (traffic lights row): sidebar toggle after the lights; site info, extensions, Quick Search and the
 * ⌘T palette on the right. Back / forward / reload live on ⌘[ ⌘] ⌘R and the page context menu.
 */
export function TopBar() {
  const { snapshot, actions } = useSidebar()
  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeTabId)
  const quick = snapshot.spaces.find((s) => s.kind === 'quick')
  const { shortcuts } = snapshot.settings
  const hint = (id: 'sidebar.toggle' | 'space.quickSearch' | 'tab.new') => formatAcceleratorText(shortcuts?.[id] ?? DEFAULT_SHORTCUTS[id], snapshot.platform)
  return (
    <div className="sb-top">
      {snapshot.platform === 'darwin' ? (
        <div className="sb-traffic" />
      ) : (
        <div className="sb-win no-drag">
          <button className="icon-btn" title="Minimize" onClick={() => actions.windowControl('minimize')}>
            <IconMin />
          </button>
          <button className="icon-btn" title="Maximize" onClick={() => actions.windowControl('maximize')}>
            <IconMax />
          </button>
          <button className="icon-btn sb-win-close" title="Close" onClick={() => actions.windowControl('close')}>
            <IconClose />
          </button>
        </div>
      )}
      <div className="sb-nav no-drag">
        <button
          className="icon-btn"
          title={`Sidebar: pin or auto-hide  ${hint('sidebar.toggle')}`}
          aria-label="Toggle sidebar"
          data-testid="sidebar-toggle"
          onClick={() => actions.toggleSidebar()}
        >
          <IconPanelLeft />
        </button>
      </div>
      <span className="sb-spacer" />
      <div className="sb-nav no-drag">
        <button className="icon-btn" title="Site info" aria-label="Site info" disabled={!tab} onClick={() => actions.openSiteInfo()}>
          <IconShield />
        </button>
        <button
          className="icon-btn"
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
        <button
          className={'icon-btn' + (quick && snapshot.activeSpaceId === quick.id ? ' active' : '')}
          title={`Quick Search  ${hint('space.quickSearch')}`}
          aria-label="Quick Search"
          data-testid="top-quick"
          onClick={() => actions.toggleQuickSearch()}
        >
          <IconQuick />
        </button>
        <button className="icon-btn" title={`Search or new tab  ${hint('tab.new')}`} aria-label="Search" data-testid="top-search" onClick={() => actions.openPalette()}>
          <IconSearch />
        </button>
      </div>
    </div>
  )
}

/**
 * Tab column header: the top bar, the URL pill, the Favorites grid (shared by every Space of the profile), then the Space header row (big Space name, its icon, pinned extensions,
 * the profile avatar when it isn't Personal, and a gear on hover that opens the Space settings popover).
 * `showSpaceNames` decides whether the row spells the name out; off, only the icon shows.
 */
export function TabHeader() {
  const { snapshot, actions, extensions, openSpaceEditor } = useSidebar()
  const space = snapshot.spaces.find((s) => s.id === snapshot.activeSpaceId)
  const editable = !!space && space.kind !== 'inbox' && space.kind !== 'quick'
  const profile = snapshot.profiles?.find((p) => p.id === (space?.profileId ?? PERSONAL_PROFILE_ID))
  const name = space?.kind === 'inbox' ? 'Inbox' : space?.kind === 'quick' ? 'Quick Search' : (space?.name ?? '')
  const pins = headerExtensions(extensions, snapshot.activeSpaceId)
  const [renaming, setRenaming] = useState(false)
  const showName = snapshot.settings.sidebar.showSpaceNames
  const separate = !!space && !space.private && !!space.profileId && space.profileId !== PERSONAL_PROFILE_ID

  return (
    <header className="sb-head" data-testid="tab-header">
      <TopBar />
      <UrlPill />
      <FavoritesGrid />
      <div className="sb-head2 no-drag" style={{ '--dot': space?.color } as CSSProperties}>
        {renaming && space ? (
          <RenameInput
            initial={name}
            label="Space name"
            onCommit={(v) => {
              setRenaming(false)
              const next = v.trim()
              if (next && next !== name) void actions.updateSpace(space.id, { name: next })
            }}
            onCancel={() => setRenaming(false)}
          />
        ) : (
          <button
            className="sb-space-name"
            title={editable ? 'Rename ' + name : name}
            aria-label={editable ? `Rename Space ${name}` : name}
            data-testid="space-name"
            disabled={!editable}
            onClick={() => editable && setRenaming(true)}
          >
            {showName && <span className="sb-name-text">{name}</span>}
            {space && <SpaceGlyph space={space} className="sb-head-glyph" />}
          </button>
        )}
        <PinnedExtensions items={pins} onActivate={(ext, anchor) => void actions.activateExtension(ext.id, anchor)} />
        {editable && (separate || space?.private) && (
          <ProfileAvatar profile={profile} isPrivate={space?.private} onClick={() => space && openSpaceEditor({ kind: 'settings', id: space.id })} />
        )}
        {editable && (
          <button
            className="icon-btn sb-gear-btn"
            title="Space settings"
            aria-label="Space settings"
            aria-haspopup="dialog"
            data-testid="space-gear"
            onClick={() => space && openSpaceEditor({ kind: 'settings', id: space.id })}
          >
            <IconSettings />
          </button>
        )}
      </div>
    </header>
  )
}
