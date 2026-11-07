import { app, type Session } from 'electron'
import {
  WEBREQUEST_BUDGET_MS,
  WR_EVENT,
  blockingAllowed,
  chromeResourceType,
  extensionCanSee,
  filterMatches,
  type ExtManifestLike,
  type WrFilter,
} from '../../../shared/extensionCompat'
import { combineResults, toChromeHeaders, withBudget, type BlockingResult } from '../../../shared/webRequestMerge'
import type { RequestHooks } from '../../privacy/requestHooks'

/** The slice of the library's private context we use (router + tab store). */
export interface CrxContext {
  router: {
    handle(name: string, cb: (e: CrxEvent, ...a: any[]) => unknown, opts?: { permission?: string; extensionContext?: boolean }): void
    sendEvent(extId: string | undefined, name: string, ...args: unknown[]): void
  }
  store: { tabs: Set<Electron.WebContents> }
  session: Session
}
export interface CrxEvent {
  type: 'frame' | 'service-worker'
  sender: any
  extension?: Electron.Extension
}

interface Entry {
  filter: WrFilter
  blocking: boolean
  extra: string[]
}
type Table = Map<string, Entry[]> // event -> listeners

const EVENTS = ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred']

export interface BridgeOptions {
  budgetMs?: number
}

/**
 * Forwards Electron's session.webRequest events to extension listeners (Electron allows one listener per event and
 * Lumen owns them, which silences chrome.webRequest). Lumen's listeners call these hooks first; the observation-only
 * events (onSendHeaders, onResponseStarted, onBeforeRedirect, onCompleted, onErrorOccurred) are registered here on demand.
 */
export class WebRequestBridge implements RequestHooks {
  /** extId -> ctxKey -> table. */
  private readonly tables = new Map<string, Map<string, Table>>()
  private readonly pending = new Map<string, { expected: Set<string>; results: Map<string, unknown[]>; done: () => void }>()
  private readonly installed = new Set<string>()
  private readonly budget: number
  private seq = 0

  constructor(
    private readonly ctx: CrxContext,
    opts: BridgeOptions = {},
  ) {
    this.budget = opts.budgetMs ?? WEBREQUEST_BUDGET_MS
    const key = (e: CrxEvent) => (e.type === 'service-worker' ? 'sw' : `wc${e.sender?.id}`)
    const h = ctx.router.handle.bind(ctx.router)
    h('lumenWR.reset', (e) => {
      this.tableFor(e)?.clear()
      return { ok: true }
    })
    h('lumenWR.set', (e, name: unknown, entries: unknown) => {
      const t = this.tableFor(e)
      if (!t || typeof name !== 'string' || !EVENTS.includes(name) || !Array.isArray(entries)) return { ok: false, error: 'bad request' }
      const clean: Entry[] = []
      for (const x of entries.slice(0, 200) as Entry[]) {
        const f = x?.filter
        if (!f || !Array.isArray(f.urls) || !f.urls.every((u) => typeof u === 'string')) continue
        clean.push({
          filter: { urls: f.urls.slice(0, 200), types: Array.isArray(f.types) ? f.types.map(String) : undefined, tabId: typeof f.tabId === 'number' ? f.tabId : undefined, windowId: typeof f.windowId === 'number' ? f.windowId : undefined },
          blocking: !!x.blocking,
          extra: Array.isArray(x.extra) ? x.extra.map(String) : [],
        })
      }
      if (clean.length) t.set(name, clean)
      else t.delete(name)
      this.ensureObserver(name)
      return { ok: true }
    })
    h('lumenWR.reply', (e, reqId: unknown, results: unknown) => {
      const p = typeof reqId === 'string' ? this.pending.get(reqId) : undefined
      const id = e.extension?.id
      if (!p || !id) return { ok: true }
      const k = `${id}|${key(e)}`
      if (p.expected.has(k) && !p.results.has(k)) {
        p.results.set(k, Array.isArray(results) ? results : [])
        if (p.results.size >= p.expected.size) p.done()
      }
      return { ok: true }
    })
    app.on('login', this.onLogin)
  }

  dispose(): void {
    app.off('login', this.onLogin)
  }

  private tableFor(e: CrxEvent): Table | null {
    const id = e.extension?.id
    if (!id) return null
    const k = e.type === 'service-worker' ? 'sw' : `wc${e.sender?.id}`
    let per = this.tables.get(id)
    if (!per) this.tables.set(id, (per = new Map()))
    let t = per.get(k)
    if (!t) {
      per.set(k, (t = new Map()))
      if (e.type === 'frame' && e.sender?.once) e.sender.once('destroyed', () => per!.delete(k))
    }
    return t
  }

