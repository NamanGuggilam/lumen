/**
 * Profile lookup used by the rest of main (sessions, extensions, panels). CONTRACT for Phase 7 agents:
 * the Profiles work replaces the implementation; consumers only use this interface.
 *
 * Interim implementation (until the Profiles model lands): every non-private Space partition is its own
 * profile, exactly today's behaviour, and the panels partition counts as Personal.
 */
import type { Profile } from '../../shared/profiles'
import { PERSONAL_PROFILE_ID } from '../../shared/profiles'

export interface ProfileRegistry {
  list(): Profile[]
  get(id: string): Profile | null
  /** Profile owning an Electron partition, or null (private Spaces, Lumen's own UI). */
  byPartition(partition: string): Profile | null
  /** Partition the right-panel web panels use. */
  panelsPartition(): string
  onChange(l: () => void): () => void
}

export function interimProfileRegistry(spaces: () => readonly { partition: string; name: string; private?: boolean }[]): ProfileRegistry {
  const listeners = new Set<() => void>()
  const all = (): Profile[] => [
    { id: PERSONAL_PROFILE_ID, name: 'Personal', partition: 'persist:panels', color: '#7c6cff', createdAt: 0 },
    ...spaces()
      .filter((s) => !s.private && s.partition.startsWith('persist:'))
      .map((s) => ({ id: s.partition, name: s.name, partition: s.partition, color: '#7c6cff', createdAt: 0 })),
  ]
  return {
    list: all,
    get: (id) => all().find((p) => p.id === id) ?? null,
    byPartition: (partition) => all().find((p) => p.partition === partition) ?? null,
    panelsPartition: () => 'persist:panels',
    onChange: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

let current: ProfileRegistry | null = null
/** The app's registry (set at startup; the Profiles model replaces the interim one). */
export function setProfileRegistry(r: ProfileRegistry): void {
  current = r
}
export function profileRegistry(): ProfileRegistry {
  if (!current) throw new Error('profile registry not set')
  return current
}
