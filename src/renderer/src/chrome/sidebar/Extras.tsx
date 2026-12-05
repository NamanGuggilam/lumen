/**
 * The sidebar's extra sections, shown while tabs are only in the top bar (the sidebar has the room):
 * Up next (your next calendar event, opt-in), Continue (recent pages that are not open), Now playing (whatever plays,
 * in a tab or the right panel), and On this page (the page's headings; click to jump). Each section collapses.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { NowPlaying } from '../../../../shared/model'
import { eventWhen, type CalendarEvent, type CalendarResult, type OutlineItem, type RecentPage } from '../../../../shared/sidebarExtras'
import { IconChevron, IconNext, IconPause, IconPlay, IconPrev, IconVolume } from '../../icons'
import { useSidebar } from './context'
import { faviconFor } from './model'
import { Favicon } from './parts'

const COLLAPSED_KEY = 'lumen.sidebar.extras.collapsed'
/** Collapsed sections are a per-window convenience (not a setting). */
function useCollapsed(): [Set<string>, (id: string) => void] {
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[])
    } catch {
      return new Set()
    }
  })
  const toggle = (id: string) =>
    setSet((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
      } catch {
        // storage unavailable: the choice lasts until the window closes
      }
      return next
    })
  return [set, toggle]
}

export function ExtraSection({ id, title, collapsed, onToggle, children }: { id: string; title: string; collapsed: boolean; onToggle(): void; children: ReactNode }) {
  return (
    <section className="sb-extra" data-testid={`extra-${id}`} data-collapsed={collapsed ? 'true' : 'false'}>
      <button type="button" className="sb-extra-head caps" aria-expanded={!collapsed} onClick={onToggle}>
        <span className={'sb-extra-chevron' + (collapsed ? '' : ' open')}>
          <IconChevron />
        </span>
        {title}
      </button>
      {!collapsed && <div className="sb-extra-body">{children}</div>}
    </section>
  )
}

/** Up next: the next event with when it starts; then up to two more. Presentational. */
export function UpNext({ result, now, onEnable }: { result: CalendarResult | null; now: number; onEnable?(): void }) {
  if (!result) return <p className="sb-extra-note">Reading your calendar…</p>
  if (result.state === 'off')
    return (
      <div className="sb-extra-note">
        Show your next calendar event here.
        <button type="button" className="link" data-testid="calendar-enable" onClick={onEnable}>
          Turn on
        </button>
      </div>
    )
  if (result.state === 'denied') return <p className="sb-extra-note">Lumen is not allowed to read your calendar. Allow it in System Settings → Privacy &amp; Security → Calendars.</p>
  if (result.state === 'unavailable') return <p className="sb-extra-note">Your calendar is not available here.</p>
  if (result.events.length === 0) return <p className="sb-extra-note">Nothing in the next day and a half.</p>
  const row = (e: CalendarEvent, first: boolean) => (
    <li key={`${e.start}:${e.title}`} className={'sb-event' + (first ? ' next' : '')} data-testid="calendar-event" title={e.calendar ? `${e.title} (${e.calendar})` : e.title}>
      <span className="sb-event-title">{e.title}</span>
      <span className="sb-event-when">{eventWhen(e, now)}</span>
    </li>
  )
  return <ul className="sb-events">{result.events.slice(0, 3).map((e, i) => row(e, i === 0))}</ul>
}

