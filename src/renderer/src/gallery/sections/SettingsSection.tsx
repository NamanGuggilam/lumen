import { useState, type ReactNode } from 'react'
import { SPACE_PALETTE } from '../../../../shared/model'
import { AppIconPicker, ColorSwatches, FolderRow, Keys, ListEditor, MultiToggle, Segmented, Select, Slider, TextField, Toggle } from '../../settings/controls'
import { ShortcutRecorder } from '../../settings/controls'
import { ProfilesView } from '../../settings/blocks'
import type { GoogleImportSource } from '../../../../shared/googleImport'
import type { Profile } from '../../../../shared/profiles'
import type { Space } from '../../../../shared/model'
import { ThemePreview } from '../../settings/ThemePreview'
import { ContrastConfirm } from '../../settings/contrastGuard'
import '../../settings/controls.css'
import '../../settings/settings.css'

function Demo({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="st-row">
      <div className="st-row-text">
        <div className="st-label">{label}</div>
        <div className="st-desc">{hint}</div>
      </div>
      <div className="st-row-control">{children}</div>
    </div>
  )
}

const DEMO_PROFILES: Profile[] = [
  { id: 'personal', name: 'Personal', partition: 'persist:p', color: '#7c6cff', createdAt: 0 },
  { id: 'school', name: 'School', partition: 'persist:s', color: '#2f9e6f', createdAt: 0 },
  { id: 'spare', name: 'Spare', partition: 'persist:x', color: '#d9822b', createdAt: 0 },
]
const DEMO_SPACES: Space[] = [
  { id: 'a', name: 'Research', color: '#7c6cff', order: 0, createdAt: 0, partition: 'persist:p', profileId: 'personal' },
  { id: 'b', name: 'Classes', color: '#2f9e6f', order: 1, createdAt: 0, partition: 'persist:s', profileId: 'school' },
]

const DEMO_GOOGLE_SOURCES: GoogleImportSource[] = [
  { id: 'vivaldi', name: 'Vivaldi', profiles: [{ id: 'Default', name: 'Default', email: 'naman@example.com' }, { id: 'Profile 1', name: 'School' }] },
  { id: 'chrome', name: 'Chrome', profiles: [{ id: 'Default', name: 'Person 1' }] },
]

/** Gallery: Settings > Profiles block. */
export function ProfilesDemo() {
  return (
    <div className="st-card">
      <ProfilesView
        profiles={DEMO_PROFILES}
        spaces={DEMO_SPACES}
        onCreate={() => {}}
        onUpdate={() => {}}
        onDelete={() => {}}
        googleImport={{
          sources: DEMO_GOOGLE_SOURCES,
          onImport: () => new Promise(() => {}),
          initial: { ok: true, imported: 14, email: 'naman@example.com' },
        }}
      />
    </div>
  )
}

