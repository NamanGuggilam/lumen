/**
 * /design-gallery — dev-only page that renders every UI component in light and
 * dark, side by side, using the real components and class names. Open with
 * `LUMEN_GALLERY=1 npm run dev`. Screenshots: `node scripts/gallery-shot.mjs`.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Toast } from '../../../shared/model'
import { Greeting } from '../chrome/Greeting'
import { ErrorSection } from './sections/ErrorSection'
import { DownloadsSection } from './sections/DownloadsSection'
import { ExtensionsSection } from './sections/ExtensionsSection'
import { EdgeSection } from './sections/EdgeSection'
import { OnboardingSection } from './sections/OnboardingSection'
import { PaletteSection } from './sections/PaletteSection'
import { PanelSection } from './sections/PanelSection'
import { PageToolsSection } from './sections/PageToolsSection'
import { PeekSection } from './sections/PeekSection'
import { PermissionSection } from './sections/PermissionSection'
import { PasswordsSection } from './sections/PasswordsSection'
import { FindSection } from './sections/FindSection'
import { SiteInfoSection } from './sections/SiteInfoSection'
import { SnoozeSection } from './sections/SnoozeSection'
import { ProfilesDemo, SettingsSection } from './sections/SettingsSection'
import { SidebarSection } from './sections/SidebarSection'
import { SplitSection } from './sections/SplitSection'
import { Sidebar } from '../chrome/sidebar'
import type { SidebarActions } from '../chrome/sidebar/actions'
import { MOCK_SNAPSHOT } from '../chrome/sidebar/mock'
import { TabStrip } from '../chrome/tabstrip/TabStrip'
import { ContinueList, ExtraSection, NowPlayingCard, OutlineList } from '../chrome/sidebar/Extras'
import { SPACE_PALETTE } from '../../../shared/model'
import { ToastCard } from '../chrome/sidebar/Toasts'
import { IconBack, IconCheck, IconClose, IconCopy, IconDone, IconForward, IconGlobe, IconReload, IconVolume } from '../icons'
import '../styles/base.css'
import '../chrome/chrome.css'
import '../overlay/overlay.css'
import './gallery.css'

const noop = () => {}
const actions = new Proxy({}, { get: () => noop }) as SidebarActions
const snapshot = { ...MOCK_SNAPSHOT, toasts: [], sidebar: { width: 260, collapsed: false } }
const toast: Toast = { id: 't', kind: 'archived', text: '3 tabs archived', archivedIds: [] }
const googleToast: Toast = { id: 'g', kind: 'googleImport', text: "Google doesn't allow sign-in here. Import your sign-in from Vivaldi?", archivedIds: [], tabId: 'x', googleImport: { browser: 'vivaldi', name: 'Vivaldi' } }
const folderToast: Toast = { id: 'f', kind: 'folderSuggest', text: 'Group 4 github.com tabs into a folder?', archivedIds: [], folderSuggest: { spaceId: 's', site: 'github.com' } }
const privateGoogleToast: Toast = { id: 'p', kind: 'info', text: "Google doesn't allow sign-in here, and sign-in can't be imported into a private Space.", archivedIds: [] }
const fav = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 35% 52%)"/></svg>`)}`

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="g-section">
      <h2 className="caps">{title}</h2>
      {children}
    </section>
  )
}

function Row({ state, title, hue }: { state: string; title: string; hue: number }) {
  const active = state.includes('active')
  return (
    <div className={`sb-row title-truncate ${state}`}>
      {active && <span className="sb-marker" />}
      <span className="sb-favicon">
        <img src={fav(hue)} alt="" />
      </span>
      <span className="sb-title">{title}</span>
      <span className="sb-actions">
        {state.includes('audible') && (
          <button className="sb-act sb-act-sound">
            <IconVolume />
          </button>
        )}
        <button className="sb-act sb-act-hover">
          <IconDone />
        </button>
        <button className="sb-act sb-act-hover">
          <IconClose />
        </button>
      </span>
      {state.includes('loading') && <span className="sb-progress loading" style={{ transform: 'scaleX(0.55)' }} />}
    </div>
  )
}

/** Live WCAG contrast of the panel's own tokens, so regressions are visible. */
function Contrast() {
  const ref = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState<[string, string][]>([])
  useEffect(() => {
    const cs = getComputedStyle(ref.current!)
    const rgb = (v: string) => {
      const c = document.createElement('canvas').getContext('2d')!
      c.fillStyle = cs.getPropertyValue(v).trim()
      const h = c.fillStyle as string
      return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    }
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p)
      return ((x! + 0.05) / (y! + 0.05)).toFixed(2)
    }
    setRows(
      [
        ['--text', '--bg'],
        ['--text-secondary', '--bg'],
        ['--text-tertiary', '--bg'],
        ['--text-tertiary', '--surface'],
        ['--accent-text', '--surface'],
        ['--on-accent', '--accent-text'],
      ].map(([a, b]) => [`${a} on ${b}`, ratio(a!, b!)]),
    )
  }, [])
  return (
    <div ref={ref} className="g-contrast tnum">
      {rows.map(([k, v]) => (
        <div key={k} className={Number(v) >= 4.5 ? 'pass' : 'fail'}>
          <span>{k}</span>
          <span>
            {v}:1 {Number(v) >= 4.5 ? 'AA' : '✗'}
          </span>
        </div>
      ))}
    </div>
  )
}

