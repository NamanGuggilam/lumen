/**
 * Theme editor live preview: a miniature window in light and in dark, drawn with the real
 * tokens (so it shows exactly what the user's colours, accent, radius and fonts do), plus an
 * AA contrast readout for body text on the window and card colours.
 */
import { useEffect, useRef, useState } from 'react'
import { contrastRatio } from '../../../shared/theme'
import { IconCheck } from '../icons'

/** WCAG AA for body text. */
const AA = 4.5

interface Readout {
  label: string
  ratio: number | null
}

function readContrast(el: HTMLElement): Readout[] {
  const cs = getComputedStyle(el)
  const v = (name: string) => cs.getPropertyValue(name).trim()
  return [
    { label: 'Text on window', ratio: contrastRatio(v('--text'), v('--bg')) },
    { label: 'Text on card', ratio: contrastRatio(v('--text'), v('--surface')) },
    { label: 'Secondary on card', ratio: contrastRatio(v('--text-secondary'), v('--surface')) },
  ]
}

function MiniWindow({ mode, stamp }: { mode: 'light' | 'dark'; stamp: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [readout, setReadout] = useState<Readout[]>([])
  useEffect(() => {
    // The theme stylesheet is written by the page's useTheme effect, which runs after ours; read next frame.
    const raf = requestAnimationFrame(() => ref.current && setReadout(readContrast(ref.current)))
    return () => cancelAnimationFrame(raf)
  }, [stamp])
  const label = mode === 'light' ? 'Light' : 'Dark'
  return (
    <figure className="tp-window" aria-label={`${label} preview`}>
      {/* Only the frame takes the mode's tokens; the caption stays in the page's own colours. */}
      <div className={`tp-frame theme-${mode}`} ref={ref}>
        <div className="tp-sidebar" aria-hidden="true">
          <span className="tp-row tp-row-active">
            <span className="tp-marker" />
            <span className="tp-fav" />
            <span className="tp-line" />
          </span>
          <span className="tp-row">
            <span className="tp-fav" />
            <span className="tp-line tp-line-short" />
          </span>
          <span className="tp-row">
            <span className="tp-fav" />
            <span className="tp-line" />
          </span>
        </div>
        <div className="tp-card">
          <span className="tp-greeting serif">Good evening</span>
          <span className="tp-body">Calm, warm and quiet.</span>
          <span className="tp-secondary">Secondary text</span>
          <span className="tp-button">Primary</span>
        </div>
      </div>
      <figcaption className="tp-caption">
        <span className="tp-mode">{label}</span>
        {readout.map((r) => {
          const ok = r.ratio === null || r.ratio >= AA
          return (
            <span key={r.label} className={`tp-ratio${ok ? '' : ' tp-ratio-low'}`} title={ok ? 'Meets WCAG AA' : 'Below WCAG AA (4.5:1): hard to read'}>
              {ok && r.ratio !== null && <IconCheck />}
              {r.label} {r.ratio === null ? '–' : `${r.ratio.toFixed(1)}:1`}
            </span>
          )
        })}
      </figcaption>
    </figure>
  )
}

/** `stamp` changes whenever theme-relevant values change, so the readout re-measures. */
export function ThemePreview({ stamp }: { stamp: string }) {
  return (
    <div className="tp-pair">
      <MiniWindow mode="light" stamp={stamp} />
      <MiniWindow mode="dark" stamp={stamp} />
    </div>
  )
}
