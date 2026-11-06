import { clipboard, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { COMMAND_IDS } from '../shared/commands'
import type { InvokeChannel, InvokeMap } from '../shared/ipc'
import type { ID } from '../shared/model'
import type { BrowserWindowController } from './browserWindow'
import type { AppCore } from './core'
import type { BrowserModel } from './model'

const id = z.string().min(1).max(64)
const tabRef = z.object({ tabId: id.optional() }).optional()
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const name = z.string().trim().min(1).max(80)
const icon = z.string().max(16)

/** Payload validators, one per channel. Main never trusts renderer input. */
const schemas: { [C in InvokeChannel]: z.ZodType } = {
  'state:get': z.undefined(),
  'layout:setContentRect': z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  'layout:setSidebar': z.object({ width: z.number().finite().optional(), collapsed: z.boolean().optional() }),
  'tab:navigate': z.object({ tabId: id.optional(), input: z.string().max(32_768), newTab: z.boolean().optional() }),
  'tab:create': z.object({ url: z.string().max(32_768).optional(), spaceId: id.optional(), folderId: id.optional(), activate: z.boolean().optional() }),
  'tab:activate': z.object({ tabId: id }),
  'tab:close': z.object({ tabId: id }),
  'tab:archive': z.object({ tabId: id }),
  'tab:move': z.object({
    tabId: id,
    spaceId: id.optional(),
    folderId: id.nullable().optional(),
    pinned: z.boolean().optional(),
    index: z.number().int().min(0).max(100_000),
  }),
  'tab:pin': z.object({ tabId: id }),
  'tab:unpin': z.object({ tabId: id }),
  'tab:returnHome': z.object({ tabId: id }),
  'tab:mute': z.object({ tabId: id, muted: z.boolean() }),
  'folder:create': z.object({ spaceId: id, name: name.optional(), tabIds: z.array(id).max(500).optional() }),
  'folder:rename': z.object({ folderId: id, name }),
  'folder:toggle': z.object({ folderId: id, collapsed: z.boolean().optional() }),
  'folder:delete': z.object({ folderId: id }),
  'space:create': z.object({ name, color: hex, icon: icon.optional() }),
  'space:update': z.object({ spaceId: id, name: name.optional(), color: hex.optional(), icon: icon.nullable().optional() }),
  'space:delete': z.object({ spaceId: id }),
  'space:activate': z.object({ spaceId: id }),
  'space:reorder': z.object({ spaceIds: z.array(id).max(100) }),
  'archive:restore': z.object({ ids: z.array(id).max(10_000) }),
  'toast:dismiss': z.object({ id: z.string().max(200) }),
  'edge:hold': z.object({ side: z.enum(['left', 'right']), reason: z.string().min(1).max(40), on: z.boolean() }),
  'edge:pointer': z.object({ side: z.enum(['left', 'right']), inside: z.boolean() }),
  'edge:setWidth': z.object({ side: z.enum(['left', 'right']), width: z.number().finite() }),
  'split:open': z.object({ tabId: id.optional() }),
  'split:swap': z.object({ a: id.optional(), b: id.optional() }),
  'split:close': z.object({ tabId: id.optional() }),
  'split:resize': z.object({ gutter: z.number().int().min(0).max(3), delta: z.number().finite().min(-5000).max(5000) }),
  'drag:page': z.object({ point: z.object({ tabId: id, x: z.number().finite(), y: z.number().finite() }).nullable() }),
  'drag:drop': z.object({ tabId: id, x: z.number().finite(), y: z.number().finite() }),
  'tab:back': tabRef,
  'tab:forward': tabRef,
  'tab:reload': tabRef,
  'tab:stop': tabRef,
  'overlay:close': z.undefined(),
  'overlay:painted': z.object({ seq: z.number().int() }),
  'command:run': z.object({ id: z.enum(COMMAND_IDS as [string, ...string[]]) }),
  'clipboard:writeText': z.object({ text: z.string().max(1_000_000) }),
  'window:control': z.object({ action: z.enum(['minimize', 'maximize', 'close']) }),
}

/**
 * The sidebar shows a Space's folders first, then its loose tabs, and sends a
 * drop index counted among loose *tabs* only. The model keeps folders and
 * loose tabs in one shared ordering. Translate: land right before the k-th
 * loose tab (or at the end), which preserves the visible relative tab order.
 */
export function looseTabIndexToModelIndex(model: Pick<BrowserModel, 'looseList'>, spaceId: ID, movedId: ID, k: number): number {
  const entries = model.looseList(spaceId).filter((e) => e.id !== movedId)
  let seen = 0
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]!.type !== 'tab') continue
    if (seen === k) return i
    seen++
  }
  return entries.length
}

type Ctx = { w: BrowserWindowController; core: AppCore }
type Handler<C extends InvokeChannel> = (ctx: Ctx, payload: InvokeMap[C][0]) => InvokeMap[C][1] | Promise<InvokeMap[C][1]>

