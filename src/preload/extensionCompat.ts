/**
 * Extension-context-only preload (Phase 7b). Registered on profile sessions for extension pages and extension
 * service workers; on any other page it returns immediately and exposes NOTHING.
 *
 * It is registered twice around electron-chrome-extensions' own preload (same file, two ids):
 *  - phase "pre" (chrome not yet frozen): chrome.windows/tabs constants (so top-level worker code like 1Password's
 *    `chrome.windows.WINDOW_ID_NONE` works), chrome.identity, chrome.sidePanel, chrome.fontSettings;
 *  - phase "post" (library has frozen `chrome`): chrome.webRequest events (the library only ships a broken
 *    onHeadersReceived), and native-messaging error reporting on chrome.runtime.
 * Self-contained: only `electron` and dependency-free shared modules (bundled in, never required).
 */
import { contextBridge, ipcRenderer } from 'electron'
import { WR_EVENT, filterMatches, type WrFilter } from '../shared/extensionCompat'

// Frames expose `location` here; a service-worker preload has its own isolated world, so ask the worker's main world.
const loc = (globalThis as { location?: Location }).location
const isWorker = (process as unknown as { type?: string }).type === 'service-worker'
function workerExtensionId(): string | undefined {
  try {
    return contextBridge.executeInMainWorld({
      func: () => {
        const l = (globalThis as { location?: Location }).location
        return l?.protocol === 'chrome-extension:' ? l.host : undefined
      },
    }) as string | undefined
  } catch {
    return undefined
  }
}
const extensionId: string | undefined = isWorker ? workerExtensionId() : loc?.protocol === 'chrome-extension:' ? loc.host : undefined
const isExtensionContext = !!extensionId

interface Listener {
  id: number
  filter: WrFilter
  blocking: boolean
  extra: string[]
  cb: (...a: unknown[]) => unknown
}

// One table per context (the preload runs once per page / worker, per phase).
const listeners = new Map<string, Listener[]>()
let hooked = false

