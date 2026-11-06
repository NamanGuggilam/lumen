import type { EdgeSide } from '../../../shared/model'
import './edge.css'

export interface EdgeHintProps {
  side: EdgeSide
  /** True while the side is hidden (auto mode, not revealed). The sliver fades out otherwise. */
  hidden: boolean
  /** settings.edges.showHints */
  enabled?: boolean
}

/** Frosted glass sliver hugging a hidden window edge; lives in the page-card gutter. */
export function EdgeHint({ side, hidden, enabled = true }: EdgeHintProps) {
  const shown = enabled && hidden
  return <div className="edge-hint" data-side={side} data-shown={shown} aria-hidden="true" />
}
