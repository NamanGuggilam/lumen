import { PromptQueue, type PermissionPromptPayload } from '../../shared/permissions'
import type { PendingPrompt, PromptAnswer, PromptHost } from './permissionManager'

export interface WindowPermissionsDeps {
  /** WebContents id of the active tab (only its prompts are shown). */
  activeWcId(): number | null
  /** True when the id belongs to a tab view of this window. */
  ownsContents(wcId: number): boolean
  /** Queue changed: re-sync the overlay. */
  onChange(): void
}

/** Per-window prompt queue (per tab), driven into the overlay by BrowserWindowController. */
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

  /** The prompt to show now: the active tab's oldest. */
  current(): PermissionPromptPayload | null {
    const wc = this.deps.activeWcId()
    const p = this.queue.head(wc)
    if (!p || wc === null) return null
    return {
      requestId: p.id,
      origin: p.origin,
      kinds: p.kinds,
      canRemember: p.canRemember,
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