  // ── registration queries ───────────────────────────────────────────────

  private manifestOf(extId: string): ExtManifestLike | null {
    const exts = (this.ctx.session as unknown as { extensions?: Session }).extensions ?? this.ctx.session
    const ext = (exts as unknown as { getExtension(id: string): Electron.Extension | null }).getExtension(extId)
    return (ext?.manifest as ExtManifestLike) ?? null
  }

  private tabIdOf(wc: Electron.WebContents | undefined): number {
    try {
      return wc && !wc.isDestroyed() && this.ctx.store.tabs.has(wc) ? wc.id : -1
    } catch {
      return -1
    }
  }

  private chromeDetails(d: any, extra: Record<string, unknown> = {}): Record<string, any> {
    const type = chromeResourceType(d.resourceType ?? 'other')
    let frameId = 0
    let parentFrameId = -1
    try {
      if (type !== 'main_frame' && d.frame) {
        frameId = d.frame.parent ? d.frame.frameTreeNodeId : 0
        parentFrameId = d.frame.parent ? (d.frame.parent.parent ? d.frame.parent.frameTreeNodeId : 0) : -1
        if (!d.frame.parent) parentFrameId = -1
      }
    } catch {
      /* frame gone */
    }
    return {
      requestId: String(d.id),
      url: d.url,
      method: d.method,
      frameId,
      parentFrameId,
      tabId: this.tabIdOf(d.webContents),
      type,
      timeStamp: d.timestamp ? d.timestamp * 1000 : Date.now(),
      ...(d.initiatorOrigin ? { initiator: d.initiatorOrigin } : {}),
      ...extra,
    }
  }

  /** Extensions (with their blocking-listening contexts) interested in this request/event. */
  private interested(event: string, cd: { url: string; type: string; tabId: number }) {
    const out: { extId: string; blockingCtx: string[]; any: boolean }[] = []
    for (const [extId, per] of this.tables) {
      let any = false
      const blockingCtx: string[] = []
      let m: ExtManifestLike | null = null
      for (const [k, t] of per) {
        const entries = t.get(event)
        if (!entries) continue
        m ??= this.manifestOf(extId)
        if (!m || !extensionCanSee(m, cd.url)) break
        for (const en of entries) {
          if (!filterMatches(en.filter, cd)) continue
          any = true
          if (en.blocking && blockingAllowed(m, event)) {
            blockingCtx.push(`${extId}|${k}`)
            break
          }
        }
      }
      if (any) out.push({ extId, blockingCtx, any })
    }
    return out
  }

  // ── dispatch ───────────────────────────────────────────────────────────

  private dispatch(event: string, cd: Record<string, any>): Promise<BlockingResult[]> | null {
    const hits = this.interested(event, cd as never)
    if (!hits.length) return null
    const expected = new Set(hits.flatMap((h) => h.blockingCtx))
    const reqId = `${++this.seq}`
    let done!: () => void
    const finished = new Promise<void>((r) => (done = r))
    if (expected.size) this.pending.set(reqId, { expected, results: new Map(), done })
    for (const h of hits) {
      try {
        this.ctx.router.sendEvent(h.extId, WR_EVENT, reqId, event, cd, h.blockingCtx.length > 0)
      } catch {
        /* extension gone */
      }
    }
    if (!expected.size) return null
    return withBudget(finished, this.budget, undefined).then(() => {
      const p = this.pending.get(reqId)
      this.pending.delete(reqId)
      const all: BlockingResult[] = []
      // Order extensions by id for stable precedence.
      for (const k of [...(p?.results.keys() ?? [])].sort()) for (const r of p!.results.get(k)!) if (r && typeof r === 'object') all.push(r as BlockingResult)
      return all
    })
  }

  beforeRequest(d: Electron.OnBeforeRequestListenerDetails): Promise<BlockingResult> | null {
    const cd = this.chromeDetails(d, { ...(d.uploadData?.length ? { requestBody: { raw: [] } } : {}) })
    const p = this.dispatch('onBeforeRequest', cd)
    return p && p.then((r) => combineResults(r, {}))
  }

  beforeSendHeaders(d: Electron.OnBeforeSendHeadersListenerDetails): Promise<BlockingResult> | null {
    const original = toChromeHeaders(d.requestHeaders)
    const p = this.dispatch('onBeforeSendHeaders', this.chromeDetails(d, { requestHeaders: original }))
    return p && p.then((r) => combineResults(r, { requestHeaders: original }))
  }

