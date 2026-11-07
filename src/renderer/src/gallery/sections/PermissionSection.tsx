/** Gallery section for permission prompts (rendered once per theme by the gallery shell). */
import type { PermissionPromptPayload } from '../../../../shared/permissions'
import { PermissionPrompt } from '../../overlay/PermissionPrompt'

const noop = () => {}
const base: PermissionPromptPayload = { requestId: 'r', origin: 'https://meet.example.com', kinds: ['camera', 'microphone'], canRemember: true, waiting: 1 }
const thumb = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 150"><rect width="240" height="150" fill="#889"/></svg>')}`
const share: PermissionPromptPayload = {
  ...base,
  kinds: ['display-capture'],
  canRemember: false,
  waiting: 0,
  sources: [
    { id: 'screen:1', name: 'Built-in display', kind: 'screen', thumbnail: thumb },
    { id: 'window:2', name: 'Notes', kind: 'window', thumbnail: thumb },
  ],
}

const frame = { position: 'relative', height: 'calc(var(--space-16) * 3)', transform: 'translateZ(0)' } as const
const tall = { position: 'relative', height: 'calc(var(--space-16) * 6)', transform: 'translateZ(0)' } as const

export function PermissionSection() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div style={frame}>
        <PermissionPrompt prompt={base} onAnswer={noop} />
      </div>
      <div style={frame}>
        <PermissionPrompt prompt={{ ...base, origin: 'https://news.example.com', kinds: ['notifications'], waiting: 0 }} onAnswer={noop} />
      </div>
      <div style={tall}>
        <PermissionPrompt prompt={share} onAnswer={noop} />
      </div>
    </div>
  )
}
