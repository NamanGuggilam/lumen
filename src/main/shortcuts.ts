import type { WebContents } from 'electron'
import { matchesAccelerator, parseAccelerator, type ParsedAccelerator } from '../shared/accelerator'
import { COMMAND_IDS, type CommandId } from '../shared/commands'

/**
 * One dispatcher for every shortcut. Two entry points feed it:
 *  - the application Menu (accelerators; works with a hidden menu bar via autoHideMenuBar)
 *  - `before-input-event` on every WebContents we own (fallback for anything the menu misses,
 *    e.g. a focused page swallowing a key on Windows/Linux)
 * When before-input-event matches, it calls preventDefault(), which also suppresses the menu
 * accelerator, so a command fires once. A short dedupe window guards the rest.
 */
/** Commands that act on press, auto-repeat AND release (edge peek while held). */
const HOLD_COMMANDS = new Set<CommandId>(['sidebar.toggle', 'rightPanel.toggle'])
/**
 * Commands that only exist in a context (e.g. ⌘↩ = "Open Peek as tab"). Elsewhere the key goes to the
 * page untouched, so web apps keep their own ⌘↩ (send in Gmail/Slack).
 */
export const CONTEXT_COMMANDS: ReadonlySet<CommandId> = new Set<CommandId>(['peek.expand'])

/**
 * Web-standard commands a page may take over, as in Chrome: Google Docs draws its text on a canvas and opens its own
 * find box on ⌘F (the browser's find can't see the text), prints its own way on ⌘P, and uses ⇧⌘C for word count.
 * In a web tab these keys go to the page first; on macOS a key the page doesn't take (no preventDefault) then reaches
 * the application Menu, whose accelerator runs the command. Lumen's own shortcuts (⌘S, ⌘T, ⌘W…) stay browser-first.
 */
export const PAGE_FIRST_COMMANDS: ReadonlySet<CommandId> = new Set<CommandId>(['find.open', 'find.next', 'find.prev', 'page.print', 'url.copy'])

export type HoldHandler = (id: CommandId, phase: 'down' | 'up', repeat: boolean) => void

export class ShortcutDispatcher {
  private parsed: [CommandId, ParsedAccelerator][] = []
  private last: { id: CommandId; at: number } | null = null
  private holdHandler: HoldHandler | null = null
  /** Physical key code → held hold-command, so its key-up is routed even if modifiers were released first. */
  private held = new Map<string, CommandId>()

  private contextCheck: (id: CommandId, wc: WebContents) => boolean = () => false

  /** Decides whether a context command applies to keys typed in `wc`. */
  setContextCheck(check: (id: CommandId, wc: WebContents) => boolean): void {
    this.contextCheck = check
  }

  setHoldHandler(h: HoldHandler): void {
    this.holdHandler = h
  }

  constructor(
    private readonly platform: string,
    private readonly run: (id: CommandId) => void,
  ) {}

  setBindings(bindings: Record<CommandId, string>): void {
    this.parsed = []
    for (const id of COMMAND_IDS) {
      const p = parseAccelerator(bindings[id] ?? '', this.platform)
      if (p) this.parsed.push([id, p])
    }
  }

  dispatch(id: CommandId): void {
    const now = Date.now()
    if (this.last && this.last.id === id && now - this.last.at < 40) return
    this.last = { id, at: now }
    this.run(id)
  }

  /** `page`: a web tab or panel page (page-first commands reach it first on macOS; see PAGE_FIRST_COMMANDS). */
  attach(wc: WebContents, opts: { page?: boolean } = {}): void {
    const pageFirst = !!opts.page && this.platform === 'darwin'
    wc.on('before-input-event', (event, input) => {
      if (input.type === 'keyUp') {
        const id = this.held.get(input.code)
        if (id) {
          this.held.delete(input.code)
          event.preventDefault()
          this.holdHandler?.(id, 'up', false)
        }
        return
      }
      if (input.type !== 'keyDown') return
      for (const [id, accel] of this.parsed) {
        if (matchesAccelerator(input, accel)) {
          if (CONTEXT_COMMANDS.has(id) && !this.contextCheck(id, wc)) continue
          if (pageFirst && PAGE_FIRST_COMMANDS.has(id)) return // the page decides; the Menu runs it if unhandled
          event.preventDefault()
          if (HOLD_COMMANDS.has(id) && this.holdHandler) {
            this.held.set(input.code, id)
            this.holdHandler(id, 'down', input.isAutoRepeat)
          } else if (!input.isAutoRepeat) {
            this.dispatch(id)
          }
          return
        }
      }
    })
  }
}
