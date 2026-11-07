/**
 * Gallery section for the SigmaOS-model sidebar pieces: Space row, page tree (subpages, collapsed parent,
 * renamed row, split indicator, Lock/Done hover), bottom strip, Archive popover, Private toggle, context menu
 * with the Move to Space flyout. Rendered with the real classes/components; the integrator mounts it once per theme.
 */
import { useState, type CSSProperties, type ReactNode } from 'react'
import { IconArchive, IconChevron, IconDone, IconInbox, IconLock, IconPlus, IconSplit } from '../../icons'
import { ArchivePanel } from '../../chrome/sidebar/BottomStrip'
import { MOCK_ARCHIVE, MOCK_NOW } from '../../chrome/sidebar/mock'
import { PrivateToggle } from '../../chrome/sidebar/SpaceEditor'
import { ProfilePicker, ProfileSwitchConfirm } from '../../chrome/sidebar/ProfilePicker'

const fav = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 35% 52%)"/></svg>`)}`

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="g-section">
      <h2 className="caps">{title}</h2>
      {children}
    </section>
  )
}

interface DemoRow {
  title: string
  hue: number
  state?: string
  chevron?: 'open' | 'closed'
  count?: number
  indent?: boolean
  split?: boolean
}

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

const box: CSSProperties = { width: 280, padding: 'var(--space-3)', borderRadius: 'var(--radius-card)', boxShadow: '0 0 0 1px var(--hairline)' }

export function SidebarSection() {
  const [priv, setPriv] = useState(true)
  const [q, setQ] = useState('')
  const items = MOCK_ARCHIVE.filter((a) => a.title.toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <style>{`.g-sb-static .sb-pop{position:static;animation:none}.g-sb-static .sb-menu{position:static}.g-sb-static .sb-submenu{position:absolute}`}</style>
      <Group title="Sidebar — Space row">
        <div style={box} className="g-sb-static">
          <div className="sb-spacebar" style={{ padding: 0 }}>
            <div className="sb-dots">
              {[
                { icon: '⚛️', color: '#6b7f99', active: true },
                { icon: '🧩', color: '#8a9a7b' },
                { icon: '🎓', color: '#b5735a' },
              ].map((s) => (
                <button
                  key={s.icon}
                  className={`sb-dot has-emoji${s.active ? ' active' : ''}`}
                  style={{ '--dot': s.color } as CSSProperties}
                >
                  <span className="sb-dot-emoji">{s.icon}</span>
                </button>
              ))}
              <button className="icon-btn sb-dot-add" style={{ opacity: 1 }}>
                <IconPlus />
              </button>
            </div>
            <button className="sb-space-name">Physics</button>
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

      <Group title="Sidebar — page tree">
        <div style={{ ...box, background: 'rgb(var(--bg-rgb) / var(--glass-alpha))' }}>
          <Row title="Papers (renamed)" hue={20} chevron="open" />
          <Row title="Catastrophe theory: swallowtail" hue={140} indent />
          <Row title="ER=EPR (Maldacena, Susskind)" hue={210} indent state="active" />
          <Row title="Kerr geodesics" hue={260} chevron="closed" count={2} />
          <Row title="Hover — Lock and Done" hue={40} state="force-hover" />
          <Row title="In split view" hue={330} split />
          <div className="sb-tail">
            <button className="sb-row sb-newtab">
              <span className="sb-favicon">
                <IconPlus />
              </span>
              <span className="sb-title">New page</span>
            </button>
          </div>
          <div className="sb-row drop-into" style={{ marginTop: 'var(--space-2)' }}>
            <span className="sb-favicon">
              <img src={fav(90)} alt="" />
            </span>
            <span className="sb-title">Drop target — becomes a subpage</span>
          </div>
        </div>
      </Group>

      <Group title="Sidebar — bottom strip + Archive">
        <div style={box} className="g-sb-static">
          <div className="sb-strip" style={{ padding: 0 }}>
            <button className="sb-row sb-strip-btn">
              <span className="sb-favicon">
                <IconInbox />
              </span>
              <span className="sb-title">Inbox</span>
              <span className="sb-count tnum">2</span>
            </button>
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

      <Group title="Sidebar — context menu">
        <div style={{ ...box, display: 'flex', gap: 'var(--space-2)', minHeight: 260 }} className="g-sb-static">
          <div className="sb-menu" role="menu">
            <button role="menuitem">Lock</button>
            <button role="menuitem">Rename</button>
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