/** Continue: recent pages that are not open. Presentational. */
export function ContinueList({ pages, onOpen }: { pages: RecentPage[]; onOpen(url: string): void }) {
  if (pages.length === 0) return <p className="sb-extra-note">Pages you close show up here.</p>
  return (
    <ul className="sb-extra-list">
      {pages.map((p) => (
        <li key={p.url}>
          <button type="button" className="sb-row sb-extra-row" data-testid="continue-item" title={p.url} onClick={() => onOpen(p.url)}>
            <Favicon url={faviconFor({ url: p.url })} />
            <span className="sb-title">{p.title}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Now playing: artwork, title and artist (click to go to it), previous, play / pause, next. Presentational. */
export function NowPlayingCard({ np, onControl }: { np: NowPlaying | null; onControl(action: 'toggle' | 'next' | 'previous' | 'reveal'): void }) {
  if (!np || np.playbackState === 'none') return <p className="sb-extra-note">Nothing is playing.</p>
  const playing = np.playbackState === 'playing'
  return (
    <div className="sb-np" data-testid="sidebar-now-playing" data-playing={playing ? 'true' : 'false'}>
      <button type="button" className="sb-np-main" title={`Show ${np.title || 'what is playing'}`} onClick={() => onControl('reveal')}>
        <span className="sb-np-art">{np.artworkUrl ? <img src={np.artworkUrl} alt="" draggable={false} /> : <IconVolume />}</span>
        <span className="sb-np-text">
          <span className="sb-np-title">{np.title || 'Playing'}</span>
          {np.artist && <span className="sb-np-artist">{np.artist}</span>}
        </span>
      </button>
      <div className="sb-np-controls">
        <button type="button" className="icon-btn" aria-label="Previous track" title="Previous" onClick={() => onControl('previous')}>
          <IconPrev />
        </button>
        <button type="button" className="icon-btn sb-np-toggle" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} data-testid="sidebar-np-toggle" onClick={() => onControl('toggle')}>
          {playing ? <IconPause /> : <IconPlay />}
        </button>
        <button type="button" className="icon-btn" aria-label="Next track" title="Next" onClick={() => onControl('next')}>
          <IconNext />
        </button>
      </div>
    </div>
  )
}

/** On this page: the page's headings, indented by level. Presentational. */
export function OutlineList({ items, onJump }: { items: OutlineItem[]; onJump(index: number): void }) {
  if (items.length === 0) return <p className="sb-extra-note">This page has no headings.</p>
  return (
    <ul className="sb-extra-list sb-outline">
      {items.map((h) => (
        <li key={h.index}>
          <button type="button" className="sb-row sb-extra-row" data-level={h.level} data-testid="outline-item" title={h.text} onClick={() => onJump(h.index)}>
            <span className="sb-title">{h.text}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

const CALENDAR_REFRESH_MS = 2 * 60_000
const CLOCK_TICK_MS = 30_000

/** The connected sections (reads through the sidebar's actions; nothing is fetched for a collapsed section). */
export function SidebarExtras() {
  const { snapshot, actions } = useSidebar()
  const [collapsed, toggle] = useCollapsed()
  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeTabId)
  const calendarOn = snapshot.settings.sidebar.calendar
  const [events, setEvents] = useState<CalendarResult | null>(null)
  const [recent, setRecent] = useState<RecentPage[]>([])
  const [outline, setOutline] = useState<OutlineItem[]>([])
  const [now, setNow] = useState(() => Date.now())
  const show = (id: string) => !collapsed.has(id)

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
    return () => clearInterval(t)
  }, [])

  const wantCalendar = show('upnext')
  useEffect(() => {
    if (!wantCalendar || !actions.nextEvents) return
    let alive = true
    const read = () => void actions.nextEvents!().then((r) => alive && setEvents(r)).catch(() => alive && setEvents({ state: 'unavailable' }))
    read()
    const t = setInterval(read, CALENDAR_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [wantCalendar, calendarOn, actions])

  // Recent pages change when tabs open or close.
  const wantRecent = show('continue')
  const tabCount = snapshot.tabs.length
  useEffect(() => {
    if (!wantRecent || !actions.recentPages) return
    let alive = true
    void actions.recentPages().then((r) => alive && setRecent(r)).catch(() => {})
    return () => {
      alive = false
    }
  }, [wantRecent, tabCount, snapshot.activeSpaceId, actions])

  // The outline follows the page: re-read when the tab, its address or its loading state changes.
  const wantOutline = show('outline')
  useEffect(() => {
    if (!wantOutline || !actions.pageOutline) return
    let alive = true
    void actions.pageOutline().then((r) => alive && setOutline(r)).catch(() => alive && setOutline([]))
    return () => {
      alive = false
    }
  }, [wantOutline, tab?.id, tab?.url, tab?.loading, actions])

  return (
    <div className="sb-extras" data-testid="sidebar-extras">
      <ExtraSection id="upnext" title="Up next" collapsed={!show('upnext')} onToggle={() => toggle('upnext')}>
        <UpNext result={events} now={now} onEnable={() => void actions.enableCalendar?.()} />
      </ExtraSection>
      <ExtraSection id="continue" title="Continue" collapsed={!show('continue')} onToggle={() => toggle('continue')}>
        <ContinueList pages={recent} onOpen={(url) => void actions.openUrl?.(url)} />
      </ExtraSection>
      <ExtraSection id="playing" title="Now playing" collapsed={!show('playing')} onToggle={() => toggle('playing')}>
        <NowPlayingCard np={snapshot.nowPlaying ?? null} onControl={(a) => void actions.controlNowPlaying?.(a)} />
      </ExtraSection>
      <ExtraSection id="outline" title="On this page" collapsed={!show('outline')} onToggle={() => toggle('outline')}>
        <OutlineList items={outline} onJump={(i) => void actions.jumpToHeading?.(i)} />
      </ExtraSection>
    </div>
  )
}
