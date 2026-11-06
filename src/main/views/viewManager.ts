import type { View } from 'electron'
import type { ID, Tab } from '../../shared/model'
import type { Rect } from '../../shared/ipc'
import { LiveTab, type LiveTabCallbacks } from './liveTab'

/**
 * Owns tab WebContentsViews. Tabs are created lazily (`ensureLive`) and only
 * the shown ones are attached to the window, inserted just above the chrome
 * view (index 1) so the overlay view always stays on top.
 */
export class ViewManager {
  private readonly live = new Map<ID, LiveTab>()
  private attached = new Set<ID>()

  constructor(
    private readonly parent: View,
    private readonly cb: LiveTabCallbacks,
  ) {}

  get(id: ID): LiveTab | undefined {
    return this.live.get(id)
  }

  isLive(id: ID): boolean {
    return this.live.has(id)
  }

  liveIds(): ID[] {
    return [...this.live.keys()]
  }

  ensureLive(tab: Tab, partition: string): LiveTab {
    let lt = this.live.get(tab.id)
    if (!lt) {
      lt = new LiveTab(tab.id, tab, partition, this.cb)
      this.live.set(tab.id, lt)
    }
    return lt
  }

  /** Attach exactly these tabs at these rects; detach everything else. */
  show(panes: { id: ID; rect: Rect }[], radius = 0): void {
    const want = new Set(panes.map((p) => p.id))
    for (const id of this.attached) {
      if (!want.has(id)) {
        const lt = this.live.get(id)
        if (lt) this.parent.removeChildView(lt.view)
      }
    }
    for (const { id, rect } of panes) {
      const lt = this.live.get(id)
      if (!lt) continue
      if (!this.attached.has(id)) this.parent.addChildView(lt.view, 1)
      lt.view.setBounds(rect)
      lt.view.setBorderRadius(radius)
      lt.view.setVisible(!lt.runtime.crashed)
    }
    this.attached = new Set([...want].filter((id) => this.live.has(id)))
  }

  discard(id: ID): void {
    const lt = this.live.get(id)
    if (!lt) return
    if (this.attached.has(id)) this.parent.removeChildView(lt.view)
    this.attached.delete(id)
    this.live.delete(id)
    lt.destroy()
  }

  destroyAll(): void {
    for (const id of [...this.live.keys()]) this.discard(id)
  }
}
