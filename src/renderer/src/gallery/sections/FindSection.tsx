/** Gallery section for the ⌘F find bar (rendered once per theme by the gallery shell). */
import { FindBarView } from '../../overlay/FindBar'
import '../../overlay/overlay.css'

const noop = () => {}
const frame = { position: 'relative', width: 380, height: 64, transform: 'translateZ(0)' } as const

export function FindSection() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div style={frame}>
        <FindBarView initial="black hole" focusSeq={0} result={{ active: 2, total: 7 }} onQuery={noop} onClose={noop} />
      </div>
      <div style={frame}>
        <FindBarView initial="wormhole" focusSeq={0} result={{ active: 0, total: 0 }} onQuery={noop} onClose={noop} />
      </div>
    </div>
  )
}
