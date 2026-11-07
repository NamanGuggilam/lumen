/**
 * Drive the built app over the raw DevTools protocol instead of Playwright's Electron launcher.
 * Playwright marks the browser as automated (navigator.webdriver = true), and Google answers that
 * with its /sorry bot page, so real-Google tests launch Electron with --remote-debugging-port and
 * talk CDP directly: no automation flags, real input events.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port
      s.close(() => resolve(port))
    })
  })
}

export interface Target {
  type: string
  url: string
  webSocketDebuggerUrl: string
}

export interface Page {
  send: (method: string, params?: Record<string, unknown>) => Promise<{ result?: any; error?: { message: string } }>
  ev: <T = unknown>(expr: string) => Promise<T>
  on: (l: (msg: { method?: string; params?: any }) => void) => void
  close: () => void
}

export class CdpApp {
  private constructor(
    readonly proc: ChildProcess,
    readonly port: number,
  ) {}

  /** `executable`: launch a packaged app (…/Lumen.app/Contents/MacOS/Lumen) instead of the dev build. */
  static async launch(env: Record<string, string> = {}, executable?: string): Promise<CdpApp> {
    const port = await freePort()
    const proc = spawn(executable ?? String(electronPath), executable ? [`--remote-debugging-port=${port}`] : ['.', `--remote-debugging-port=${port}`], {
      env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-cdp-')), ...env },
      stdio: 'ignore',
    })
    const app = new CdpApp(proc, port)
    for (let i = 0; i < 100; i++) {
      try {
        if ((await app.targets()).some((t) => t.url.endsWith('/chrome.html'))) return app
      } catch {
        /* not up yet */
      }
      await sleep(200)
    }
    proc.kill()
    throw new Error('app did not start')
  }

  async targets(): Promise<Target[]> {
    return (await fetch(`http://127.0.0.1:${this.port}/json/list`)).json() as Promise<Target[]>
  }

  async attach(match: (url: string) => boolean): Promise<Page> {
    const t = (await this.targets()).find((x) => x.type === 'page' && match(x.url))
    if (!t) throw new Error('no matching page target')
    const ws = new WebSocket(t.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      ws.onopen = resolve
      ws.onerror = reject
    })
    let id = 0
    const pending = new Map<number, (d: any) => void>()
    const listeners: ((d: any) => void)[] = []
    ws.onmessage = (m) => {
      const d = JSON.parse(String(m.data))
      if (d.id && pending.has(d.id)) {
        pending.get(d.id)!(d)
        pending.delete(d.id)
      } else listeners.forEach((l) => l(d))
    }
    const send: Page['send'] = (method, params = {}) =>
      new Promise((r) => {
        const i = ++id
        pending.set(i, r)
        ws.send(JSON.stringify({ id: i, method, params }))
      })
    const ev = async <T>(expr: string): Promise<T> => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed')
      return r.result?.result?.value as T
    }
    return { send, ev, on: (l) => listeners.push(l), close: () => ws.close() }
  }

  /** The browser UI renderer (has window.browserAPI): used for state and settings, like the real UI does. */
  ui(): Promise<Page> {
    return this.attach((u) => u.endsWith('/chrome.html'))
  }

  close(): void {
    this.proc.kill()
  }
}

/** A real mouse click (CDP input goes through the browser's input pipeline, like a user's click). */
export async function click(p: Page, x: number, y: number, opts: { button?: 'left' | 'middle'; modifiers?: number } = {}): Promise<void> {
  const base = { x, y, button: opts.button ?? 'left', clickCount: 1, modifiers: opts.modifiers ?? 0 }
  await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base })
  await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base })
}
