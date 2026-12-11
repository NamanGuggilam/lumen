/**
 * Scenes: a saved arrangement of a Space (its tabs, which one you were on, how far each was scrolled, the split
 * view, the open right-panel site) that can be opened again in one go. Pure helpers; main stores the list in kv.
 */
export interface SceneTab {
  url: string
  title: string
  /** How far down the page was scrolled, in CSS px (only known for tabs that were loaded). */
  scrollY?: number
}
export interface Scene {
  id: string
  name: string
  createdAt: number
  tabs: SceneTab[]
  /** Index in `tabs` of the tab you were on. */
  active?: number
  /** Indexes in `tabs` of the split view's panes, left to right. */
  split?: number[]
  /** The right-panel site that was open. */
  panelId?: string
}

export const SCENES_KEY = 'scenes'
export const MAX_SCENES = 50
export const MAX_SCENE_TABS = 100
export const MAX_SCENE_NAME = 60

/** "scene Physics" typed in the command bar: the name to save under, or null. */
export function sceneNameFromQuery(query: string): string | null {
  const m = /^\s*scene\s+(\S.*)$/i.exec(query)
  const name = m?.[1]?.trim().slice(0, MAX_SCENE_NAME)
  return name ? name : null
}

const isIndex = (v: unknown, n: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < n

/** Stored scenes, with anything malformed dropped. */
export function sanitizeScenes(raw: unknown): Scene[] {
  if (!Array.isArray(raw)) return []
  const out: Scene[] = []
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.name !== 'string' || !Array.isArray(r.tabs)) continue
    const tabs: SceneTab[] = []
    for (const t of r.tabs as Record<string, unknown>[]) {
      if (!t || typeof t.url !== 'string' || !/^https?:\/\//i.test(t.url)) continue
      tabs.push({ url: t.url, title: typeof t.title === 'string' ? t.title : t.url, ...(typeof t.scrollY === 'number' && t.scrollY > 0 ? { scrollY: Math.round(t.scrollY) } : {}) })
    }
    if (!tabs.length || tabs.length !== r.tabs.length) continue // indexes below must still line up
    const split = Array.isArray(r.split) && r.split.length >= 2 && r.split.every((i) => isIndex(i, tabs.length)) ? (r.split as number[]) : undefined
    out.push({
      id: r.id,
      name: r.name.slice(0, MAX_SCENE_NAME),
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
      tabs,
      ...(isIndex(r.active, tabs.length) ? { active: r.active } : {}),
      ...(split ? { split } : {}),
      ...(typeof r.panelId === 'string' ? { panelId: r.panelId } : {}),
    })
  }
  return out.slice(0, MAX_SCENES)
}

export interface SceneSourceTab {
  id: string
  url: string
  title: string
  scrollY?: number
}

/**
 * Build a scene from a Space's tabs (in the order they are shown). Only web pages are kept; the indexes of the
 * active tab and the split panes follow what was kept.
 */
export function makeScene(input: { id: string; name: string; now: number; tabs: readonly SceneSourceTab[]; activeId?: string | null; splitIds?: readonly string[]; panelId?: string | null }): Scene | null {
  const kept = input.tabs.filter((t) => /^https?:\/\//i.test(t.url)).slice(0, MAX_SCENE_TABS)
  if (!kept.length) return null
  const at = (id: string | null | undefined) => (id ? kept.findIndex((t) => t.id === id) : -1)
  const active = at(input.activeId)
  const split = (input.splitIds ?? []).map(at)
  return {
    id: input.id,
    name: input.name.trim().slice(0, MAX_SCENE_NAME) || 'Scene',
    createdAt: input.now,
    tabs: kept.map((t) => ({ url: t.url, title: t.title || t.url, ...(t.scrollY && t.scrollY > 0 ? { scrollY: Math.round(t.scrollY) } : {}) })),
    ...(active >= 0 ? { active } : {}),
    ...(split.length >= 2 && split.every((i) => i >= 0) ? { split } : {}),
    ...(input.panelId ? { panelId: input.panelId } : {}),
  }
}

/** Add a scene; one with the same name (any case) is replaced. Newest first. */
export function addScene(list: readonly Scene[], scene: Scene): Scene[] {
  const key = scene.name.toLowerCase()
  return [scene, ...list.filter((s) => s.name.toLowerCase() !== key)].slice(0, MAX_SCENES)
}