function installBridge(extId: string, phase: string): Record<string, unknown> {
  const call = async (fn: string, ...args: unknown[]) => {
    try {
      return await ipcRenderer.invoke('crx-msg', extId, fn, ...args)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  const sync = (name: string) =>
    void call('lumenWR.set', name, (listeners.get(name) ?? []).map((l) => ({ filter: l.filter, blocking: l.blocking, extra: l.extra })))
  if (phase === 'post' && !hooked) {
    hooked = true
    ipcRenderer.send('crx-add-listener', extId, WR_EVENT)
    void call('lumenWR.reset')
    ipcRenderer.on(`crx-${WR_EVENT}`, async (_e, reqId: string, name: string, details: { url: string; type: string; tabId: number }, reply: boolean) => {
      const results: unknown[] = []
      for (const l of [...(listeners.get(name) ?? [])]) {
        if (!filterMatches(l.filter, details)) continue
        try {
          if (l.blocking && reply) {
            if (l.extra.includes('asyncBlocking')) {
              results.push(await new Promise((res) => void l.cb(details, (r: unknown) => res(r))))
            } else results.push(await l.cb(details))
          } else void l.cb(details)
        } catch (err) {
          console.error(`webRequest.${name} listener threw`, err)
        }
      }
      if (reply) void call('lumenWR.reply', reqId, results)
    })
  }
  return {
    extId,
    call,
    wrAdd(name: string, id: number, cb: (...a: unknown[]) => unknown, filter: WrFilter, extra: string[]) {
      const arr = listeners.get(name) ?? []
      arr.push({ id, filter, blocking: extra.includes('blocking') || extra.includes('asyncBlocking'), extra, cb })
      listeners.set(name, arr)
      sync(name)
    },
    wrRemove(name: string, id: number) {
      listeners.set(name, (listeners.get(name) ?? []).filter((l) => l.id !== id))
      sync(name)
    },
  }
}

/** Runs in the page's main world (serialised by contextBridge): must not reference anything outside itself. */
function mainWorld(): void {
  const g0 = globalThis as any
  const key = Object.isFrozen(g0.chrome) ? 'lumenCompatPost' : 'lumenCompatPre'
  const bridge = g0[key]
  try {
    delete g0[key]
  } catch {
    /* exposed properties may be non-configurable */
  }
  const phase: string = bridge.phase
  const extId: string = bridge.extId
  const g = globalThis as any
  const c = g.chrome
  if (!c) return
  const call = async (fn: string, ...args: unknown[]) => {
    const r = await bridge.call(fn, ...args)
    if (r && r.ok === false) throw new Error(r.error)
    return r && 'value' in r ? r.value : r
  }
  /** Chrome style: callback with chrome.runtime.lastError, or a promise when there is no callback. */
  const settle = (p: Promise<any>, cb?: (...a: any[]) => void): any => {
    if (typeof cb !== 'function') return p
    p.then(
      (v) => cb(v),
      (e) => {
        try {
          Object.defineProperty(c.runtime, 'lastError', { value: { message: String(e?.message ?? e) }, configurable: true })
        } catch {
          /* runtime frozen */
        }
        try {
          cb()
        } finally {
          try {
            delete c.runtime.lastError
          } catch {
            /* ignore */
          }
        }
      },
    )
    return undefined
  }
  const define = (name: string, value: unknown) => {
    if (!Object.isExtensible(c) || name in c) return
    Object.defineProperty(c, name, { value, enumerable: true, configurable: true })
  }
  const evt = () => ({ addListener() {}, removeListener() {}, hasListener: () => false, hasListeners: () => false })
  const manifest = (() => {
    try {
      return c.runtime?.getManifest?.() ?? {}
    } catch {
      return {}
    }
  })()
  const perms: string[] = [...(manifest.permissions ?? [])]

  if (phase === 'pre') {
    // Constants first: workers read them at top level.
    define('windows', { WINDOW_ID_NONE: -1, WINDOW_ID_CURRENT: -2 })
    define('tabs', { TAB_ID_NONE: -1 })
    if (perms.includes('identity')) {
      const url = (path = '') => `https://${extId}.chromiumapp.org/${String(path).replace(/^\//, '')}`
      define('identity', {
        getRedirectURL: url,
        launchWebAuthFlow: (details: unknown, cb?: any) => settle(call('identity.launchWebAuthFlow', details), cb),
        getProfileUserInfo: (...a: any[]) => {
          const cb = a.find((x) => typeof x === 'function')
          return settle(Promise.resolve({ email: '', id: '' }), cb)
        },
        getAuthToken: (...a: any[]) => settle(Promise.reject(new Error('OAuth2 is not supported in Lumen. Use launchWebAuthFlow.')), a.find((x) => typeof x === 'function')),
        removeCachedAuthToken: (_d: unknown, cb?: any) => settle(Promise.resolve(), cb),
        clearAllCachedAuthTokens: (cb?: any) => settle(Promise.resolve(), cb),
        getAccounts: (cb?: any) => settle(Promise.resolve([]), cb),
        onSignInChanged: evt(),
      })
    }
    if (perms.includes('sidePanel')) {
      define('sidePanel', {
        setOptions: (o: unknown, cb?: any) => settle(call('sidePanel.setOptions', o), cb),
        getOptions: (o: unknown, cb?: any) => settle(call('sidePanel.getOptions', o), cb),
        setPanelBehavior: (b: unknown, cb?: any) => settle(call('sidePanel.setPanelBehavior', b), cb),
        getPanelBehavior: (cb?: any) => settle(call('sidePanel.getPanelBehavior'), cb),
        open: (o: unknown, cb?: any) => settle(call('sidePanel.open', o), cb),
      })
    }
    if (perms.includes('fontSettings')) {
      define('fontSettings', {
        getFontList: (cb?: any) => settle(call('fontSettings.getFontList'), cb),
        getFont: (_d: unknown, cb?: any) => settle(Promise.resolve({ fontId: '', levelOfControl: 'not_controllable' }), cb),
        setFont: (_d: unknown, cb?: any) => settle(Promise.resolve(), cb),
        clearFont: (_d: unknown, cb?: any) => settle(Promise.resolve(), cb),
        getDefaultFontSize: (cb?: any) => settle(Promise.resolve({ pixelSize: 16, levelOfControl: 'not_controllable' }), cb),
        getMinimumFontSize: (cb?: any) => settle(Promise.resolve({ pixelSize: 0, levelOfControl: 'not_controllable' }), cb),
        onFontChanged: evt(),
      })
    }
    return
  }

  // ── phase "post" ──
  // Chromium also exposes a separate native `browser` alias (webextension-polyfill, used by 1Password, prefers it).
  // The library only fills `chrome`, so `browser.windows` was undefined -> the worker crashed at startup. Mirror them.
  const mirrorBrowser = () => {
    const b = g.browser
    if (!b || b === c || typeof b !== 'object') return
    for (const k of Object.keys(c)) {
      try {
        Object.defineProperty(b, k, { value: c[k], enumerable: true, configurable: true, writable: true })
      } catch {
        /* non-configurable native property: leave it */
      }
    }
  }
  try {
    if (c.tabs && c.tabs.TAB_ID_NONE === undefined) c.tabs.TAB_ID_NONE = -1
    if (c.windows && c.windows.WINDOW_ID_NONE === undefined) c.windows.WINDOW_ID_NONE = -1
  } catch {
    /* frozen */
  }
  if (perms.includes('webRequest') || perms.includes('webRequestBlocking') || perms.includes('declarativeNetRequest')) {
    const names = ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred']
    let nextId = 1
    const wr = c.webRequest ?? {}
    for (const name of names) {
      const ids = new Map<unknown, number>()
      const ev = {
        addListener(cb: (...a: unknown[]) => unknown, filter?: any, extra?: string[]) {
          if (typeof cb !== 'function') throw new TypeError('Invalid listener')
          if (!filter || !Array.isArray(filter.urls)) throw new TypeError("Error in invocation of webRequest.addListener: missing required property 'urls'")
          if (ids.has(cb)) return
          const id = nextId++
          ids.set(cb, id)
          bridge.wrAdd(name, id, cb, { urls: filter.urls, types: filter.types, tabId: filter.tabId, windowId: filter.windowId }, Array.isArray(extra) ? extra.map(String) : [])
        },
        removeListener(cb: unknown) {
          const id = ids.get(cb)
          if (id === undefined) return
          ids.delete(cb)
          bridge.wrRemove(name, id)
        },
        hasListener: (cb: unknown) => ids.has(cb),
        hasListeners: () => ids.size > 0,
      }
      try {
        Object.defineProperty(wr, name, { value: ev, enumerable: true, configurable: true, writable: true })
      } catch {
        /* ignore */
      }
    }
    try {
      Object.defineProperty(wr, 'handlerBehaviorChanged', { value: (cb?: () => void) => (typeof cb === 'function' ? void cb() : Promise.resolve()), configurable: true, writable: true })
      Object.defineProperty(wr, 'MAX_HANDLER_BEHAVIOR_CHANGED_CALLS_PER_10_MINUTES', { value: 20, configurable: true })
      if (!c.webRequest) Object.defineProperty(c, 'webRequest', { value: wr, enumerable: true, configurable: true })
    } catch {
      /* ignore */
    }
  }

  // Native messaging: a missing / forbidden host must disconnect with runtime.lastError, not fail silently.
  if (perms.includes('nativeMessaging') && c.runtime) {
    const rt = c.runtime
    const origConnect = rt.connectNative?.bind(rt)
    const origSend = rt.sendNativeMessage?.bind(rt)
    const withLastError = (message: string, fn: () => void) => {
      try {
        Object.defineProperty(rt, 'lastError', { value: { message }, configurable: true })
      } catch {
        /* ignore */
      }
      try {
        fn()
      } finally {
        try {
          delete rt.lastError
        } catch {
          /* ignore */
        }
      }
    }
    const check = (app: string) => bridge.call('native.check', app)
    const mk = () => {
      const lis: Array<() => void> = []
      const msgs: Array<(m: unknown) => void> = []
      return {
        name: '',
        onMessage: { addListener: (f: any) => msgs.push(f), removeListener() {}, hasListener: () => false },
        onDisconnect: { addListener: (f: any) => lis.push(f), removeListener() {}, hasListener: () => false },
        postMessage() {},
        disconnect() {},
        _fail(message: string) {
          withLastError(message, () => lis.forEach((f) => f()))
        },
      }
    }
    if (origConnect) {
      rt.connectNative = (app: string) => {
        // Decide up front whether the host can run; the real port is created only when it can.
        const stub = mk()
        let real: any = null
        const queued: unknown[] = []
        const pendingDisc: Array<() => void> = []
        const pendingMsg: Array<(m: unknown) => void> = []
        const port: any = {
          name: app,
          onMessage: { addListener: (f: any) => (real ? real.onMessage.addListener(f) : pendingMsg.push(f)), removeListener: (f: any) => real?.onMessage.removeListener(f), hasListener: () => false },
          onDisconnect: {
            addListener: (f: any) => {
              stub.onDisconnect.addListener(f)
              if (real) real.onDisconnect.addListener(f)
              else pendingDisc.push(f)
            },
            removeListener: (f: any) => real?.onDisconnect.removeListener(f),
            hasListener: () => false,
          },
          postMessage: (m: unknown) => (real ? real.postMessage(m) : queued.push(m)),
          disconnect: () => real?.disconnect(),
        }
        void check(app).then((r: any) => {
          if (r && r.ok === false) return stub._fail(String(r.error))
          real = origConnect(app)
          pendingMsg.forEach((f) => real.onMessage.addListener(f))
          pendingDisc.forEach((f) => real.onDisconnect.addListener(f))
          queued.forEach((m) => real.postMessage(m))
        })
        return port
      }
    }
    if (origSend) {
      rt.sendNativeMessage = (app: string, message: unknown, cb?: any) => {
        const p = check(app).then((r: any) => {
          if (r && r.ok === false) throw new Error(String(r.error))
          return origSend(app, message)
        })
        return settle(p, cb)
      }
    }
  }
  mirrorBrowser()
}

try {
if (isExtensionContext) {
  // Service-worker preloads also run for ordinary sites' service workers: only extension scopes get here.
  {
    const extId = extensionId!
    // "pre" runs before electron-chrome-extensions froze `chrome`; "post" after.
    const ctxIsolated = !!process.contextIsolated
    const frozen = (): boolean => {
      if (!ctxIsolated) return Object.isFrozen((globalThis as any).chrome)
      return contextBridge.executeInMainWorld({ func: () => Object.isFrozen((globalThis as any).chrome) }) as boolean
    }
    const phase = frozen() ? 'post' : 'pre'
    const bridge = installBridge(extId, phase)
    bridge.phase = phase
    if (!ctxIsolated) {
      ;(globalThis as any)[phase === 'post' ? 'lumenCompatPost' : 'lumenCompatPre'] = bridge
      ;(mainWorld as () => void)()
    } else {
      contextBridge.exposeInMainWorld(phase === 'post' ? 'lumenCompatPost' : 'lumenCompatPre', bridge)
      contextBridge.executeInMainWorld({ func: mainWorld })
    }
  }
}
} catch (e) {
  console.error('lumen extensionCompat preload failed', e instanceof Error ? e.stack : e)
}
