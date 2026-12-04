import { PromptQueue, type PermissionPromptPayload } from '../../shared/permissions'
import type { PendingPrompt, PromptAnswer, PromptHost } from './permissionManager'

export interface WindowPermissionsDeps {
  /**
   * WebContents ids whose prompts may be shown now, in priority order: the active tab, then the right panel's active
   * page while the panel is on screen.
   */
  activeWcIds(): number[]
  /** True when the id belongs to a tab view or a right-panel page of this window. */
  ownsContents(wcId: number): boolean
  /** Queue changed: re-sync the overlay. */
  onChange(): void
}

/** Per-window prompt queue (per tab or panel page), driven into the overlay by BrowserWindowController. */
export class WindowPermissions implements PromptHost {
  private readonly queue = new PromptQueue<PendingPrompt>()

  constructor(private readonly deps: WindowPermissionsDeps) {}

  ownsContents(wcId: number): boolean {
    return this.deps.ownsContents(wcId)
  }

  enqueue(p: PendingPrompt): void {
    this.queue.add(p)
    this.deps.onChange()
  }

  dropContents(wcId: number): void {
    const gone = this.queue.drop(wcId)
    for (const p of gone) p.settle(null)
    if (gone.length) this.deps.onChange()
  }

  /** WebContents id the current prompt belongs to (null when there is none). */
  currentGroup(): number | null {
    for (const wc of this.deps.activeWcIds()) if (this.queue.head(wc)) return wc
    return null
  }

  /** The prompt to show now: the oldest of the first on-screen page that has one. */
  current(): PermissionPromptPayload | null {
    const wc = this.currentGroup()
    const p = this.queue.head(wc)
    if (!p || wc === null) return null
    return {
      requestId: p.id,
      origin: p.origin,
      kinds: p.kinds,
      canRemember: p.canRemember,
      manual: p.manual,
      waiting: this.queue.pending(wc) - 1,
      sources: p.sources,
    }
  }

  respond(requestId: string, answer: PromptAnswer): void {
    const p = this.queue.remove(requestId)
    if (!p) return
    p.settle(p.canRemember ? answer : { ...answer, remember: false })
    this.deps.onChange()
  }

  /** Esc / overlay dismissal: Block, for this time only. */
  dismissCurrent(): void {
    const cur = this.current()
    if (cur) this.respond(cur.requestId, { decision: 'deny', remember: false })
  }

  /** Window closing: deny everything still waiting. */
  denyAll(): void {
    for (const p of this.queue.dropAll()) p.settle(null)
  }
}