const handlers: { [C in InvokeChannel]: Handler<C> } = {
  'state:get': ({ w }) => w.snapshot(),
  'layout:setContentRect': () => {}, // reserved for split view (Phase 4)
  'layout:setSidebar': ({ w }, p) => w.setSidebar(p),
  'tab:navigate': ({ w }, p) => w.navigate(p.input, { newTab: p.newTab, tabId: p.tabId }),
  'tab:create': ({ core }, p) => {
    core.model.createTab({ url: p.url ?? core.settings.startup.homeUrl, spaceId: p.spaceId, folderId: p.folderId, activate: p.activate })
  },
  'tab:activate': ({ core }, p) => core.model.activateTab(p.tabId),
  'tab:close': ({ core }, p) => {
    core.model.closeTab(p.tabId)
  },
  'tab:archive': ({ core }, p) => core.archiveNow([p.tabId]),
  'tab:move': ({ core }, p) => {
    const m = core.model
    const tab = m.getTab(p.tabId)
    if (!tab) return
    const spaceId = p.spaceId ?? tab.spaceId
    const pinned = p.pinned ?? tab.pinned
    const folderId = pinned ? null : p.folderId !== undefined ? p.folderId : spaceId === tab.spaceId ? tab.folderId : null
    const index = !pinned && folderId === null ? looseTabIndexToModelIndex(m, spaceId, p.tabId, p.index) : p.index
    m.moveTab(p.tabId, { spaceId: p.spaceId, folderId: pinned ? undefined : folderId, pinned: p.pinned, index })
  },
  'tab:pin': ({ core }, p) => core.model.pinTab(p.tabId),
  'tab:unpin': ({ core }, p) => core.model.unpinTab(p.tabId),
  'tab:returnHome': ({ w }, p) => w.returnHome(p.tabId),
  'tab:mute': ({ w }, p) => w.setMuted(p.tabId, p.muted),
  'folder:create': ({ core }, p) => {
    core.model.createFolder(p)
  },
  'folder:rename': ({ core }, p) => {
    core.model.renameFolder(p.folderId, p.name)
  },
  'folder:toggle': ({ core }, p) => {
    core.model.toggleFolder(p.folderId, p.collapsed)
  },
  'folder:delete': ({ core }, p) => core.model.deleteFolder(p.folderId),
  'space:create': ({ core }, p) => {
    const s = core.model.createSpace(p)
    core.model.activateSpace(s.id)
  },
  'space:update': ({ core }, p) => {
    const { spaceId, icon, ...rest } = p
    core.model.updateSpace(spaceId, { ...rest, ...(icon !== undefined ? { icon: icon || null } : {}) })
  },
  'space:delete': ({ core }, p) => {
    core.model.deleteSpace(p.spaceId)
  },
  'space:activate': ({ core }, p) => core.model.activateSpace(p.spaceId),
  'space:reorder': ({ core }, p) => core.model.reorderSpaces(p.spaceIds),
  'archive:restore': ({ core }, p) => core.restoreArchived(p.ids),
  'toast:dismiss': ({ core }, p) => core.dismissToast(p.id),
  'edge:hold': ({ w }, p) => w.edgeHold(p.side, p.reason, p.on),
  'edge:pointer': ({ w }, p) => w.edgePointer(p.side, p.inside),
  'edge:setWidth': ({ w }, p) => w.edges.setWidth(p.side, p.width),
  'split:open': ({ w }, p) => w.openInSplit(p.tabId),
  'split:swap': ({ w }, p) => w.splitSwap(p.a, p.b),
  'split:close': ({ w }, p) => w.closeSplit(p.tabId),
  'split:resize': ({ w }, p) => w.splitResize(p.gutter, p.delta),
  'drag:page': ({ w }, p) => w.dragOverPage(p.point),
  'drag:drop': ({ w }, p) => w.dropOnPage(p),
  'tab:back': ({ w }, p) => w.liveOrActive(p?.tabId)?.back(),
  'tab:forward': ({ w }, p) => w.liveOrActive(p?.tabId)?.forward(),
  'tab:reload': ({ w }, p) => w.reload(p?.tabId),
  'tab:stop': ({ w }, p) => w.liveOrActive(p?.tabId)?.stop(),
  'overlay:close': ({ w }) => w.closeOverlay(),
  'overlay:painted': ({ w }, p) => w.overlayPainted(p.seq),
  'command:run': ({ w }, p) => w.run(p.id),
  'clipboard:writeText': (_c, p) => clipboard.writeText(p.text),
  'window:control': ({ w }, p) => w.windowControl(p.action),
}

export function registerIpc(core: AppCore, findWindow: (sender: Electron.WebContents) => BrowserWindowController | null): void {
  for (const channel of Object.keys(handlers) as InvokeChannel[]) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, payload: unknown) => {
      const w = findWindow(event.sender)
      if (!w || !w.isUiSender(event.sender)) throw new Error(`IPC ${channel}: unknown sender`)
      const parsed = schemas[channel].safeParse(payload)
      if (!parsed.success) throw new Error(`IPC ${channel}: invalid payload`)
      return (handlers[channel] as Handler<typeof channel>)({ w, core }, parsed.data as never)
    })
  }
}
