/**
 * ⌘T palette card. Pure UI: takes ranked results as props, emits intents.
 * The parent ranks synchronously on every `onQuery` and executes `onExecute`.
 *
 *   <PaletteCard results query onQuery onExecute onClose loadingSuggestions glass contentRect />
 *
 * Extra optional props: `autoFocus` (default true), `static` (flow layout instead of positioning
 * over `contentRect`; the gallery), `defaultSelectedKey` (initial selection, a NavRow id).
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { Rect } from '../../../../shared/ipc'
import type { PaletteItem, PaletteResults, PaletteSection } from '../../../../shared/palette'
import { IconArchive, IconBookmark, IconCommand, IconEnter, IconGlobe, IconHistory, IconSearch, IconUndo } from '../../icons'
import { flattenResults, highlightSegments, initNav, navReduce, reconcileNav, shortcutKeys, type NavRow, type RowGroup } from './nav'
import './palette.css'

export interface PaletteExecuteMods {
  newTab?: boolean
}

export interface PaletteCardProps {
  results: PaletteResults
  query: string
  onQuery(q: string): void
  onExecute(item: PaletteItem, mods: PaletteExecuteMods): void
  onClose(): void
  loadingSuggestions?: boolean
  glass: boolean
  contentRect: Rect
  autoFocus?: boolean
  static?: boolean
  defaultSelectedKey?: string
}

const SECTION_LABEL: Record<PaletteSection, string> = {
  tabs: 'Tabs',
  content: 'In open pages',
  bookmarks: 'Bookmarks',
  history: 'History',
  archived: 'Archived',
  actions: 'Actions',
  suggestions: 'Suggestions',
}

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

export function PaletteCard(props: PaletteCardProps) {
  const { results, query, onQuery, onExecute, onClose, loadingSuggestions, glass, contentRect: r } = props
  const uid = useId()
  const listId = `${uid}-list`
  const optId = (id: string) => `${uid}-${id}`
  const input = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const byKeyboard = useRef(false)
  const lastMouse = useRef<[number, number]>([-1, -1])

  const rows = useMemo(() => flattenResults(results), [results])
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  const [stored, dispatch] = useReducer(
    (s: ReturnType<typeof initNav>, a: Parameters<typeof navReduce>[1] | { type: 'sync'; query: string }) =>
      a.type === 'sync' ? reconcileNav(s, rowsRef.current, a.query) : navReduce(s, a, rowsRef.current),
    undefined,
    () => initNav(rows, results.query, props.defaultSelectedKey),
  )
  // Render with the reconciled selection immediately (no stale frame), then persist it.
  const nav = reconcileNav(stored, rows, results.query)
  useEffect(() => {
    if (nav !== stored) dispatch({ type: 'sync', query: results.query })
  })
  const selectedId = nav.selectedId

  useEffect(() => {
    if (props.autoFocus === false) return
    input.current?.focus()
    input.current?.select()
  }, [props.autoFocus])

  // Animated height: measure the content, let CSS transition the wrapper (capped at 60vh there).
  const [height, setHeight] = useState<number | null>(null)
  const [animate, setAnimate] = useState(false)
  useLayoutEffect(() => {
    const el = content.current
    if (!el) return
    const measure = () => setHeight(el.offsetHeight)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    const raf = requestAnimationFrame(() => setAnimate(true))
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [])

  // Keep the keyboard-driven selection visible; section headers stay with their first row.
  useEffect(() => {
    if (!byKeyboard.current || !selectedId) return
    byKeyboard.current = false
    const sc = scroller.current
    const el = sc?.querySelector<HTMLElement>(`[data-row="${CSS.escape(selectedId)}"]`)
    if (!sc || !el) return
    const idx = rowsRef.current.findIndex((x) => x.id === selectedId)
    if (idx === 0) {
      sc.scrollTop = 0
      return
    }
    const header = el.previousElementSibling
    const top = header?.classList.contains('pal-head') ? (header as HTMLElement).offsetTop : el.offsetTop
    const bottom = el.offsetTop + el.offsetHeight
    if (top < sc.scrollTop) sc.scrollTop = top
    else if (bottom > sc.scrollTop + sc.clientHeight) sc.scrollTop = bottom - sc.clientHeight
  }, [selectedId])

  const exec = (row: NavRow | undefined, mods: PaletteExecuteMods) => row && onExecute(row.item, mods)

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    const act = (type: Parameters<typeof navReduce>[1]['type']) => {
      e.preventDefault()
      byKeyboard.current = true
      dispatch({ type } as Parameters<typeof navReduce>[1])
    }
    switch (e.key) {
      case 'ArrowDown':
        return act('next')
      case 'ArrowUp':
        return act('prev')
      case 'Home':
        return act('first')
      case 'End':
        return act('last')
      case 'PageDown':
        return act('pageDown')
      case 'PageUp':
        return act('pageUp')
      case 'Tab':
        return act(e.shiftKey ? 'prevSection' : 'nextSection')
      case 'Escape':
        e.preventDefault()
        return onClose()
      case 'Enter':
        e.preventDefault()
        return exec(
          rows.find((x) => x.id === selectedId),
          { newTab: e.metaKey || e.ctrlKey },
        )
    }
  }

  // Row interaction by delegation: rows stay dumb and memoized.
  const rowOf = (t: EventTarget) => {
    const id = (t as HTMLElement).closest?.<HTMLElement>('[data-row]')?.dataset.row
    return id ? rowsRef.current.find((x) => x.id === id) : undefined
  }
  const onMouseMove = (e: React.MouseEvent) => {
    // Ignore the synthetic move browsers emit when content scrolls/grows under a still pointer.
    const [lx, ly] = lastMouse.current
    if (lx === e.screenX && ly === e.screenY) return
    lastMouse.current = [e.screenX, e.screenY]
    const row = rowOf(e.target)
    if (row) dispatch({ type: 'select', id: row.id })
  }
  const onClick = (e: React.MouseEvent) => exec(rowOf(e.target), { newTab: e.metaKey || e.ctrlKey })

  const groups = useMemo(() => {
    const out: { group: RowGroup; rows: NavRow[] }[] = []
    for (const row of rows) {
      const last = out[out.length - 1]
      if (last && last.group === row.group) last.rows.push(row)
      else out.push({ group: row.group, rows: [row] })
    }
    return out
  }, [rows])

  const hasSuggestions = results.sections.some((s) => s.section === 'suggestions' && s.items.length > 0)
  const showPendingHead = !!loadingSuggestions && !hasSuggestions && results.query.trim() !== ''
  const onlyTop = results.query.trim() !== '' && rows.length <= 1 && results.sections.length === 0
  const showEmpty = onlyTop && !loadingSuggestions
  const hasBody = rows.length > 0 || showPendingHead || showEmpty

  const style = props.static
    ? undefined
    : ({
        left: r.x + r.width / 2,
        top: r.y + r.height * 0.1,
        ['--pal-page-w' as string]: `${r.width}px`,
      } as React.CSSProperties)

  return (
    <div className={`card palette ${glass ? 'glass' : 'solid'} ${props.static ? 'is-static' : ''}`} style={style}>
      <div className="pal-input-row">
        <span className="pal-search-icon">
          <IconSearch />
        </span>
        <input
          ref={input}
          className="pal-input"
          value={query}
          spellCheck={false}
          autoComplete="off"
          placeholder="Search tabs, history, or the web"
          role="combobox"
          aria-label="Search tabs, history, or the web"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={selectedId ? optId(selectedId) : undefined}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className={`pal-list-wrap ${hasBody ? 'has-body' : ''} ${animate ? 'animate' : ''}`} style={{ height: hasBody ? (height ?? undefined) : 0 }}>
        <div
          ref={scroller}
          className="pal-scroller"
          onMouseMove={onMouseMove}
          onClick={onClick}
          onMouseDown={(e) => e.preventDefault() /* keep focus in the input */}
        >
          <div ref={content} className="pal-content">
            <div id={listId} role="listbox" aria-label="Results" className="pal-list">
              {groups.map((g) => (
                <div key={g.group} role="group" aria-labelledby={g.group === 'top' ? undefined : `${uid}-h-${g.group}`}>
                  {g.group !== 'top' && (
                    <div id={`${uid}-h-${g.group}`} className="pal-head caps" role="presentation">
                      {SECTION_LABEL[g.group]}
                      {g.group === 'suggestions' && loadingSuggestions && <Dots />}
                    </div>
                  )}
                  {g.rows.map((row) => (
                    <PaletteRow key={row.id} row={row} domId={optId(row.id)} selected={row.id === selectedId} />
                  ))}
                </div>
              ))}
              {showPendingHead && (
                <div role="presentation">
                  <div className="pal-head caps">
                    {SECTION_LABEL.suggestions}
                    <Dots />
                  </div>
                </div>
              )}
            </div>
            {showEmpty && <p className="pal-empty serif">Nothing here yet — press Enter to search the web.</p>}
          </div>
        </div>
      </div>
    </div>
  )
}

