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
