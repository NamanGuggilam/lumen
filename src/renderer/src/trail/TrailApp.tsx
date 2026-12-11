/**
 * lumen://trail: the map of which page led to which, one day at a time. Each page you landed on is a card; a line
 * joins it to the page it came from. A path that carries on in the same tab runs level; a link opened in a new tab
 * branches off below. Click a card to go back to that page.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { buildTrail, trailDayOf, type TrailDay, type TrailNode, type TrailStep } from '../../../shared/trail'
import { IconGlobe } from '../icons'
import { useTheme } from '../theme'

const api = window.browserAPI

function dayLabel(day: string, today: string, yesterday: string): string {
  if (day === today) return 'Today'
  if (day === yesterday) return 'Yesterday'
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}
const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

function Icon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)
  let src: string | undefined
  try {
    src = `${new URL(url).origin}/favicon.ico`
  } catch {
    src = undefined
  }
  return <span className="tr-icon">{src && !failed ? <img src={src} alt="" draggable={false} onError={() => setFailed(true)} /> : <IconGlobe />}</span>
}

function Card({ node, dim, onOpen }: { node: TrailNode; dim: boolean; onOpen(id: number): void }) {
  const { step } = node
  const title = step.title || hostOf(step.url)
  return (
    <button
      type="button"
      className={`tr-card${dim ? ' dim' : ''}${step.via === 'start' ? ' start' : ''}`}
      style={{ gridColumn: node.depth + 1, gridRow: node.row + 1 }}
      title={`${title}\n${step.url}\n${timeOf(step.at)}`}
      data-testid="trail-card"
      data-step-id={step.id}
      data-via={step.via}
      data-depth={node.depth}
      data-row={node.row}
      onClick={() => onOpen(step.id)}
    >
      <Icon url={step.url} />
      <span className="tr-card-text">
        <span className="tr-card-title">{title}</span>
        <span className="tr-card-sub">
          {hostOf(step.url)} · {timeOf(step.at)}
        </span>
      </span>
    </button>
  )
}

export function TrailApp() {
  useTheme()
  const [days, setDays] = useState<TrailDay[]>([])
  const [day, setDay] = useState<string | null>(null)
  const [steps, setSteps] = useState<TrailStep[]>([])
  const [filter, setFilter] = useState('')
  const [name, setName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const today = trailDayOf(Date.now())
  const yesterday = trailDayOf(Date.now() - 86_400_000)

  const loadDays = useCallback(async () => {
    const list = await api.invoke('trail:days')
    setDays(list)
    setDay((cur) => (cur && list.some((d) => d.day === cur) ? cur : (list[0]?.day ?? null)))
  }, [])
  const loadDay = useCallback(async (d: string | null) => setSteps(d ? await api.invoke('trail:day', { day: d }) : []), [])
  useEffect(() => void loadDays(), [loadDays])
  useEffect(() => void loadDay(day), [day, loadDay])
  // Coming back to the page shows what was walked since.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      void loadDays()
      void loadDay(day)
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [day, loadDays, loadDay])

  const current = days.find((d) => d.day === day)
  useEffect(() => {
    setName(current?.name ?? '')
    setConfirmDelete(false)
  }, [current?.day, current?.name])

  const trail = useMemo(() => buildTrail(steps), [steps])
  const q = filter.trim().toLowerCase()
  const matches = (s: TrailStep) => !q || s.title.toLowerCase().includes(q) || s.url.toLowerCase().includes(q)
  const open = (id: number) => void api.invoke('trail:open', { id })
  const save = async () => {
    if (!day) return
    await api.invoke('trail:save', { day, name: name.trim() || null })
    await loadDays()
  }
  const remove = async () => {
    if (!day) return
    if (!confirmDelete) return setConfirmDelete(true)
    await api.invoke('trail:delete', { day })
    setConfirmDelete(false)
    await loadDays()
  }

  return (
    <div className="tr-page">
      <aside className="tr-days" aria-label="Days">
        <h1 className="tr-title">Trail</h1>
        {days.length === 0 && <p className="tr-empty">No trail yet. Browse a little and come back.</p>}
        {days.map((d) => (
          <button key={d.day} type="button" className={`tr-day${d.day === day ? ' on' : ''}`} data-testid="trail-day" data-day={d.day} onClick={() => setDay(d.day)}>
            <span className="tr-day-name">{d.name ?? dayLabel(d.day, today, yesterday)}</span>
            <span className="tr-day-sub">
              {d.name ? `${dayLabel(d.day, today, yesterday)} · ` : ''}
              {d.steps} {d.steps === 1 ? 'page' : 'pages'}
            </span>
          </button>
        ))}
      </aside>
      <main className="tr-main">
        {day && (
          <header className="tr-header">
            <input className="tr-input" type="search" placeholder="Find a page on this trail" value={filter} onChange={(e) => setFilter(e.target.value)} data-testid="trail-filter" />
            <span className="tr-spacer" />
            <input
              className="tr-input"
              type="text"
              placeholder="Name this day to keep it"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void save()}
              data-testid="trail-name"
            />
            <button type="button" className="btn btn-ghost st-small" disabled={name.trim() === (current?.name ?? '')} onClick={() => void save()} data-testid="trail-save">
              {name.trim() || !current?.name ? 'Keep' : 'Stop keeping'}
            </button>
            <button type="button" className="btn btn-ghost st-small" onClick={() => void remove()} onBlur={() => setConfirmDelete(false)} data-testid="trail-delete">
              {confirmDelete ? 'Delete this day?' : 'Delete'}
            </button>
          </header>
        )}
        <div className="tr-scroll">
          {steps.length > 0 && (
            <div className="tr-map" style={{ '--tr-cols': trail.columns, '--tr-rows': trail.rows } as CSSProperties} data-testid="trail-map">
              {/* Lines, in cell units: from the page it came from, across (and down, for a branch) to the page. */}
              <svg className="tr-lines" viewBox={`0 0 ${trail.columns} ${trail.rows}`} preserveAspectRatio="none" aria-hidden>
                {trail.nodes.flatMap((n) =>
                  n.children.map((c) => (
                    <path
                      key={c.step.id}
                      className={c.step.via === 'tab' ? 'tab' : undefined}
                      d={`M ${n.depth + 0.5} ${n.row + 0.5} H ${c.depth - 0.05} V ${c.row + 0.5} H ${c.depth}`}
                    />
                  )),
                )}
              </svg>
              {trail.nodes.map((n) => (
                <Card key={n.step.id} node={n} dim={!matches(n.step)} onOpen={open} />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
