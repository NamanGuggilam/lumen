import { EdgeHint } from '../../edge/EdgeHint'

/** Gallery: the hidden-edge hint sliver at both window edges (theme comes from the parent panel). */
export function EdgeSection() {
  return (
    <div className="g-window shell" style={{ height: 'calc(var(--space-16) * 3)' }}>
      <div className="window-glass" />
      <main className="content-slot">
        <div className="page-card" />
      </main>
      <EdgeHint side="left" hidden />
      <EdgeHint side="right" hidden />
    </div>
  )
}
