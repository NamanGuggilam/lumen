import { ErrorCard } from '../../chrome/ErrorCard'
import { buildLoadError } from '../../../../shared/netError'

const noop = () => {}
const actions = { retry: noop, back: noop, proceed: noop }
const cases = [
  { label: 'Offline', error: buildLoadError(-106, 'https://example.com/', true)! },
  { label: 'Can’t find site', error: buildLoadError(-105, 'https://exmaple.com/', true)! },
  { label: 'Timed out', error: buildLoadError(-118, 'https://slow.example.com/', true)! },
  { label: 'Refused', error: buildLoadError(-102, 'http://localhost:9/', true)! },
  { label: 'Certificate', error: { ...buildLoadError(-202, 'https://self-signed.example.com/', true)!, canProceed: true } },
]

/** Error pages in the page card: calm serif title, host, one plain sentence, one clear action. */
export function ErrorSection() {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 'var(--space-4)' }}>
      {cases.map((c) => (
        <div key={c.label} className="shell" style={{ position: 'relative', height: 320 }}>
          <div className="window-glass" />
          <div className="page-card" style={{ position: 'absolute', inset: 8 }}>
            <ErrorCard error={c.error} actions={actions} />
          </div>
        </div>
      ))}
    </div>
  )
}
