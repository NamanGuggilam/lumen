/** Gallery section for Downloads: the sidebar ring (determinate / indeterminate) and the page rows in each state. */
import type { DownloadEntry } from '../../../../shared/downloads'
import { DownloadRing } from '../../chrome/sidebar/DownloadsIndicator'
import { DownloadRow } from '../../downloads/DownloadRow'
import '../../downloads/downloads.css'
import '../../settings/controls.css'

const NOW = new Date(2026, 10, 4, 10, 30).getTime()
const base: DownloadEntry = {
  id: 'd',
  url: 'https://arxiv.org/pdf/2401.00001.pdf',
  filename: 'kerr-newman-isco.pdf',
  path: '/Users/me/Downloads/kerr-newman-isco.pdf',
  state: 'completed',
  receivedBytes: 4_200_000,
  totalBytes: 4_200_000,
  startedAt: NOW - 5 * 60_000,
  partition: 'persist:space-1',
}
const noop = () => {}
const handlers = { onOpen: noop, onConfirmOpen: noop, onDismissConfirm: noop, onShow: noop, onCancel: noop, onRetry: noop, onRemove: noop }

export function DownloadsSection() {
  return (
    <>
      <div style={{ display: 'flex', gap: 'var(--space-4)', alignItems: 'center', color: 'var(--accent)', padding: 'var(--space-2)' }}>
        <button className="icon-btn" aria-label="Downloading 40%">
          <DownloadRing fraction={0.4} />
        </button>
        <button className="icon-btn" aria-label="Downloading, size unknown">
          <DownloadRing fraction={null} />
        </button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
        <DownloadRow entry={{ ...base, id: 'a', state: 'progressing', receivedBytes: 1_700_000, filename: 'dataset.zip' }} now={NOW} {...handlers} />
        <DownloadRow entry={{ ...base, id: 'b' }} now={NOW} {...handlers} />
        <DownloadRow entry={{ ...base, id: 'c', state: 'cancelled', receivedBytes: 900_000, filename: 'photo.png', startedAt: NOW - 3 * 3_600_000 }} now={NOW} {...handlers} />
        <DownloadRow
          entry={{ ...base, id: 'e', filename: 'Installer.dmg', path: '/Users/me/Downloads/Installer.dmg', totalBytes: 82_000_000, receivedBytes: 82_000_000 }}
          now={NOW}
          confirming
          {...handlers}
        />
      </div>
    </>
  )
}