function Dots() {
  return (
    <span className="pal-dots" role="status" aria-label="Loading suggestions">
      <i />
      <i />
      <i />
    </span>
  )
}

function FallbackIcon({ row }: { row: NavRow }) {
  const a = row.item.action.kind
  if (row.group === 'top') return a === 'go' ? <IconGlobe /> : <IconSearch />
  switch (row.group) {
    case 'bookmarks':
      return <IconBookmark />
    case 'history':
      return <IconHistory />
    case 'archived':
      return <IconArchive />
    case 'actions':
      return <IconCommand />
    case 'suggestions':
      return <IconSearch />
    default:
      return <IconGlobe />
  }
}

function Favicon({ row }: { row: NavRow }) {
  const url = row.item.faviconUrl
  const [failed, setFailed] = useState(false)
  if (!url || failed || row.group === 'actions') return <FallbackIcon row={row} />
  return <img src={url} alt="" draggable={false} onError={() => setFailed(true)} />
}

const PaletteRow = memo(function PaletteRow({ row, domId, selected }: { row: NavRow; domId: string; selected: boolean }) {
  const { item, group } = row
  const segs = highlightSegments(item.title, item.titleMatches)
  const matched = segs.some((s) => s.match)
  return (
    <div id={domId} role="option" aria-selected={selected} data-row={row.id} className={`pal-row ${selected ? 'selected' : ''}`}>
      <span className="pal-favicon">
        <Favicon row={row} />
      </span>
      <span className="pal-text">
        <span className={`pal-title ${matched ? 'has-matches' : ''}`}>
          {segs.map((s, i) => (s.match ? <b key={i}>{s.text}</b> : <span key={i}>{s.text}</span>))}
        </span>
        {item.subtitle &&
          (item.subtitleMatch ? (
            <span className="pal-sub has-matches">
              {highlightSegments(item.subtitle, [item.subtitleMatch]).map((s, i) => (s.match ? <b key={i}>{s.text}</b> : <span key={i}>{s.text}</span>))}
            </span>
          ) : (
            <span className="pal-sub">{item.subtitle}</span>
          ))}
      </span>
      <span className="pal-aside">
        {item.space && (
          <span className="pal-chip">
            <span className="pal-chip-dot" style={{ background: item.space.color }} />
            {item.space.name}
          </span>
        )}
        {group === 'tabs' && selected && <span className="pal-hint">Switch to tab</span>}
        {group === 'archived' && (
          <span className="pal-hint">
            <IconUndo />
            Restore
          </span>
        )}
        {item.shortcut && (
          <span className="pal-keys">
            {shortcutKeys(item.shortcut, IS_MAC).map((k, i) => (
              <kbd key={i} className="pal-key">
                {k}
              </kbd>
            ))}
          </span>
        )}
        {selected && group !== 'tabs' && group !== 'archived' && !item.shortcut && (
          <span className="pal-hint">
            <IconEnter />
          </span>
        )}
      </span>
    </div>
  )
})
