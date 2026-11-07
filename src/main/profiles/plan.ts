/**
 * Pure decision logic for the one-time Spaces -> profiles data migration (no fs, no Electron).
 * Rules (approved by the owner):
 *  - "Personal" = the Inbox's partition. No Inbox -> a fresh Personal partition.
 *  - Every other non-private Space whose partition directory has data becomes its own profile, named after
 *    the Space, keeping its partition; a LATER Space with the same name (case-insensitive) joins that profile.
 *  - Spaces with no data, and the Inbox, use Personal. Private Spaces get no profile.
 * Nothing here moves, copies or deletes partition data.
 */
import { FRESH_PERSONAL_PARTITION, PERSONAL_COLOR, PERSONAL_PROFILE_ID, PROFILE_COLORS } from '../../shared/profiles'

export interface PlanSpace {
  id: string
  name: string
  partition: string
  private?: boolean
  kind?: 'normal' | 'inbox' | 'quick'
}

export interface PlannedProfile {
  id: string
  name: string
  partition: string
  color: string
}

export interface ProfilePlan {
  profiles: PlannedProfile[]
  /** Space id -> profile id, or null for private Spaces. */
  assignments: Record<string, string | null>
  summary: string
}

export const isPrivatePartition = (p: string): boolean => !p.startsWith('persist:')

export function planProfiles(input: {
  spaces: readonly PlanSpace[]
  hasData: (partition: string) => boolean
  newId: () => string
}): ProfilePlan {
  const inbox = input.spaces.find((s) => s.kind === 'inbox' && !isPrivatePartition(s.partition))
  const personal: PlannedProfile = {
    id: PERSONAL_PROFILE_ID,
    name: 'Personal',
    partition: inbox?.partition ?? FRESH_PERSONAL_PARTITION,
    color: PERSONAL_COLOR,
  }
  const profiles: PlannedProfile[] = [personal]
  const byName = new Map<string, PlannedProfile>()
  const assignments: Record<string, string | null> = {}
  const notes: string[] = []
  if (inbox) assignments[inbox.id] = personal.id

  for (const s of input.spaces) {
    if (s === inbox) continue
    if (s.private || isPrivatePartition(s.partition)) {
      assignments[s.id] = null
      continue
    }
    const key = s.name.trim().toLowerCase()
    const existing = byName.get(key)
    if (existing) {
      assignments[s.id] = existing.id
      notes.push(`${s.name} -> ${existing.name} (same name)`)
    } else if (s.partition !== personal.partition && input.hasData(s.partition)) {
      const p: PlannedProfile = {
        id: input.newId(),
        name: s.name.trim() || 'Profile',
        partition: s.partition,
        color: PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]!,
      }
      profiles.push(p)
      byName.set(key, p)
      assignments[s.id] = p.id
      notes.push(`${s.name} -> new profile ${p.name}`)
    } else {
      assignments[s.id] = personal.id
      notes.push(`${s.name} -> Personal`)
    }
  }
  const summary = `profiles migration: Personal=${personal.partition}${inbox ? ' (Inbox)' : ' (fresh)'}; ${notes.join('; ') || 'no other Spaces'}`
  return { profiles, assignments, summary }
}