  headersReceived(d: Electron.OnHeadersReceivedListenerDetails): Promise<BlockingResult> | null {
    const original = toChromeHeaders(d.responseHeaders)
    const p = this.dispatch('onHeadersReceived', this.chromeDetails(d, { responseHeaders: original, statusCode: d.statusCode, statusLine: d.statusLine }))
    return p && p.then((r) => combineResults(r, { responseHeaders: original }))
  }

  // ── observation-only events: Electron listeners owned here, installed on first use ──

  private ensureObserver(event: string): void {
    if (this.installed.has(event)) return
    const wr = this.ctx.session.webRequest
    const obs = (name: string, extra: (d: any) => Record<string, unknown>) => (d: any) => {
      void this.dispatch(name, this.chromeDetails(d, extra(d)))
    }
    switch (event) {
      case 'onSendHeaders':
        wr.onSendHeaders({ urls: ['<all_urls>'] }, obs(event, (d) => ({ requestHeaders: toChromeHeaders(d.requestHeaders) })))
        break
      case 'onResponseStarted':
        wr.onResponseStarted({ urls: ['<all_urls>'] }, obs(event, (d) => ({ responseHeaders: toChromeHeaders(d.responseHeaders), statusCode: d.statusCode, statusLine: d.statusLine, fromCache: d.fromCache, ip: d.ip })))
        break
      case 'onBeforeRedirect':
        wr.onBeforeRedirect({ urls: ['<all_urls>'] }, obs(event, (d) => ({ redirectUrl: d.redirectURL, statusCode: d.statusCode, fromCache: d.fromCache, ip: d.ip, responseHeaders: toChromeHeaders(d.responseHeaders) })))
        break
      case 'onCompleted':
        wr.onCompleted({ urls: ['<all_urls>'] }, obs(event, (d) => ({ responseHeaders: toChromeHeaders(d.responseHeaders), statusCode: d.statusCode, statusLine: d.statusLine, fromCache: d.fromCache, ip: d.ip })))
        break
      case 'onErrorOccurred':
        wr.onErrorOccurred({ urls: ['<all_urls>'] }, obs(event, (d) => ({ error: d.error, fromCache: d.fromCache })))
        break
      default:
        return // the three blocking-capable events are driven by Lumen's own listeners; auth uses app 'login'
    }
    this.installed.add(event)
  }

  // ── onAuthRequired (Electron: app 'login') ─────────────────────────────

  private readonly onLogin = (
    event: Electron.Event,
    wc: Electron.WebContents | null,
    details: Electron.AuthenticationResponseDetails,
    authInfo: Electron.AuthInfo,
    callback: (username?: string, password?: string) => void,
  ): void => {
    if (wc && wc.session !== this.ctx.session) return
    if (!wc && !this.tables.size) return
    const cd = {
      requestId: `auth${++this.seq}`,
      url: details.url,
      method: 'GET',
      frameId: 0,
      parentFrameId: -1,
      tabId: this.tabIdOf(wc ?? undefined),
      type: 'main_frame',
      timeStamp: Date.now(),
      scheme: authInfo.scheme,
      realm: authInfo.realm,
      challenger: { host: authInfo.host, port: authInfo.port },
      isProxy: authInfo.isProxy,
    }
    const hits = this.interested('onAuthRequired', cd)
    if (!hits.length) return
    const expected = new Set(hits.flatMap((h) => h.blockingCtx))
    const reqId = `${++this.seq}`
    let done!: () => void
    const finished = new Promise<void>((r) => (done = r))
    if (expected.size) {
      event.preventDefault() // we answer; no extension credentials = cancel, like Chrome without a handler
      this.pending.set(reqId, { expected, results: new Map(), done })
    }
    for (const h of hits) this.ctx.router.sendEvent(h.extId, WR_EVENT, reqId, 'onAuthRequired', cd, h.blockingCtx.length > 0)
    if (!expected.size) return
    void withBudget(finished, this.budget, undefined).then(() => {
      const p = this.pending.get(reqId)
      this.pending.delete(reqId)
      const all = [...(p?.results.values() ?? [])].flat().filter((r): r is BlockingResult => !!r && typeof r === 'object')
      const r = combineResults(all, {})
      if (r.authCredentials && !r.cancel) callback(r.authCredentials.username, r.authCredentials.password)
      else callback()
    })
  }
}
