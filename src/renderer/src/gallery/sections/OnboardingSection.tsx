/** Gallery section for first-run onboarding: each step with the real components, static. */
import '../../onboarding/onboarding.css'
import { SEED_SPACES, type Space } from '../../../../shared/model'
import { BrowserStep, ImportStep, MusicStep, NameStep, SpacesStep, StepShell, type ImportState } from '../../onboarding/Steps'

const spaces: Space[] = SEED_SPACES.map((s, i) => ({ id: `s${i}`, name: s.name, color: s.color, icon: s.icon, order: i, createdAt: i, partition: `p${i}` }))
const noop = () => {}

const base: ImportState = {
  sources: [
    {
      id: 'vivaldi',
      name: 'Vivaldi',
      profiles: [
        { id: 'Default', name: 'Naman', hasBookmarks: true, hasHistory: true, trashBookmarks: 44 },
        { id: 'Profile 1', name: 'School', hasBookmarks: true, hasHistory: true },
      ],
    },
    { id: 'chrome', name: 'Chrome', profiles: [{ id: 'Default', name: 'Default', hasBookmarks: true, hasHistory: true }] },
  ],
  browser: 'vivaldi',
  profileId: 'Default',
  bookmarks: true,
  history: true,
  includeTrash: false,
  phase: 'idle',
  result: null,
}

function Card({ children, ...p }: Omit<Parameters<typeof StepShell>[0], 'onPrimary' | 'onSkip' | 'index' | 'total'> & { index: number }) {
  return (
    <div className="ob-page" style={{ height: 'auto' }}>
      <StepShell {...p} total={5} onPrimary={noop} onSkip={noop}>
        {children}
      </StepShell>
    </div>
  )
}

export function OnboardingSection() {
  return (
    <div className="g-onboarding" style={{ display: 'grid', gap: 'var(--space-8)' }}>
      <Card index={0} title="Welcome to Lumen" subtitle="What should we call you? It shows in your greeting." primaryLabel="Continue">
        <NameStep name="Naman" onName={noop} />
      </Card>
      <Card index={1} title="Bring your things over" subtitle="Import bookmarks and history from your browser so ⌘T finds them." primaryLabel="Import">
        <ImportStep state={base} onChange={noop} />
      </Card>
      <Card index={1} title="Bring your things over" subtitle="Import bookmarks and history from your browser so ⌘T finds them." primaryLabel="Continue">
        <ImportStep
          state={{ ...base, phase: 'done', result: { ok: true, bookmarks: 214, folders: 18, history: 9120 } }}
          onChange={noop}
        />
      </Card>
      <Card index={1} title="Bring your things over" subtitle="Import bookmarks and history from your browser so ⌘T finds them." primaryLabel="Continue">
        <ImportStep state={{ ...base, sources: [], browser: null }} onChange={noop} />
      </Card>
      <Card index={2} title="Your Spaces" subtitle="Rename, recolour, remove or add. You can change these any time." primaryLabel="Continue">
        <SpacesStep spaces={spaces} lockedId="s0" onRename={noop} onColor={noop} onRemove={noop} onAdd={noop} />
      </Card>
      <Card index={3} title="Pick your music" subtitle="The Music panel opens this service." primaryLabel="Continue">
        <MusicStep value={['spotify', 'youtube-music']} onChange={noop} />
      </Card>
      <Card index={4} title="Make Lumen your default?" subtitle="Optional. You can change it later in your system settings." primaryLabel="Make default">
        <BrowserStep result={null} isDefault={false} />
      </Card>
    </div>
  )
}
