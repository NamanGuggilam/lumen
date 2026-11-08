/**
 * Raw channels between a tab page's media preload (isolated world) and main for Lumen's built-in passwords.
 * Dependency-free: the sandboxed preload bundles this file.
 *
 * - FIELD (page → main): a login field gained focus / lost it / was typed into. Only its on-screen rect and kind.
 * - SUBMIT (page → main): a login form was submitted; the username and password typed into it.
 * - FILL (main → page): fill the focused login form. Main sends it only to the frame whose origin owns the login.
 */
export const PW_FIELD_CHANNEL = 'lumen:pw-field'
export const PW_SUBMIT_CHANNEL = 'lumen:pw-submit'
export const PW_FILL_CHANNEL = 'lumen:pw-fill'

export type PwFieldMsg =
  | { kind: 'focus'; field: 'username' | 'password'; rect: { x: number; y: number; width: number; height: number } }
  | { kind: 'blur' }
  | { kind: 'input' }

export interface PwSubmitMsg {
  username: string
  password: string
}

export interface PwFillMsg {
  username: string
  password: string
}

/** Longest username / password Lumen stores (anything longer is not a login). */
export const PW_MAX_USERNAME = 512
export const PW_MAX_PASSWORD = 1024
