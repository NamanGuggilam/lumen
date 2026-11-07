import type { CSSProperties } from 'react'
import { IconBack, IconBlocks, IconClose, IconForward, IconLock, IconMax, IconMin, IconPlus, IconReload, IconShield, IconStop } from '../../icons'
import { PERSONAL_PROFILE_ID, type Profile } from '../../../../shared/profiles'
import { PinnedExtensions } from '../../extensions/PinnedExtensions'
import { headerExtensions } from '../../extensions/store'
import { useSidebar } from './context'

/** Small avatar showing which profile a Space uses (initial on the profile colour; a lock for private Spaces). */
export function ProfileAvatar({ profile, isPrivate, onClick }: { profile?: Pick<Profile, 'name' | 'color'>; isPrivate?: boolean; onClick?: () => void }) {
  const label = isPrivate ? 'Private Space: no profile' : `Profile: ${profile?.name ?? 'Personal'}`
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
 * Tab column header. Row 1: back / forward / reload (+ site info and the extensions menu).
 * Row 2: the Space name (click to edit), "+" (new tab / new folder), this Space's pinned extensions, the profile avatar.
 * `showSpaceNames` decides whether row 2 spells the name out; off, a Space-colour dot stands in (still the edit button).
 */
export function TabHeader() {
  const { snapshot, actions, extensions, openMenu, openSpaceEditor, newFolder } = useSidebar()
  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeTabId)
  const space = snapshot.spaces.find((s) => s.id === snapshot.activeSpaceId)
  const editable = !!space && space.kind !== 'inbox' && space.kind !== 'quick'
  const profile = snapshot.profiles?.find((p) => p.id === (space?.profileId ?? PERSONAL_PROFILE_ID))
  const name = space?.kind === 'inbox' ? 'Inbox' : space?.kind === 'quick' ? 'Quick Search' : (space?.name ?? '')
  const pins = headerExtensions(extensions, snapshot.activeSpaceId)

  return (
    <header className="sb-head" data-testid="tab-header">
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
          <button className="icon-btn" title="Back" aria-label="Back" disabled={!tab?.canGoBack} onClick={() => actions.back()}>
            <IconBack />
          </button>
          <button className="icon-btn" title="Forward" aria-label="Forward" disabled={!tab?.canGoForward} onClick={() => actions.forward()}>
            <IconForward />
          </button>
          {tab?.loading ? (
            <button className="icon-btn" title="Stop" aria-label="Stop" onClick={() => actions.stop()}>
              <IconStop />
            </button>
          ) : (
            <button className="icon-btn" title="Reload" aria-label="Reload" disabled={!tab} onClick={() => actions.reload()}>
              <IconReload />
            </button>
          )}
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
        </div>
      </div>
      <div className="sb-head2 no-drag">
        <button
          className={'sb-space-name' + (snapshot.settings.sidebar.showSpaceNames ? '' : ' dot-only')}
          style={{ '--dot': space?.color } as CSSProperties}
          title={editable ? 'Edit ' + name : name}
          aria-label={editable ? `Edit Space ${name}` : name}
          data-testid="space-name"
          disabled={!editable}
          onClick={() => editable && openSpaceEditor({ kind: 'edit', id: space!.id })}
        >
          <span className="sb-name-dot" />
          {snapshot.settings.sidebar.showSpaceNames && <span className="sb-name-text">{name}</span>}
        </button>
        <button
          className="icon-btn"
          title="New tab or folder"
          aria-label="New"
          aria-haspopup="menu"
          data-testid="header-plus"
          onClick={(e) =>
            openMenu(e, [
              { label: 'New Tab', onSelect: () => actions.newTab() },
              { label: 'New Folder', onSelect: () => newFolder() },
            ])
          }
        >
          <IconPlus />
        </button>
        <PinnedExtensions items={pins} onActivate={(ext, anchor) => void actions.activateExtension(ext.id, anchor)} />
        <ProfileAvatar profile={profile} isPrivate={space?.private} onClick={() => editable && openSpaceEditor({ kind: 'edit', id: space!.id })} />
      </div>
    </header>
  )
}
