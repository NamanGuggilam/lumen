/**
 * Pure Favorites store: per-profile ordered lists with a persistence port (SQLite in the app, an array in tests).
 * Tab bookkeeping (which tab belongs to a favorite) lives in BrowserModel (`Tab.favoriteId`).
 */
import { isFavoritableUrl, MAX_FAVORITES, sameFavoritePage, type Favorite } from '../../shared/favorites'
import { ModelError } from './errors'

export interface FavoritesRepo {
  all(): Favorite[]
  upsert(f: Favorite): void
  delete(id: string): void
}

export class FavoritesStore {
  private readonly map = new Map<string, Favorite>()
  private listeners = new Set<() => void>()

  constructor(
    private readonly repo: FavoritesRepo,
    private readonly newId: () => string,
  ) {
    for (const f of repo.all()) this.map.set(f.id, f)
  }

  onChange(l: () => void): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  private emit() {
    for (const l of [...this.listeners]) l()
  }

  get(id: string): Favorite | undefined {
    const f = this.map.get(id)
    return f ? { ...f } : undefined
  }

  /** A profile's favorites in order (copies). */
  list(profileId: string): Favorite[] {
    return [...this.map.values()]
      .filter((f) => f.profileId === profileId)
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
      .map((f) => ({ ...f }))
  }

  all(): Favorite[] {
    return [...this.map.values()].map((f) => ({ ...f }))
  }

  /** The profile's favorite with this home page, if any. */
  findByUrl(profileId: string, url: string): Favorite | undefined {
    return this.list(profileId).find((f) => sameFavoritePage(f.url, url))
  }

  /** Add (at `index`, default the end). The same page is never added twice: the existing favorite is returned. */
  add(profileId: string, input: { url: string; title?: string; faviconUrl?: string }, index?: number): Favorite {
    if (!isFavoritableUrl(input.url)) throw new ModelError('invalid_argument', 'Only web pages can be favorites')
    const existing = this.findByUrl(profileId, input.url)
    if (existing) return existing
    const list = this.list(profileId)
    if (list.length >= MAX_FAVORITES) throw new ModelError('invalid_argument', `At most ${MAX_FAVORITES} favorites`)
    const f: Favorite = { id: this.newId(), profileId, url: input.url, title: input.title?.trim() || input.url, order: list.length }
    if (input.faviconUrl) f.faviconUrl = input.faviconUrl
    this.map.set(f.id, f)
    this.place(f, index ?? list.length)
    this.emit()
    return { ...this.map.get(f.id)! }
  }

  /** Remove; returns the removed favorite (undefined when unknown). */
  remove(id: string): Favorite | undefined {
    const f = this.map.get(id)
    if (!f) return undefined
    this.map.delete(id)
    this.repo.delete(id)
    this.write(this.list(f.profileId).map((x) => x.id))
    this.emit()
    return { ...f }
  }

  /** Move to `index` (final position, clamped) within its profile's list. */
  move(id: string, index: number): void {
    const f = this.map.get(id)
    if (!f) throw new ModelError('invalid_argument', `Unknown favorite: ${id}`)
    this.place(f, index)
    this.emit()
  }

  /** Refresh title / favicon (from the tab, while it sits at home). No-op when nothing changed. */
  updateMeta(id: string, patch: { title?: string; faviconUrl?: string }): void {
    const f = this.map.get(id)
    if (!f) return
    let changed = false
    if (patch.title && patch.title !== f.title) {
      f.title = patch.title
      changed = true
    }
    if (patch.faviconUrl && patch.faviconUrl !== f.faviconUrl) {
      f.faviconUrl = patch.faviconUrl
      changed = true
    }
    if (!changed) return
    this.repo.upsert(f)
    this.emit()
  }

  /** Put `f` at `index` among its profile's favorites and persist dense orders. */
  private place(f: Favorite, index: number) {
    const ids = this.list(f.profileId)
      .map((x) => x.id)
      .filter((x) => x !== f.id)
    ids.splice(Math.max(0, Math.min(Math.floor(index), ids.length)), 0, f.id)
    this.write(ids, true)
  }

  /** Assign orders 0..n-1 in the given id order; only rows whose order changed (or all when `force`) are written. */
  private write(ids: string[], force = false) {
    ids.forEach((id, i) => {
      const live = this.map.get(id)
      if (!live) return
      if (live.order === i && !force) return
      live.order = i
      this.repo.upsert(live)
    })
  }
}
