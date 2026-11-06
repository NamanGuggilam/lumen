import type { ID } from '../../shared/model'
import type { BrowserModel } from './browserModel'

/** Lazy restore: on launch only the active tab of the active Space gets a view. */
export function tabsToLoadOnLaunch(model: Pick<BrowserModel, 'activeTabId' | 'getTab'>): ID[] {
  const id = model.activeTabId
  return id && model.getTab(id) ? [id] : []
}
