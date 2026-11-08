/** Gallery section for the built-in passwords card (rendered once per theme by the gallery shell). */
import { AutofillCardView } from '../../overlay/Autofill'
import '../../overlay/overlay.css'

const frame = (h: number) => ({ position: 'relative', width: 320, height: h, transform: 'translateZ(0)' }) as const

export function PasswordsSection() {
  return (
    <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <div style={frame(160)}>
        <AutofillCardView card={{ mode: 'fill', site: 'github.com', accounts: [{ id: '1', username: 'naman@example.com' }, { id: '2', username: 'lab-account' }] }} />
      </div>
      <div style={{ ...frame(176), width: 360 }}>
        <AutofillCardView card={{ mode: 'save', site: 'blackboard.example.edu', username: 'student', update: false }} />
      </div>
      <div style={{ ...frame(176), width: 360 }}>
        <AutofillCardView card={{ mode: 'save', site: 'github.com', username: 'naman@example.com', update: true }} />
      </div>
    </div>
  )
}
