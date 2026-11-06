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
export class ShortcutDispatcher {
  private parsed: [CommandId, ParsedAccelerator][] = []
  private last: { id: CommandId; at: number } | null = null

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

  attach(wc: WebContents): void {
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.isAutoRepeat) return
      for (const [id, accel] of this.parsed) {
        if (matchesAccelerator(input, accel)) {
          event.preventDefault()
          this.dispatch(id)
          return
        }
      }
    })
  }
}
