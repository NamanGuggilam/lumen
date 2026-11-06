export type ModelErrorCode =
  | 'space_not_found'
  | 'folder_not_found'
  | 'tab_not_found'
  | 'invalid_argument'
  | 'last_space'
  | 'no_spaces'
  | 'locked'

/** Typed error thrown by every BrowserModel operation on invalid input. */
export class ModelError extends Error {
  readonly code: ModelErrorCode
  constructor(code: ModelErrorCode, message: string) {
    super(message)
    this.name = 'ModelError'
    this.code = code
  }
}
