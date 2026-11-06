import { clipboard, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { COMMAND_IDS } from '../shared/commands'
import type { InvokeChannel, InvokeMap } from '../shared/ipc'
import type { BrowserWindowController } from './browserWindow'

const tabRef = z.object({ tabId: z.string().optional() }).optional()

/** Payload validators, one per channel. Main never trusts renderer input. */
const schemas: { [C in InvokeChannel]: z.ZodType } = {
  'state:get': z.undefined(),
  'layout:setContentRect': z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  'layout:setSidebar': z.object({ width: z.number().finite().optional(), collapsed: z.boolean().optional() }),
  'tab:navigate': z.object({ tabId: z.string().optional(), input: z.string().max(32_768) }),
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

type Handler<C extends InvokeChannel> = (
  w: BrowserWindowController,
  payload: InvokeMap[C][0],
) => InvokeMap[C][1] | Promise<InvokeMap[C][1]>

const handlers: { [C in InvokeChannel]: Handler<C> } = {
  'state:get': (w) => w.snapshot(),
  'layout:setContentRect': () => {}, // reserved for split view (Phase 4); main computes single-pane layout itself
  'layout:setSidebar': (w, p) => w.setSidebar(p),
  'tab:navigate': (w, p) => w.navigate(p.input),
  'tab:back': (w) => w.tab?.back(),
  'tab:forward': (w) => w.tab?.forward(),
  'tab:reload': (w) => w.tab?.reload(),
  'tab:stop': (w) => w.tab?.stop(),
  'overlay:close': (w) => w.closeOverlay(),
  'overlay:painted': (w, p) => w.overlayPainted(p.seq),
  'command:run': (w, p) => w.run(p.id),
  'clipboard:writeText': (_w, p) => clipboard.writeText(p.text),
  'window:control': (w, p) => w.windowControl(p.action),
}

export function registerIpc(findWindow: (sender: Electron.WebContents) => BrowserWindowController | null): void {
  for (const channel of Object.keys(handlers) as InvokeChannel[]) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, payload: unknown) => {
      const w = findWindow(event.sender)
      if (!w || !w.isUiSender(event.sender)) throw new Error(`IPC ${channel}: unknown sender`)
      const parsed = schemas[channel].safeParse(payload)
      if (!parsed.success) throw new Error(`IPC ${channel}: invalid payload`)
      return (handlers[channel] as Handler<typeof channel>)(w, parsed.data as never)
    })
  }
}