/** Gallery: every Settings control in the current style (theme comes from the parent panel). */
export function SettingsSection() {
  const [on, setOn] = useState(true)
  const [seg, setSeg] = useState('system')
  const [sel, setSel] = useState('google')
  const [blur, setBlur] = useState<number | null>(24)
  const [sleep, setSleep] = useState<number | null>(null)
  const [accent, setAccent] = useState('')
  const [surface, setSurface] = useState('')
  const [music, setMusic] = useState<string[]>(['spotify', 'youtube-music'])
  const [appIcon, setAppIcon] = useState('serif')
  const [text, setText] = useState('Naman')
  const [folder, setFolder] = useState('/Users/you/Downloads')
  const [accel, setAccel] = useState('Alt+CmdOrCtrl+S')
  const [list, setList] = useState(['example.com', 'news.example.org'])
  const platform = 'darwin'
  return (
    <div className="st-card">
      <Demo label="Toggle" hint="On and off.">
        <Toggle checked={on} label="Demo toggle" onChange={setOn} />
      </Demo>
      <Demo label="Segmented control" hint="A few exclusive choices.">
        <Segmented value={seg} label="Theme" options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={setSeg} />
      </Demo>
      <Demo label="App icon" hint="Dock icon previews (Settings → Appearance).">
        <AppIconPicker value={appIcon} label="App icon" options={[{ value: 'serif', label: 'Serif L' }, { value: 'glow', label: 'Glow' }, { value: 'card', label: 'Page card' }]} onChange={setAppIcon} />
      </Demo>
      <Demo label="Multi-select" hint="Pick one or more (music panels).">
        <MultiToggle values={music} label="Music panels" options={[{ value: 'spotify', label: 'Spotify' }, { value: 'youtube-music', label: 'YouTube Music' }, { value: 'apple-music', label: 'Apple Music' }, { value: 'soundcloud', label: 'SoundCloud' }]} onChange={setMusic} />
      </Demo>
      <Demo label="Select" hint="Longer lists of choices.">
        <Select value={sel} label="Search engine" options={[{ value: 'google', label: 'Google' }, { value: 'duckduckgo', label: 'DuckDuckGo' }, { value: 'kagi', label: 'Kagi' }]} onChange={setSel} />
      </Demo>
      <Demo label="Slider with value" hint="Live as you drag.">
        <Slider value={blur} min={0} max={40} step={1} format={(v) => `${v} px`} label="Blur" onChange={setBlur} />
      </Demo>
      <Demo label="Slider with Never" hint="A nullable setting.">
        <Slider value={sleep} min={5} max={240} step={5} fallback={30} neverLabel="Never" format={(v) => `${v} min`} label="Sleep" onChange={setSleep} />
      </Demo>
      <Demo label="Colour swatches" hint="Default, palette and a hex field.">
        <ColorSwatches value={accent} colors={SPACE_PALETTE} label="Accent" defaultLabel="Default" onChange={setAccent} />
      </Demo>
      <Demo label="Text input" hint="Plain text.">
        <TextField value={text} label="Name" onChange={setText} />
      </Demo>
      <Demo label="Folder picker" hint="Choose a folder or use the default.">
        <FolderRow value={folder} emptyLabel="System Downloads folder" onChoose={() => setFolder('/Users/you/Documents')} onClear={() => setFolder('')} />
      </Demo>
      <Demo label="Shortcut recorder" hint="Click, then press keys. Try ⌘T to see a conflict.">
        <ShortcutRecorder
          accelerator={accel}
          platform={platform}
          label="Demo shortcut"
          findConflict={(a) => (a === 'CmdOrCtrl+T' ? 'tab.new' : null)}
          onAssign={(a) => setAccel(a)}
        />
      </Demo>
      <Demo label="Keycaps" hint="Display only.">
        <Keys accelerator="Alt+Shift+CmdOrCtrl+Down" platform={platform} />
      </Demo>
      <div className="st-row st-row-stack">
        <div className="st-row-text">
          <div className="st-label">Theme preview</div>
          <div className="st-desc">Light and dark miniatures with the AA contrast readout.</div>
        </div>
        <ThemePreview stamp="gallery" />
      </div>
      <div className="st-row st-row-stack">
        <div className="st-row-text">
          <div className="st-label">Contrast confirm</div>
          <div className="st-desc">Shown before a colour that drops text below AA is saved.</div>
        </div>
        <ContrastConfirm issues={['Light: text on window (3.1:1)']} onConfirm={() => {}} onCancel={() => {}} />
      </div>
      <Demo label="Optional colour" hint="Default or a hex value (window and card colours).">
        <ColorSwatches value={surface} colors={[]} label="Window colour" defaultLabel="Default" onChange={setSurface} />
      </Demo>
      <div className="st-row st-row-stack">
        <div className="st-row-text">
          <div className="st-label">List editor</div>
          <div className="st-desc">Add and remove entries.</div>
        </div>
        <ListEditor items={list} onChange={setList} placeholder="example.com" label="Demo list" />
      </div>
    </div>
  )
}
