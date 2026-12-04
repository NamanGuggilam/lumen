import { randomUUID } from 'node:crypto'
import {
  AUTO_ALLOW,
  PromptQueue,
  checkAllowed,
  decisionsToStore,
  isPersistentPartition,
  kindsFor,
  originOf,
  resolveRequest,
  type Lookup,
  type PermissionDecision,
  type PermissionPromptPayload,
  type PromptKind,
  type QueuedPrompt,
  type ScreenSource,
} from '../../shared/permissions'
import type { PermissionStore } from './permissions'

export interface PromptAnswer {
  decision: PermissionDecision
  remember: boolean
  sourceId?: string
}

/** A prompt waiting for the user. `settle(null)` = dismissed (navigated away / closed): deny. */
export interface PendingPrompt extends QueuedPrompt {
  origin: string
  kinds: PromptKind[]
  canRemember: boolean
  sources?: ScreenSource[]
  /** Opened by the user from a menu, not asked by the site: the answer is always saved. */
  manual?: boolean
  settle(answer: PromptAnswer | null): void
}

/** What the window must provide (implemented by WindowPermissions). */
export interface PromptHost {
  ownsContents(wcId: number): boolean
  enqueue(p: PendingPrompt): void
  dropContents(wcId: number): void
}

export interface WatchableContents {
  id: number
  getURL(): string
  on(event: 'did-start-navigation', cb: (e: { isMainFrame: boolean; isSameDocument: boolean }) => void): unknown
  once(event: 'destroyed', cb: () => void): unknown
}

export interface RequestContext {
  partition: string
  wc: WatchableContents
  permission: string
  requestingUrl: string
  mediaTypes?: readonly string[]
}

export interface DisplayContext {
  partition: string
  wc: WatchableContents
  securityOrigin: string
  /** Screens and windows the user may share. */
  sources: () => Promise<(ScreenSource & { native: unknown })[]>
}

/**
 * Decides every permission request. Nothing is granted unless the user answered Allow or the exact
 * origin + permission is remembered as Allow. Private (non-persist:) partitions never read or write
 * remembered decisions.
 */
export class PermissionManager {
  private readonly watched = new WeakSet<object>()

  constructor(
    private readonly store: PermissionStore,
    private readonly findHost: (wcId: number) => PromptHost | null,
  ) {}

  private lookupFor(partition: string): Lookup {
    return isPersistentPartition(partition) ? (o, k) => this.store.get(o, k) : () => undefined
  }

  /** setPermissionCheckHandler: agrees with remembered decisions, never prompts. */
  check(partition: string, permission: string, origin: string | null, mediaType?: 'video' | 'audio' | 'unknown'): boolean {
    return checkAllowed(permission, origin, this.lookupFor(partition), mediaType)
  }

  /** setPermissionRequestHandler. */
  request(ctx: RequestContext, callback: (granted: boolean) => void): void {
    if (AUTO_ALLOW.has(ctx.permission)) return callback(true)
    // Screen sharing is gated by the picker (setDisplayMediaRequestHandler), never decided here.
    if (ctx.permission === 'display-capture') return callback(true)
    const kinds = kindsFor(ctx.permission, ctx.mediaTypes)
    const origin = originOf(ctx.wc.getURL()) ?? originOf(ctx.requestingUrl)
    if (!kinds || !origin) return callback(false)
    const verdict = resolveRequest(origin, kinds, this.lookupFor(ctx.partition))
    if (verdict !== 'ask') return callback(verdict === 'allow')
    this.ask(ctx.partition, ctx.wc, origin, kinds, undefined, (a) => callback(a?.decision === 'allow'))
  }

  /**
   * The user opened a site's permissions themselves (the right panel's menu): the same card, and Allow or Block is
   * saved for the site. False when there is nothing to ask (not a web page, or a private session).
   */
  askSite(partition: string, wc: WatchableContents, kinds: PromptKind[]): boolean {
    const origin = originOf(wc.getURL())
    if (!origin || !isPersistentPartition(partition)) return false
    this.ask(partition, wc, origin, kinds, undefined, () => {}, true)
    return true
  }

  /** setDisplayMediaRequestHandler: the user picks a screen or window inside the prompt. */
  async displayMedia(ctx: DisplayContext, callback: (source: unknown | null) => void): Promise<void> {
    const origin = originOf(ctx.securityOrigin)
    const host = this.findHost(ctx.wc.id)
    if (!origin || !host) return callback(null)
    let sources: (ScreenSource & { native: unknown })[]
    try {
      sources = await ctx.sources()
    } catch {
      return callback(null)
    }
    if (sources.length === 0) return callback(null)
    this.ask(
      ctx.partition,
      ctx.wc,
      origin,
      ['display-capture'],
      sources.map(({ native: _n, ...s }) => s),
      (a) => callback(a && a.decision === 'allow' ? (sources.find((s) => s.id === a.sourceId)?.native ?? null) : null),
    )
  }

  private ask(
    partition: string,
    wc: WatchableContents,
    origin: string,
    kinds: PromptKind[],
    sources: ScreenSource[] | undefined,
    done: (a: PromptAnswer | null) => void,
    manual = false,
  ): void {
    const host = this.findHost(wc.id)
    // Not a tab or right-panel page of ours (Peek, internal page): no one to ask, so deny.
    if (!host || !host.ownsContents(wc.id)) return done(null)
    this.watch(wc, host)
    const persistent = isPersistentPartition(partition)
    let settled = false
    host.enqueue({
      id: randomUUID(),
      group: wc.id,
      origin,
      kinds,
      sources,
      manual,
      canRemember: persistent && kinds.every((k) => k !== 'display-capture'),
      settle: (answer) => {
        if (settled) return
        settled = true
        if (answer && persistent) {
          for (const d of decisionsToStore(kinds, answer.decision, answer.remember)) this.store.set(origin, d.kind, d.decision)
        }
        done(answer)
      },
    })
  }

  /** A pending prompt dies with its page: navigation or close denies it. */
  private watch(wc: WatchableContents, host: PromptHost): void {
    if (this.watched.has(wc)) return
    this.watched.add(wc)
    wc.on('did-start-navigation', (e) => {
      if (e.isMainFrame && !e.isSameDocument) host.dropContents(wc.id)
    })
    wc.once('destroyed', () => host.dropContents(wc.id))
  }
}

export { PromptQueue }
export type { PermissionPromptPayload }
