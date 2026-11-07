/**
 * Profiles (Phase 7, Arc-style): a profile is one browser session (cookies, logins, storage, extensions).
 * Spaces point at a profile; by default every Space shares "Personal". Private Spaces never use a profile:
 * each keeps its own in-memory partition.
 */
import type { ID } from './model'

export const PERSONAL_PROFILE_ID = 'personal'

export interface Profile {
  id: ID
  name: string
  /** Electron partition ("persist:…"). Never changes after creation: it is where the logins live. */
  partition: string
  /** Hex colour for the profile chip in the Space editor / settings. */
  color: string
  createdAt: number
}

/** Partition a brand-new install gives "Personal" (existing installs keep the Inbox's old partition). */
export const FRESH_PERSONAL_PARTITION = 'persist:profile-personal'
export const PERSONAL_COLOR = '#7c6cff'
/** Colours offered for profile chips (also used round-robin for migrated profiles). */
export const PROFILE_COLORS = ['#7c6cff', '#2f9e6f', '#d9822b', '#c2456b', '#3b82c4', '#8a6d3b'] as const
export const PROFILE_NAME_MAX = 40
