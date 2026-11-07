import { useCallback, useEffect, useRef, useState } from 'react'
import { SPACE_PALETTE } from '../../../shared/model'
import { onboardingSteps, WELCOME_URL, type DefaultBrowserResult, type OnboardingInfo, type OnboardingStep } from '../../../shared/onboarding'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { BrowserStep, ImportStep, MusicStep, NameStep, SpacesStep, StepShell, type ImportState } from './Steps'

const api = window.browserAPI

const COPY: Record<OnboardingStep, { title: string; subtitle: string }> = {
  name: { title: 'Welcome to Lumen', subtitle: 'What should we call you? It shows in your greeting.' },
  import: { title: 'Bring your things over', subtitle: 'Import bookmarks and history from your browser so ⌘T finds them.' },
  spaces: { title: 'Your Spaces', subtitle: 'Rename, recolour, remove or add. You can change these any time.' },
  music: { title: 'Pick your music', subtitle: 'Choose one or more. Each gets its own panel on the right.' },
  browser: { title: 'Make Lumen your default?', subtitle: 'Optional. You can change it later in your system settings.' },
}

export function OnboardingApp() {
  useTheme()
  const state = useUi((s) => s.state)
  const [info, setInfo] = useState<OnboardingInfo | null>(null)
  const [idx, setIdx] = useState(0)
  const [name, setName] = useState<string | null>(null)
  const [imp, setImp] = useState<ImportState>({ sources: [], browser: null, profileId: '', bookmarks: true, history: true, includeTrash: false, phase: 'idle', result: null })
  const [browserResult, setBrowserResult] = useState<DefaultBrowserResult | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void api.invoke('onboarding:info').then((i) => {
      setInfo(i)
      // Vivaldi is listed first, so it's preselected when installed.
      const first = i.browsers[0]
      setImp((s) => ({ ...s, sources: i.browsers, browser: first?.id ?? null, profileId: first?.profiles[0]?.id ?? '' }))
    })
  }, [])

  const settings = state?.settings
  const steps = onboardingSteps(info?.defaultBrowser.available ?? false)
  const step = steps[Math.min(idx, steps.length - 1)]!
  const last = idx >= steps.length - 1
  const nameValue = name ?? settings?.profile.name ?? ''

  const finish = useCallback(() => void api.invoke('onboarding:finish'), [])
  const next = useCallback(() => (idx >= steps.length - 1 ? finish() : setIdx(idx + 1)), [idx, steps.length, finish])

  const runImport = async () => {
    setImp((s) => ({ ...s, phase: 'running' }))
    try {
      if (!imp.browser) return
      const result = await api.invoke('onboarding:import', { browser: imp.browser, profileId: imp.profileId, bookmarks: imp.bookmarks, history: imp.history, includeTrash: imp.includeTrash })
      setImp((s) => ({ ...s, phase: 'done', result }))
    } catch {
      setImp((s) => ({ ...s, phase: 'done', result: { ok: false, bookmarks: 0, folders: 0, history: 0, error: 'The import failed. You can skip this and try again later.' } }))
    }
  }

  const welcomeTab = state?.tabs.find((t) => t.url === WELCOME_URL)
  const spaces = (state?.spaces ?? []).filter((s) => s.kind !== 'inbox')

  const importPending = !!imp.browser && imp.phase === 'idle' && (imp.bookmarks || imp.history)
  const browserPending = !browserResult?.ok && !info?.defaultBrowser.isDefault

  const primary = async () => {
    if (busy) return
    if (step === 'name') {
      const v = nameValue.trim()
      if (v !== (settings?.profile.name ?? '')) await api.invoke('settings:set', { patch: { profile: { name: v } } })
      return next()
    }
    if (step === 'import' && importPending) return void runImport()
    if (step === 'browser' && browserPending && !browserResult) {
      setBusy(true)
      try {
        setBrowserResult(await api.invoke('onboarding:setDefaultBrowser'))
      } finally {
        setBusy(false)
      }
      return
    }
    next()
  }
  const primaryRef = useRef(primary)
  primaryRef.current = primary
  const nextRef = useRef(next)
  nextRef.current = next

  // Enter continues, Esc skips. Native controls keep their own Enter (buttons, selects, radios).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (e.key === 'Escape') {
        e.preventDefault()
        nextRef.current()
      } else if (e.key === 'Enter') {
        if (t && /^(BUTTON|A|SELECT|TEXTAREA)$/.test(t.tagName)) return
        if (t instanceof HTMLInputElement && (t.type === 'checkbox' || t.type === 'radio')) return
        e.preventDefault()
        void primaryRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!state || !info || !settings) return null

  let primaryLabel = last ? 'Finish' : 'Continue'
  if (step === 'import' && importPending) primaryLabel = 'Import'
  if (step === 'browser' && browserPending && !browserResult) primaryLabel = 'Make default'
  const importBusy = step === 'import' && imp.phase === 'running'

  const nextColor = SPACE_PALETTE.find((c) => !spaces.some((s) => s.color.toLowerCase() === c.toLowerCase())) ?? SPACE_PALETTE[0]!

  return (
    <div className="ob-page">
      <header className="ob-top">
        <button type="button" className="btn btn-ghost" onClick={finish}>
          Skip setup
        </button>
      </header>
      <main className="ob-main" key={step}>
        <StepShell
          index={idx}
          total={steps.length}
          title={COPY[step].title}
          subtitle={COPY[step].subtitle}
          primaryLabel={importBusy ? 'Importing…' : primaryLabel}
          primaryBusy={importBusy || busy}
          onPrimary={() => void primary()}
          onSkip={next}
          skipLabel={last ? 'Not now' : 'Skip'}
        >
          {step === 'name' && <NameStep name={nameValue} onName={setName} />}
          {step === 'import' && <ImportStep state={imp} onChange={(p) => setImp((s) => ({ ...s, ...p }))} />}
          {step === 'spaces' && (
            <SpacesStep
              spaces={spaces}
              lockedId={welcomeTab?.spaceId}
              onRename={(id, n) => void api.invoke('space:update', { spaceId: id, name: n })}
              onColor={(id, c) => void api.invoke('space:update', { spaceId: id, color: c })}
              onRemove={(id) => void api.invoke('space:delete', { spaceId: id })}
              onAdd={() => void api.invoke('space:create', { name: 'New Space', color: nextColor, activate: false })}
            />
          )}
          {step === 'music' && (
            <MusicStep value={settings.panels.musicServices} onChange={(ids) => void api.invoke('settings:set', { patch: { panels: { musicServices: ids } } })} />
          )}
          {step === 'browser' && <BrowserStep result={browserResult} isDefault={info.defaultBrowser.isDefault} />}
        </StepShell>
      </main>
    </div>
  )
}
