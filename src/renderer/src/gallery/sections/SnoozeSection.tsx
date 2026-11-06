/**
 * Gallery section for Snooze: the row context menu's Snooze flyout (presets with resolved times), the
 * date & time popover, and the Snoozed section of the Archive popover. Real classes/components;
 * the integrator mounts it once per theme (like SidebarSection).
 */
import { useState, type ReactNode } from 'react'
import { IconChevron } from '../../icons'
import { ArchivePanel } from '../../chrome/sidebar/BottomStrip'
import { MOCK_ARCHIVE } from '../../chrome/sidebar/mock'
import { SnoozePickerPanel } from '../../chrome/sidebar/SnoozePicker'
import { snoozeChoices } from '../../chrome/sidebar/snooze'
import type { SnoozedItem } from '../../chrome/sidebar/actions'

// Fixed demo clock: Wednesday 10:30 local.
const DEMO_NOW = new Date(2026, 10, 4, 10, 30)

const box = { position: 'relative', padding: 'var(--space-4)', minHeight: 280 } as const

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="g-section">
      <h2 className="caps">{title}</h2>
      {children}
    </section>
  )
}

const SNOOZED: SnoozedItem[] = [
  {
    id: 's1',
    spaceId: 'space-1',
    title: 'Kerr metric (Wikipedia)',
    url: 'https://en.wikipedia.org/wiki/Kerr_metric',
    snoozedUntil: new Date(2026, 10, 5, 9, 0).getTime(),
  },
  {
    id: 's2',
    spaceId: 'space-2',
    title: 'Congressional App Challenge rules',
    url: 'https://www.congressionalappchallenge.us/',
    snoozedUntil: new Date(2026, 10, 7, 9, 0).getTime(),
  },
]

export function SnoozeSection() {
  const [q, setQ] = useState('')
  const choices = snoozeChoices(DEMO_NOW)
  return (
    <>
      <style>{`.g-sb-static .sb-pop{position:static;animation:none}.g-sb-static .sb-menu{position:static}`}</style>
      <Group title="Snooze — row menu flyout">
        <div style={{ ...box, display: 'flex', gap: 'var(--space-2)' }} className="g-sb-static">
          <div className="sb-menu" role="menu" style={{ position: 'static' }}>
            <button role="menuitem">Lock</button>
            <button role="menuitem">Rename</button>
            <div className="sb-menu-item">
              <button role="menuitem" className="sb-menu-parent" style={{ background: 'var(--hover)' }}>
                <span>Snooze</span>
                <IconChevron />
              </button>
            </div>
            <button role="menuitem">Done</button>
          </div>
          <div className="sb-menu sb-submenu" role="menu" style={{ position: 'static' }}>
            {choices.map((c) => (
              <button key={c.preset} role="menuitem">
                <span>{c.label}</span>
                <span className="sb-menu-secondary">{c.when}</span>
              </button>
            ))}
            <button role="menuitem">
              <span>Pick a date &amp; time…</span>
            </button>
          </div>
        </div>
      </Group>

      <Group title="Snooze — date &amp; time popover">
        <div style={box} className="g-sb-static">
          <SnoozePickerPanel now={DEMO_NOW.getTime()} onPick={() => {}} onCancel={() => {}} />
        </div>
      </Group>

      <Group title="Snooze — Snoozed section in Archive">
        <div style={box} className="g-sb-static">
          <ArchivePanel
            items={MOCK_ARCHIVE}
            snoozed={SNOOZED}
            query={q}
            now={DEMO_NOW.getTime()}
            onQuery={setQ}
            onRestore={() => {}}
            onOpenNow={() => {}}
            onClose={() => {}}
          />
        </div>
      </Group>
    </>
  )
}
