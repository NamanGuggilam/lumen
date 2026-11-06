import { useEffect } from 'react'
import type { Rect } from '../../../../shared/ipc'
import { IconClose, IconEnter, IconGlobe, IconSplit } from '../../icons'
import { shortcutKeys } from '../palette/nav'
import './peek.css'

export interface PeekFrameProps {
  title: string
  url: string
  faviconUrl?: string | null
  /** Where the native page card sits (overlay coordinates). The frame draws around it, never over it. */
  cardRect: Rect
  /** The slim control bar above the card. */
  barRect: Rect
  /** Play the exit transition (the host then destroys the view). */
  closing?: boolean
  onExpand: () => void
  onSplit: () => void
  onClose: () => void
}

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

const rectStyle = (r: Rect) => ({ left: r.x, top: r.y, width: r.width, height: r.height })

/** Peek chrome: scrim, card shadow (behind the native view) and the control bar (above it). */
export function PeekFrame({ title, url, faviconUrl, cardRect, barRect, closing, onExpand, onSplit, onClose }: PeekFrameProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        onExpand()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onExpand])

  const state = closing ? 'peek-closing' : ''
  return (
    <div className={`peek-root ${state}`}>
      <div className="peek-scrim" onMouseDown={onClose} />
      <div className="peek-shadow" style={rectStyle(cardRect)} />
      <div className="peek-bar" style={rectStyle(barRect)} role="toolbar" aria-label="Peek">
        <span className="peek-fav">
          {faviconUrl ? <img src={faviconUrl} alt="" /> : <IconGlobe />}
        </span>
        <span className="peek-title">{title || domainOf(url)}</span>
        <span className="peek-domain">{domainOf(url)}</span>
        <span className="peek-spacer" />
        <button className="btn btn-ghost peek-btn" onClick={onExpand} title="Open as tab">
          <IconEnter />
          Open as tab
          <kbd className="pal-key">{shortcutKeys('CmdOrCtrl+Enter', IS_MAC).join('')}</kbd>
        </button>
        <button className="btn btn-ghost peek-btn" onClick={onSplit} title="Open in split">
          <IconSplit />
          Open in split
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="Close Peek" title="Close (Esc)">
          <IconClose />
        </button>
      </div>
    </div>
  )
}
