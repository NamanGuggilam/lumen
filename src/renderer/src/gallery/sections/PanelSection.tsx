/**
 * Gallery section for the right panel + Now Playing pill. The integrator renders
 * <PanelSection /> inside each theme's <Panel> in gallery/main.tsx.
 */
import type { NowPlaying, PanelDef } from '../../../../shared/model'
import { NowPlayingPill } from '../../panel/Pill'
import { PanelStrip } from '../../panel/Strip'
import { ReadLaterList } from '../../panel/ReadLater'
import { NotesPanel } from '../../panel/Notes'
import '../../panel/panel.css'

const noop = () => {}
const fav = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 35% 52%)"/></svg>`)}`

const panels: PanelDef[] = [
  { id: 'm', title: 'Music', url: 'https://open.spotify.com/', order: 0, kind: 'music' },
  { id: 'a', title: 'Notes', url: 'https://example.com/', faviconUrl: fav(210), order: 1, kind: 'web' },
  { id: 'b', title: 'Mail', url: 'https://example.org/', faviconUrl: fav(20), order: 2, kind: 'web' },
]
const np = (state: NowPlaying['playbackState']): NowPlaying => ({
  source: { kind: 'panel', id: 'm' },
  title: 'Weightless',
  artist: 'Marconi Union',
  playbackState: state,
})

const strip = (form: Parameters<typeof PanelStrip>[0]['form'], size: 'mini' | 'wide' | 'full' = 'mini') => (
  <PanelStrip
    size={size}
    onSetSize={noop}
    panels={panels}
    activeId="m"
    form={form}
    canAddMusic={false}
    onSelect={noop}
    onContextMenu={noop}
    onOpenAdd={noop}
    onCloseForm={noop}
    onAdd={noop}
    onAddMusic={noop}
    onRename={noop}
  />
)

const NO_MINE = { view: 'page' as const, mine: [], open: null, query: '' }

export function PanelSection() {
  return (
    <section className="g-section">
      <h2 className="caps">Right panel</h2>
      <div className="g-line">
        <div style={{ width: 360, height: 72 }}>{strip(null)}</div>
        <div style={{ width: 360, height: 220 }}>{strip({ kind: 'add' })}</div>
      </div>
      <h2 className="caps">Panel sizes (Expand button: Mini → Wide → Full)</h2>
      <div className="g-line">
        <div style={{ width: 360, height: 48 }}>{strip(null, 'mini')}</div>
        <div style={{ width: 520, height: 48 }}>{strip(null, 'wide')}</div>
        <div style={{ width: 640, height: 48 }}>{strip(null, 'full')}</div>
      </div>
      <h2 className="caps">Read Later (built-in panel)</h2>
      <div className="g-line">
        <div style={{ position: 'relative', width: 360, height: 260 }}>
          <ReadLaterList
            hint="⇧⌘D"
            items={[
              { id: '1', url: 'https://arxiv.org/abs/2401.00001', title: 'ISCO of Kerr-Newman black holes', addedAt: 0 },
              { id: '2', url: 'https://www.quantamagazine.org/er-epr', title: 'Wormholes and entanglement (ER = EPR)', addedAt: 0 },
            ]}
            onOpen={noop}
            onRemove={noop}
          />
        </div>
        <div style={{ position: 'relative', width: 360, height: 140 }}>
          <ReadLaterList hint="⇧⌘D" items={[]} onOpen={noop} onRemove={noop} />
        </div>
      </div>
      <h2 className="caps">Notes (built-in panel)</h2>
      <div className="g-line">
        <div style={{ position: 'relative', width: 360, height: 420 }}>
          <NotesPanel
            state={{
              current: { key: 'k', url: 'https://arxiv.org/abs/2401.00001', title: 'ISCO of Kerr-Newman black holes', text: 'ISCO shrinks as spin grows.\nCheck eq. 14 for the charged case.', private: false },
              recent: [{ key: 'e', url: 'https://www.quantamagazine.org/er-epr', title: 'Wormholes and entanglement (ER = EPR)', preview: 'Compare with Maldacena-Susskind', updatedAt: 0 }],
              ...NO_MINE,
            }}
            onSave={noop}
            onOpen={noop}
            onDelete={noop}
          />
        </div>
        <div style={{ position: 'relative', width: 360, height: 140 }}>
          <NotesPanel state={{ current: { key: 'p', url: 'https://example.com', title: 'Private page', text: '', private: true }, recent: [], ...NO_MINE }} onSave={noop} onOpen={noop} onDelete={noop} />
        </div>
      </div>
      <h2 className="caps">Notes: My notes (list, editor)</h2>
      <div className="g-line">
        <div style={{ position: 'relative', width: 360, height: 320 }}>
          <NotesPanel
            state={{
              current: null,
              recent: [],
              view: 'mine',
              query: '',
              open: null,
              mine: [
                { id: 'a', title: 'Kerr-Newman ISCO derivation', snippet: 'Start from the effective potential', updatedAt: Date.now() },
                { id: 'b', title: 'College apps checklist', snippet: 'Essays due Dec 1', updatedAt: Date.now() - 86_400_000 },
                { id: 'c', title: 'Porchlight ideas', snippet: '', updatedAt: Date.now() - 9 * 86_400_000 },
              ],
            }}
            onSave={noop}
            onOpen={noop}
            onDelete={noop}
          />
        </div>
        <div style={{ position: 'relative', width: 360, height: 320 }}>
          <NotesPanel
            state={{ current: null, recent: [], view: 'mine', query: '', mine: [], open: { id: 'a', text: 'Kerr-Newman ISCO derivation\nStart from the effective potential V(r).', updatedAt: Date.now() } }}
            onSave={noop}
            onOpen={noop}
            onDelete={noop}
          />
        </div>
        <div style={{ position: 'relative', width: 360, height: 160 }}>
          <NotesPanel state={{ current: null, recent: [], view: 'mine', query: '', mine: [], open: null }} onSave={noop} onOpen={noop} onDelete={noop} />
        </div>
      </div>
      <h2 className="caps">Now Playing pill</h2>
      <div className="g-line">
        <div style={{ width: 280, height: 48 }}>
          <NowPlayingPill np={np('playing')} onToggle={noop} onNext={noop} onPrev={noop} onReveal={noop} />
        </div>
        <div style={{ width: 280, height: 48 }}>
          <NowPlayingPill np={np('paused')} onToggle={noop} onNext={noop} onPrev={noop} onReveal={noop} />
        </div>
      </div>
    </section>
  )
}