function Panel({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <div className={`g-panel theme-${theme}`}>
      <h1 className="g-title serif">{theme === 'light' ? 'Light' : 'Dark'}</h1>

      <Section title="Window">
        <div className="g-window shell side-left">
          <div className="window-glass" />
          <Sidebar snapshot={snapshot} actions={actions} focused />
          <main className="content-slot">
            <div className="page-card">
              <Greeting name="Naman" />
            </div>
          </main>
        </div>
      </Section>

      <Section title="Sidebar (Space rail + tab column)">
        <SidebarSection />
      </Section>

      <Section title="Top tab bar (tabs across the top): locked icon · tabs · a tab group · an open folder">
        <div style={{ borderRadius: 'var(--radius-card)', background: 'var(--bg)', boxShadow: '0 0 0 1px var(--hairline)' }}>
          <TabStrip
            snapshot={{
              ...snapshot,
              folders: snapshot.folders.map((f, i) => (i === 0 ? { ...f, group: true, color: SPACE_PALETTE[2], name: 'Research' } : { ...f, collapsed: false, color: SPACE_PALETTE[1] })),
              favorites: [
                { id: 'gp1', profileId: 'p', url: 'https://mail.example.com/', title: 'Mail', order: 0, tabId: 'gp1t', away: false, audible: false, loading: false, badge: 3 },
                { id: 'gp2', profileId: 'p', url: 'https://music.example.com/', title: 'Music', order: 1, tabId: 'gp2t', away: false, audible: true, loading: false },
                { id: 'gp3', profileId: 'p', url: 'https://calendar.example.com/', title: 'Calendar', order: 2, tabId: null, away: false, audible: false, loading: false },
              ],
            }}
            actions={actions}
          />
        </div>
      </Section>
      <Section title="Zen: the card a resting site shows, and the tab bar cleared down to the tab you are on">
        <div className="page-card" style={{ height: 'calc(var(--space-16) * 4)' }}>
          <div className="card-message error-card zen-card">
            <div className="card-title serif">This site is resting while Zen is on</div>
            <div className="card-sub error-host">netflix.com</div>
            <p className="error-body">It will be here when Zen is off.</p>
            <div className="error-actions">
              <button className="btn btn-primary">Go back</button>
              <button className="btn btn-secondary">Turn Zen off</button>
            </div>
          </div>
        </div>
        <div style={{ marginTop: 'var(--space-3)', borderRadius: 'var(--radius-card)', background: 'var(--bg)', boxShadow: '0 0 0 1px var(--hairline)' }}>
          <TabStrip snapshot={{ ...snapshot, zen: true }} actions={actions} />
        </div>
      </Section>
      <Section title="Window style: Liquid Glass (tabs, chips and buttons as clear capsules, over a picture standing in for the desktop)">
        <div data-style="glass" style={{ borderRadius: 'var(--radius-card)', padding: 'var(--space-3) 0', background: 'linear-gradient(120deg, var(--accent-soft), var(--hairline-strong) 45%, var(--accent) 130%)' }}>
          <TabStrip
            snapshot={{
              ...snapshot,
              folders: snapshot.folders.map((f, i) => (i === 0 ? { ...f, group: true, color: SPACE_PALETTE[2], name: 'Research' } : { ...f, collapsed: false, color: SPACE_PALETTE[1] })),
            }}
            actions={actions}
          />
        </div>
      </Section>
      <Section title="Sidebar extras (tabs only in the top bar): Continue · Now playing · On this page">
        <div className="sb-root g-sb-static" data-side="left" style={{ width: 280 }}>
          <div className="sb-col" style={{ padding: 'var(--space-2)' }}>
            <div className="sb-extras">
              <ExtraSection id="g-continue" title="Continue" collapsed={false} onToggle={noop}>
                <ContinueList pages={[{ url: 'https://arxiv.org/abs/2401.1234', title: 'Kerr-Newman orbits and the ISCO' }, { url: 'https://example.com/notes', title: 'Lecture notes, week 12' }]} onOpen={noop} />
              </ExtraSection>
              <ExtraSection id="g-playing" title="Now playing" collapsed={false} onToggle={noop}>
                <NowPlayingCard np={{ source: { kind: 'panel', id: 'p' }, title: 'Clair de Lune', artist: 'Debussy', playbackState: 'playing' }} onControl={noop} />
              </ExtraSection>
              <ExtraSection id="g-outline" title="On this page" collapsed={false} onToggle={noop}>
                <OutlineList items={[{ level: 1, text: 'Kerr metric', index: 0 }, { level: 2, text: 'Boyer-Lindquist coordinates', index: 1 }, { level: 3, text: 'Ergosphere', index: 2 }, { level: 2, text: 'Geodesics', index: 3 }]} onJump={noop} />
              </ExtraSection>
              <ExtraSection id="g-collapsed" title="A collapsed section" collapsed onToggle={noop}>
                <span />
              </ExtraSection>
            </div>
          </div>
        </div>
      </Section>
      <Section title="Edge hints">
        <EdgeSection />
      </Section>

      <Section title="Right panel and Now Playing">
        <PanelSection />
      </Section>

      <Section title="Command palette (⌘T)">
        <PaletteSection />
      </Section>

      <Section title="Settings controls">
        <SettingsSection />
      </Section>

      <Section title="Profiles (Settings block)">
        <ProfilesDemo />
      </Section>

      <Section title="Peek (link preview)">
        <PeekSection />
      </Section>

      <Section title="Downloads">
        <DownloadsSection />
      </Section>

      <Section title="Permission prompt">
        <PermissionSection />
      </Section>

      <Section title="Passwords (fill and save cards)">
        <PasswordsSection />
      </Section>

      <Section title="Find in page (⌘F)">
        <FindSection />
      </Section>

      <Section title="Site info (ad blocking)">
        <SiteInfoSection />
      </Section>

      <Section title="Page tools (⋯ by the address): page · translated + zoomed + muted · Web Store page · new tab">
        <PageToolsSection />
      </Section>

      <Section title="Extensions (header, popover, popup, permission, Settings)">
        <ExtensionsSection />
      </Section>

      <Section title="Snooze">
        <SnoozeSection />
      </Section>

      <Section title="Error pages">
        <ErrorSection />
      </Section>

      <Section title="Onboarding">
        <OnboardingSection />
      </Section>

      <Section title="Split view">
        <SplitSection />
      </Section>

      <Section title="Tab rows">
        <div className="g-rows">
          <Row state="" title="Default — arXiv listing" hue={20} />
          <Row state="force-hover" title="Hover — shows Done and close" hue={140} />
          <Row state="active" title="Active — raised pill + marker" hue={210} />
          <Row state="active loading" title="Active, loading" hue={260} />
          <Row state="asleep" title="Asleep (not loaded yet)" hue={40} />
          <Row state="audible" title="Playing audio" hue={330} />
        </div>
      </Section>

      <Section title="Pinned tiles">
        <div className="sb-pinned g-pinned" style={{ ['--cols' as string]: 3 }}>
          <div className="sb-tile">
            <span className="sb-favicon">
              <img src={fav(20)} alt="" />
            </span>
          </div>
          <div className="sb-tile active">
            <span className="sb-favicon">
              <img src={fav(210)} alt="" />
            </span>
          </div>
          <div className="sb-tile">
            <span className="sb-favicon">
              <img src={fav(140)} alt="" />
            </span>
            <span className="sb-away-dot" />
          </div>
        </div>
      </Section>

      <Section title="Toast">
        <div className="g-toast">
          <ToastCard toast={toast} actions={actions} />
          <ToastCard toast={googleToast} actions={actions} />
          <ToastCard toast={folderToast} actions={actions} />
          <ToastCard toast={privateGoogleToast} actions={actions} />
        </div>
      </Section>

      <Section title="Buttons">
        <div className="g-line">
          <button className="btn btn-primary">Restore</button>
          <button className="btn btn-secondary">Cancel</button>
          <button className="btn btn-ghost">Skip</button>
          <button className="link">Restore</button>
        </div>
        <div className="g-line">
          <button className="icon-btn">
            <IconBack />
          </button>
          <button className="icon-btn">
            <IconForward />
          </button>
          <button className="icon-btn">
            <IconReload />
          </button>
          <button className="icon-btn force-hover">
            <IconCopy />
          </button>
          <button className="icon-btn" disabled>
            <IconGlobe />
          </button>
          <button className="icon-btn">
            <IconCheck />
          </button>
        </div>
      </Section>

      <Section title="Inputs">
        <div className="g-line">
          <input className="input" placeholder="Search or enter address" />
          <input className="input force-focus" defaultValue="Physics" />
        </div>
      </Section>

      <Section title="URL bar">
        <div className="g-urlbar">
          <form className="urlbar card solid">
            <input className="urlbar-input" defaultValue="https://en.wikipedia.org/wiki/Kerr_metric" />
            <button type="button" className="icon-btn">
              <IconCopy />
            </button>
          </form>
        </div>
      </Section>

      <Section title="Type">
        <div className="g-type">
          <p className="serif g-serif">Good evening, Naman</p>
          <p>Body 13 / 400 — The innermost stable circular orbit.</p>
          <p style={{ fontWeight: 500 }}>Body 13 / 500 — active row title</p>
          <p className="g-secondary">Secondary — desmos.com/calculator</p>
          <p className="g-tertiary tnum">Tertiary — Thursday, November 5 · 12:30</p>
          <p className="caps">Section header</p>
        </div>
      </Section>

      <Section title="Contrast (WCAG)">
        <Contrast />
      </Section>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <div className="g-root">
    <Panel theme="light" />
    <Panel theme="dark" />
  </div>,
)
