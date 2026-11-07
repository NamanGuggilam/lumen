import { SiteInfoCard } from '../../overlay/SiteInfo'
import type { SiteInfo } from '../../../../shared/ipc'

const noop = () => {}
const base: SiteInfo = { supported: true, host: 'news.example.com', secure: true, blocked: 14, adblockEnabled: true, allowed: false }

/** Site-info popover: blocking on, allowed on this site (blocking off), not secure, global blocker off. */
export function SiteInfoSection() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', alignItems: 'flex-start' }}>
      <SiteInfoCard info={base} onToggle={noop} onManage={noop} />
      <SiteInfoCard info={{ ...base, blocked: 0, allowed: true }} onToggle={noop} onManage={noop} />
      <SiteInfoCard info={{ ...base, host: 'old.example.org', secure: false, blocked: 3 }} onToggle={noop} onManage={noop} />
      <SiteInfoCard info={{ ...base, adblockEnabled: false, blocked: 0 }} onToggle={noop} onManage={noop} />
    </div>
  )
}
