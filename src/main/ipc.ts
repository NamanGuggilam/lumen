import { SMART_FOLDER_MAX_RULES } from '../shared/smartFolders'
import { PW_FIELD_CHANNEL, PW_MAX_PASSWORD, PW_MAX_USERNAME, PW_SUBMIT_CHANNEL } from '../shared/passwordChannels'
import { loginOrigin } from '../shared/passwords'
import { importBrowserPasswords, passwordImportSources } from './importers/browserPasswords'
import { addPassword, copyPassword, importCsv, revealPassword } from './passwords/service'
import { app, clipboard, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { COMMAND_IDS } from '../shared/commands'
import { MEDIA_STATE_CHANNEL, PANEL_INVOKE_CHANNELS } from '../shared/panels'
import { NAV_SWIPE_CHANNEL } from '../shared/navSwipe'
import { extensionsApi } from './extensions/api'
import { profileRegistry } from './profiles/registry'
import { isWebSession } from './sessions'
import { isUntrustedUiSender } from './uiSenderGate'
import { PROMPT_KINDS, type PermissionDecision, type PromptKind } from '../shared/permissions'
import { importSources, runImport } from './importers'
import { googleImportSources } from './importers/googleSignIn'
import { importForTab, runGoogleImport } from './importers/googleImportService'
import { GOOGLE_IMPORT_BROWSERS } from '../shared/googleImport'
import { BROWSER_IDS, WELCOME_URL } from '../shared/onboarding'
import { buildSiteInfo, withBlocking } from './privacy/siteInfo'
import type { InvokeChannel, InvokeMap } from '../shared/ipc'
import type { BrowserWindowController } from './browserWindow'
import type { AppCore } from './core'

const id = z.string().min(1).max(64)
const tabRef = z.object({ tabId: id.optional() }).optional()
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const name = z.string().trim().min(1).max(80)
const icon = z.string().max(40)

/** Payload validators, one per channel. Main never trusts renderer input. */
const rect = z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().finite().min(0), height: z.number().finite().min(0) })

const schemas: { [C in InvokeChannel]: z.ZodType } = {
  'state:get': z.undefined(),
  'layout:setContentRect': z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  'layout:setSidebar': z.object({ width: z.number().finite().optional(), collapsed: z.boolean().optional() }),
  'tab:navigate': z.object({ tabId: id.optional(), input: z.string().max(32_768), newTab: z.boolean().optional() }),
  'tab:create': z.object({ url: z.string().max(32_768).optional(), spaceId: id.optional(), parentId: id.optional(), activate: z.boolean().optional() }),
  'tab:activate': z.object({ tabId: id }),
  'tab:close': z.object({ tabId: id }),
  'tab:archive': z.object({ tabId: id }),
  'tab:lock': z.object({ tabId: id }),
  'tab:unlock': z.object({ tabId: id }),
  'tab:rename': z.object({ tabId: id, title: z.string().max(200).nullable() }),
  'tab:indent': z.object({ tabId: id }),
  'tab:outdent': z.object({ tabId: id }),
  'tab:setCollapsed': z.object({ tabId: id, collapsed: z.boolean() }),
  'tab:moveToSpace': z.object({ tabId: id, spaceId: id }),
  'inbox:open': z.undefined(),
  'archive:list': z.object({ query: z.string().max(200).optional() }),
  'tab:move': z.object({
    tabId: id,
    spaceId: id.optional(),
    parentId: id.nullable().optional(),
    folderId: id.nullable().optional(),
    pinned: z.boolean().optional(),
    index: z.number().int().min(0).max(100_000),
  }),
  'tab:duplicate': z.object({ tabId: id }),
  'folder:create': z.object({ spaceId: id.optional(), name: z.string().max(200).optional(), tabIds: z.array(id).max(500).optional(), index: z.number().int().min(0).max(100_000).optional(), group: z.boolean().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }),
  'folder:setStyle': z.object({ folderId: id, color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(), group: z.boolean().optional() }),
  'folder:rename': z.object({ folderId: id, name: z.string().max(200) }),
  'folder:fromSuggestion': z.object({ spaceId: id, site: z.string().min(1).max(200) }),
  'folder:setRules': z.object({ folderId: id, rules: z.array(z.string().max(200)).max(SMART_FOLDER_MAX_RULES) }),
  'folder:setCollapsed': z.object({ folderId: id, collapsed: z.boolean() }),
  'folder:delete': z.object({ folderId: id, closeTabs: z.boolean().optional() }),
  'folder:move': z.object({ folderId: id, spaceId: id.optional(), index: z.number().int().min(0).max(100_000) }),
  'space:restore': z.object({ spaceId: id }),
  'panel:restore': z.object({ panelId: id }),
  'space:toggleQuick': z.undefined(),
  'extensions:setSpaces': z.object({ id: z.string().max(64), profileId: id.optional(), spaces: z.union([z.literal('all'), z.array(id).max(100)]) }),
  'extensions:pinToSpace': z.object({ id: z.string().max(64), spaceId: id, pinned: z.boolean() }),
  'extensions:openPasswordManager': z.undefined(),
  'tab:pin': z.object({ tabId: id }),
  'favorites:add': z
    .object({ tabId: id.optional(), url: z.string().max(32_768).optional(), title: z.string().max(500).optional(), index: z.number().int().min(0).max(1000).optional() })
    .refine((p) => !!p.tabId || !!p.url, 'tabId or url required'),
  'favorites:remove': z.object({ id }),
  'favorites:move': z.object({ id, index: z.number().int().min(0).max(1000) }),
  'favorites:open': z.object({ id }),
  'favorites:reset': z.object({ id }),
  'favorites:media': z.object({ id }),
  'favorites:split': z.object({ id }),
  'tab:unpin': z.object({ tabId: id }),
  'tab:returnHome': z.object({ tabId: id }),
  'tab:mute': z.object({ tabId: id, muted: z.boolean() }),
  'space:create': z.object({ name, color: hex, icon: icon.optional(), private: z.boolean().optional(), profileId: id.optional(), activate: z.boolean().optional() }),
  'space:update': z.object({ spaceId: id, name: name.optional(), color: hex.optional(), icon: icon.nullable().optional() }),
  'space:delete': z.object({ spaceId: id }),
  'space:activate': z.object({ spaceId: id }),
  'space:prewarm': z.object({ spaceId: id }),
  'space:reorder': z.object({ spaceIds: z.array(id).max(100) }),
  'archive:restore': z.object({ ids: z.array(id).max(10_000) }),
  'toast:dismiss': z.object({ id: z.string().max(200) }),
  'edge:hold': z.object({ side: z.enum(['left', 'right']), reason: z.string().min(1).max(40), on: z.boolean() }),
  'edge:pointer': z.object({ side: z.enum(['left', 'right']), inside: z.boolean() }),
  'edge:setWidth': z.object({ side: z.enum(['left', 'right']), width: z.number().finite() }),
  'split:open': z.object({ tabId: id.optional() }),
  'split:swap': z.object({ a: id.optional(), b: id.optional() }),
  'split:close': z.object({ tabId: id.optional() }),
  'readLater:save': z.object({ tabId: id }),
  'menu:popup': z.object({
    items: z
      .array(
        z.object({
          label: z.string().min(1).max(200),
          disabled: z.boolean().optional(),
          secondary: z.string().max(200).optional(),
          submenu: z.array(z.object({ label: z.string().min(1).max(200), disabled: z.boolean().optional(), secondary: z.string().max(200).optional() })).max(100).optional(),
        }),
      )
      .min(1)
      .max(60),
  }),
  'split:resize': z.object({ gutter: z.number().int().min(0).max(6), delta: z.number().finite().min(-5000).max(5000), axis: z.enum(['col', 'row']).optional() }),
  'drag:page': z.object({ point: z.object({ tabId: id, x: z.number().finite(), y: z.number().finite() }).nullable() }),
  'drag:drop': z.object({ tabId: id, x: z.number().finite(), y: z.number().finite() }),
  'settings:set': z.object({ patch: z.record(z.string(), z.unknown()) }),
  'settings:reset': z.object({ path: z.string().max(200).optional() }),
  'settings:export': z.undefined(),
  'settings:import': z.object({ json: z.string().max(2_000_000) }),
  'settings:open': z.undefined(),
  'extensions:list': z.object({ profileId: z.string().max(80).optional() }),
  'extensions:installPreview': z.object({ input: z.string().max(2048), profileId: z.string().max(80).optional() }),
  'extensions:install': z.object({ id: z.string().regex(/^[a-p]{32}$/), profileId: z.string().max(80).optional() }),
  'extensions:uninstall': z.object({ id: z.string().regex(/^[a-p]{32}$/), profileId: z.string().max(80).optional() }),
  'extensions:setEnabled': z.object({ id: z.string().regex(/^[a-p]{32}$/), profileId: z.string().max(80).optional(), enabled: z.boolean() }),
  'extensions:setPinned': z.object({ id: z.string().regex(/^[a-p]{32}$/), profileId: z.string().max(80).optional(), pinned: z.boolean() }),
  'extensions:setAllowPrivate': z.object({ id: z.string().regex(/^[a-p]{32}$/), profileId: z.string().max(80).optional(), allow: z.boolean() }),
  'extensions:checkUpdates': z.undefined(),
  'extensions:activate': z.object({ id: z.string().regex(/^[a-p]{32}$/), anchor: rect }),
  'extensions:openMenu': z.object({ anchor: rect }),
  'pagetools:open': z.object({ anchor: rect }),
  'pagetools:zoom': z.undefined(),
  'pagetools:close': z.undefined(),
  'extensions:respondPermission': z.object({ requestId: z.string().max(80), allow: z.boolean() }),
  'profiles:list': z.undefined(),
  'profiles:create': z.object({ name: z.string().trim().min(1).max(40), color: hex.optional() }),
  'profiles:update': z.object({ id, name: z.string().trim().min(1).max(40).optional(), color: hex.optional() }),
  'profiles:delete': z.object({ id, eraseData: z.boolean().optional() }),
  'space:setProfile': z.object({ spaceId: id, profileId: id }),
  'space:setPrivate': z.object({ spaceId: id, private: z.boolean() }),
  'theme:export': z.object({ name: z.string().max(60) }),
  'theme:import': z.object({ json: z.string().max(200_000) }),
  'theme:reset': z.undefined(),
  'data:clear': z.object({ history: z.boolean(), cookies: z.boolean(), cache: z.boolean(), archive: z.boolean(), range: z.enum(['hour', 'day', 'week', 'all']) }),
  'downloads:chooseDirectory': z.undefined(),
  'clip:open': z.object({ id: z.string().min(1).max(100) }),
  'clip:refresh': z.object({ id: z.string().min(1).max(100) }),
  'clip:remove': z.object({ id: z.string().min(1).max(100) }),
  'trail:days': z.undefined(),
  'trail:day': z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  'trail:open': z.object({ id: z.number().int().positive() }),
  'trail:save': z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().max(60).nullable() }),
  'trail:delete': z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  'downloads:list': z.undefined(),
  'downloads:open': z.object({ id, confirmed: z.boolean().optional() }),
  'downloads:show': z.object({ id }),
  'downloads:cancel': z.object({ id }),
  'downloads:retry': z.object({ id }),
  'downloads:remove': z.object({ id }),
  'downloads:clear': z.undefined(),
  'panels:list': z.undefined(),
  'panels:add': z.object({ url: z.string().max(2048), title: z.string().max(100).optional() }),
  'panels:rename': z.object({ id, title: z.string().trim().min(1).max(100) }),
  'panels:remove': z.object({ id }),
  'panels:reorder': z.object({ ids: z.array(id).max(100) }),
  'siteinfo:get': z.object({ tabId: id.optional() }),
  'siteinfo:setBlocking': z.object({ tabId: id.optional(), block: z.boolean() }),
  'siteinfo:open': z.undefined(),
  'settings:openSection': z.object({ section: z.enum(['general', 'appearance', 'sidebars', 'tabs', 'spaces', 'rightPanel', 'shortcuts', 'privacy', 'extensions', 'advanced']) }),
  'adblock:status': z.undefined(),
  'permissions:list': z.undefined(),
  'permissions:set': z.object({ origin: z.string().max(2048), permission: z.enum(PROMPT_KINDS), decision: z.enum(['allow', 'deny']) }),
  'permissions:remove': z.object({ origin: z.string().max(2048), permission: z.enum(PROMPT_KINDS) }),
  'permissions:clear': z.undefined(),
  'permission:respond': z.object({ requestId: z.string().min(1).max(64), decision: z.enum(['allow', 'deny']), remember: z.boolean(), sourceId: z.string().max(256).optional() }),
  'palette:index': z.undefined(),
  'palette:execute': z.object({
    action: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('switchTab'), tabId: id }),
      z.object({ kind: z.literal('findInTab'), tabId: id, text: z.string().min(1).max(500) }),
      z.object({ kind: z.literal('open'), url: z.string().max(32_768) }),
      z.object({ kind: z.literal('go'), url: z.string().max(32_768) }),
      z.object({ kind: z.literal('search'), query: z.string().max(2000) }),
      z.object({ kind: z.literal('restoreArchived'), id }),
      z.object({ kind: z.literal('command'), id: z.enum(COMMAND_IDS as [string, ...string[]]) }),
      z.object({ kind: z.literal('activateSpace'), spaceId: id }),
      z.object({ kind: z.literal('createSpace') }),
      z.object({ kind: z.literal('setTheme'), theme: z.enum(['light', 'dark', 'system']) }),
      z.object({ kind: z.literal('saveScene'), name: z.string().max(200) }),
      z.object({ kind: z.literal('openScene'), id: z.string().min(1).max(100) }),
      z.object({ kind: z.literal('deleteScene'), id: z.string().min(1).max(100) }),
    ]),
  }),
  'palette:suggest': z.object({ query: z.string().max(500), seq: z.number().int() }),
  'palette:history': z.object({ query: z.string().max(500), seq: z.number().int() }),
  'palette:content': z.object({ query: z.string().max(500), seq: z.number().int() }),
  'page:outline': z.undefined(),
  'page:outlineJump': z.object({ index: z.number().int().min(0).max(100_000) }),
  'media:control': z.object({ action: z.enum(['toggle', 'next', 'previous', 'reveal']) }),
  'history:recent': z.undefined(),

  'tab:snooze': z.object({ tabId: id, until: z.number().int().positive() }),
  'tab:unsnooze': z.object({ tabId: id }),
  'snoozed:list': z.undefined(),
  'peek:open': z.object({ url: z.string().max(32_768), openerTabId: id.optional() }),
  'peek:close': z.undefined(),
  'peek:expand': z.object({ target: z.enum(['tab', 'split']) }),
  'tab:back': tabRef,
  'tab:forward': tabRef,
  'tab:reload': tabRef,
  'tab:certProceed': tabRef,
  'tab:errorBack': tabRef,
  'tab:stop': tabRef,
  'overlay:close': z.undefined(),
  'overlay:painted': z.object({ seq: z.number().int() }),
  'overlay:exited': z.object({ seq: z.number().int() }),
  'command:run': z.object({ id: z.enum(COMMAND_IDS as [string, ...string[]]) }),
  'clipboard:writeText': z.object({ text: z.string().max(1_000_000) }),
  'window:control': z.object({ action: z.enum(['minimize', 'maximize', 'close']) }),
  'onboarding:info': z.undefined(),
  'onboarding:import': z.object({ browser: z.enum(BROWSER_IDS), profileId: z.string().min(1).max(40), bookmarks: z.boolean(), history: z.boolean(), includeTrash: z.boolean().optional() }),
  'onboarding:setDefaultBrowser': z.undefined(),
  'onboarding:finish': z.undefined(),
  'googleImport:sources': z.undefined(),
  'googleImport:run': z.object({ browser: z.enum(GOOGLE_IMPORT_BROWSERS), sourceProfile: z.string().regex(/^(Default|Profile \d+)$/), lumenProfileId: id, scope: z.enum(['google', 'all']).optional() }),
  'googleImport:forTab': z.object({ tabId: id, browser: z.enum(GOOGLE_IMPORT_BROWSERS), toastId: z.string().max(200).optional() }),
  'find:query': z.object({ text: z.string().max(1000), forward: z.boolean(), findNext: z.boolean() }),
  'find:close': z.undefined(),
  'autofill:pick': z.object({ id: z.string().min(1).max(64) }),
  'autofill:answer': z.object({ decision: z.enum(['save', 'never', 'dismiss']) }),
  'autofill:close': z.undefined(),
  'autofill:manage': z.undefined(),
  'passwords:list': z.undefined(),
  'passwords:reveal': z.object({ id: z.string().min(1).max(64) }),
  'passwords:copy': z.object({ id: z.string().min(1).max(64) }),
  'passwords:add': z.object({ url: z.string().max(2048), username: z.string().max(PW_MAX_USERNAME), password: z.string().min(1).max(PW_MAX_PASSWORD) }),
  'passwords:update': z.object({ id: z.string().min(1).max(64), username: z.string().max(PW_MAX_USERNAME).optional(), password: z.string().min(1).max(PW_MAX_PASSWORD).optional() }),
  'passwords:remove': z.object({ id: z.string().min(1).max(64) }),
  'passwords:never': z.object({ origin: z.string().max(2048), on: z.boolean() }),
  'passwords:sources': z.undefined(),
  'passwords:importBrowser': z.object({ browser: z.enum(GOOGLE_IMPORT_BROWSERS), sourceProfile: z.string().regex(/^(Default|Profile \d+)$/) }),
  'passwords:importCsv': z.object({ trash: z.boolean() }),
}

type Ctx = { w: BrowserWindowController; core: AppCore }
type Handler<C extends InvokeChannel> = (ctx: Ctx, payload: InvokeMap[C][0]) => InvokeMap[C][1] | Promise<InvokeMap[C][1]>

const handlers: { [C in InvokeChannel]: Handler<C> } = {
  'state:get': ({ w }) => w.snapshot(),
  'layout:setContentRect': () => {}, // reserved for split view (Phase 4)
  'layout:setSidebar': ({ w }, p) => w.setSidebar(p),
  'tab:navigate': ({ w }, p) => w.navigate(p.input, { newTab: p.newTab, tabId: p.tabId }),
  'tab:create': ({ core }, p) => {
    core.model.createTab({ url: p.url ?? core.settings.startup.homeUrl, spaceId: p.spaceId, parentId: p.parentId, activate: p.activate })
  },
  'tab:activate': ({ core }, p) => core.model.activateTab(p.tabId),
  /** Sidebar "Close without archiving". */
  'tab:close': ({ w }, p) => w.closeTab(p.tabId, 'close'),
  /** Done ✓ / ⌘W: archive (restorable). */
  'tab:archive': ({ w }, p) => w.closeTab(p.tabId, 'done'),
  'tab:move': ({ core }, p) => {
    core.model.moveTab(p.tabId, { spaceId: p.spaceId, parentId: p.parentId, folderId: p.folderId, pinned: p.pinned, index: p.index })
  },
  // ── Sigma-style sidebar (#4) ──
  'tab:duplicate': ({ core }, p) => {
    core.model.duplicateTab(p.tabId)
  },
  'folder:create': ({ core }, p) => ({ folderId: core.model.createFolder(p).id }),
  'folder:setStyle': ({ w, core }, p) => w.tryModel(() => core.model.setFolderStyle(p.folderId, { color: p.color, group: p.group })),
  'folder:fromSuggestion': ({ w, core }, p) => w.tryModel(() => core.acceptFolderSuggestion(p.spaceId, p.site)),
  'folder:setRules': ({ w, core }, p) => w.tryModel(() => core.model.setFolderRules(p.folderId, p.rules)),
  'folder:rename': ({ core }, p) => {
    core.model.renameFolder(p.folderId, p.name)
  },
  'folder:setCollapsed': ({ core }, p) => core.model.setFolderCollapsed(p.folderId, p.collapsed),
  'folder:delete': ({ w }, p) => w.deleteFolder(p.folderId, p.closeTabs === true),
  'folder:move': ({ core }, p) => core.model.moveFolder(p.folderId, { spaceId: p.spaceId, index: p.index }),
  'space:restore': ({ core }, p) => core.restoreSpace(p.spaceId),
  'panel:restore': ({ w }, p) => w.restorePanel(p.panelId),
  'space:toggleQuick': ({ w }) => w.toggleQuickSearch(),
  'extensions:setSpaces': ({ w, core }, p) => extensionsApi().setSpaces(p.id, p.profileId ?? activeProfileId(w, core), p.spaces),
  'extensions:pinToSpace': ({ core }, p) => {
    const space = core.model.getSpace(p.spaceId)
    if (!space) throw new Error('Space not found')
    if (space.private) throw new Error('Private Spaces do not use extensions')
    extensionsApi().pinToSpace(p.id, profileRegistry().byPartition(space.partition)?.id ?? 'personal', p.spaceId, p.pinned)
  },
  'extensions:openPasswordManager': ({ w }) => w.openPasswordManager(),
  'tab:lock': ({ core }, p) => core.model.lockTab(p.tabId),
  'tab:unlock': ({ core }, p) => core.model.unlockTab(p.tabId),
  'tab:rename': ({ core }, p) => {
    core.model.renameTab(p.tabId, p.title)
  },
  'tab:indent': ({ w, core }, p) => w.tryModel(() => core.model.indent(p.tabId)),
  'tab:outdent': ({ w, core }, p) => w.tryModel(() => core.model.outdent(p.tabId)),
  'tab:setCollapsed': ({ core }, p) => core.model.setCollapsed(p.tabId, p.collapsed),
  'tab:moveToSpace': ({ core }, p) => core.model.moveToSpace(p.tabId, p.spaceId),
  'inbox:open': ({ core }) => {
    const inbox = core.model.ensureInbox()
    core.model.activateSpace(inbox.id)
  },
  'archive:list': ({ core }, p) => core.listArchive(p.query),
  'tab:pin': ({ core }, p) => core.model.pinTab(p.tabId),
  'favorites:add': ({ w }, p) => ({ favoriteId: w.addFavorite(p)?.id ?? null }),
  'favorites:remove': ({ core }, p) => core.removeFavorite(p.id),
  'favorites:move': ({ core }, p) => core.favorites.move(p.id, p.index),
  'favorites:open': ({ w }, p) => w.openFavorite(p.id),
  'favorites:reset': ({ w }, p) => w.resetFavorite(p.id),
  'favorites:media': ({ w }, p) => w.toggleFavoriteMedia(p.id),
  'favorites:split': ({ w }, p) => w.splitFavorite(p.id),
  'tab:unpin': ({ core }, p) => core.model.unpinTab(p.tabId),
  'tab:returnHome': ({ w }, p) => w.returnHome(p.tabId),
  'tab:mute': ({ w }, p) => w.setMuted(p.tabId, p.muted),
  'space:create': ({ core }, p) => {
    const { activate, ...input } = p
    const s = core.model.createSpace(input)
    if (activate !== false) core.model.activateSpace(s.id)
  },
  'space:update': ({ core }, p) => {
    const { spaceId, icon, ...rest } = p
    core.model.updateSpace(spaceId, { ...rest, ...(icon !== undefined ? { icon: icon || null } : {}) })
  },
  'space:delete': ({ core }, p) => {
    core.deleteSpace(p.spaceId)
  },
  'space:activate': ({ core }, p) => core.model.activateSpace(p.spaceId),
  'space:prewarm': ({ w, core }, p) => {
    const space = core.model.getSpace(p.spaceId)
    const tabId = core.model.activeTabOf(p.spaceId)
    // Only normal persisted Spaces' tabs; never the Space being shown. Loading a hidden view is all it does.
    if (space && tabId && p.spaceId !== core.model.activeSpaceId) w.ensureLiveTab(tabId)
  },
  'space:reorder': ({ core }, p) => core.model.reorderSpaces(p.spaceIds),
  'archive:restore': ({ core }, p) => core.restoreArchived(p.ids),
  'toast:dismiss': ({ core }, p) => core.dismissToast(p.id),
  'edge:hold': ({ w }, p) => w.edgeHold(p.side, p.reason, p.on),
  'edge:pointer': ({ w }, p) => w.edgePointer(p.side, p.inside),
  'edge:setWidth': ({ w }, p) => w.edges.setWidth(p.side, p.width),
  'split:open': ({ w }, p) => w.openInSplit(p.tabId),
  'split:swap': ({ w }, p) => w.splitSwap(p.a, p.b),
  'split:close': ({ w }, p) => w.closeSplit(p.tabId),
  'menu:popup': ({ w }, p) => w.popupMenu(p.items),
  'readLater:save': ({ w }, p) => w.saveReadLater(p.tabId),
  'split:resize': ({ w }, p) => w.splitResize(p.gutter, p.delta, p.axis),
  'drag:page': ({ w }, p) => w.dragOverPage(p.point),
  'drag:drop': ({ w }, p) => w.dropOnPage(p),
  // mergeSettings validates the whole result with zod (invalid patches throw, nothing is saved).
  'settings:set': ({ core }, p) => {
    core.setSettings(p.patch as never)
    return core.settings
  },
  'settings:reset': ({ core }, p) => core.resetSetting(p.path),
  'settings:export': ({ core }) => core.exportSettings(),
  'settings:import': ({ core }, p) => core.importSettings(p.json),
  'settings:open': ({ w }) => w.run('settings.open'),
  'extensions:list': ({ w, core }, p) => extensionsApi().list(p.profileId ?? activeProfileId(w, core)),
  'extensions:installPreview': ({ w, core }, p) => extensionsApi().installPreview(p.input, p.profileId ?? activeProfileId(w, core)),
  'extensions:install': ({ w, core }, p) => extensionsApi().install(p.id, p.profileId ?? activeProfileId(w, core)),
  'extensions:uninstall': ({ w, core }, p) => extensionsApi().uninstall(p.id, p.profileId ?? activeProfileId(w, core)),
  'extensions:setEnabled': ({ w, core }, p) => extensionsApi().setEnabled(p.id, p.profileId ?? activeProfileId(w, core), p.enabled),
  'extensions:setPinned': ({ w, core }, p) => extensionsApi().setPinned(p.id, p.profileId ?? activeProfileId(w, core), p.pinned),
  'extensions:setAllowPrivate': ({ w, core }, p) => extensionsApi().setAllowPrivate(p.id, p.profileId ?? activeProfileId(w, core), p.allow),
  'extensions:checkUpdates': () => extensionsApi().checkUpdates(),
  'extensions:activate': ({ w }, p) => extensionsApi().activate(w.win.id, p.id, w.anchorToWindow(p.anchor)),
  'extensions:openMenu': ({ w }, p) => w.openExtensionsMenu(p.anchor),
  'pagetools:open': ({ w }, p) => w.openPageTools(p.anchor),
  'pagetools:zoom': ({ w }) => w.zoomPercent(),
  'pagetools:close': ({ w }) => w.closePageTools(),
  'extensions:respondPermission': ({ w }, p) => {
    extensionsApi().respondPermission(p.requestId, p.allow)
    w.dismissExtensionPermission(p.requestId)
  },
  'profiles:list': () => profileRegistry().list(),
  'profiles:create': ({ core }, p) => core.profiles.create(p),
  'profiles:update': ({ core }, p) => {
    core.profiles.update(p.id, { name: p.name, color: p.color })
  },
  'profiles:delete': async ({ core }, p) => {
    const removed = core.profiles.remove(p.id)
    if (p.eraseData) await privacy?.eraseProfileData(removed.partition)
  },
  'space:setProfile': ({ core }, p) => {
    core.model.setSpaceProfile(p.spaceId, p.profileId)
  },
  'space:setPrivate': ({ core }, p) => core.setSpacePrivate(p.spaceId, p.private),
  'theme:export': ({ core }, p) => core.exportTheme(p.name),
  'theme:import': ({ core }, p) => core.importTheme(p.json),
  'theme:reset': ({ core }) => core.resetTheme(),
  'data:clear': async (_c, p) => {
    if (!privacy) throw new Error('privacy handlers not registered')
    await privacy.clearData(p)
  },
  'downloads:chooseDirectory': ({ w }) => privacy?.chooseDirectory(w) ?? null,
  'clip:open': ({ w }, p) => w.openClipping(p.id),
  'clip:refresh': ({ w }, p) => w.refreshClippings(p.id),
  'clip:remove': ({ core }, p) => core.setClippings(core.clippings.filter((c) => c.id !== p.id)),
  'trail:days': ({ core }) => core.trailDays(),
  'trail:day': ({ core }, p) => core.trailDay(p.day),
  'trail:open': ({ w }, p) => w.openTrailStep(p.id),
  'trail:save': ({ core }, p) => core.saveTrailDay(p.day, p.name),
  'trail:delete': ({ core }, p) => core.deleteTrailDay(p.day),
  'downloads:list': () => downloads?.list() ?? [],
  'downloads:open': (_c, p) => downloads?.open(p.id, p.confirmed === true) ?? 'missing',
  'downloads:show': (_c, p) => downloads?.show(p.id),
  'downloads:cancel': (_c, p) => downloads?.cancel(p.id),
  'downloads:retry': (_c, p) => downloads?.retry(p.id),
  'downloads:remove': (_c, p) => downloads?.remove(p.id),
  'downloads:clear': () => downloads?.clear(),
  'panels:list': ({ w }) => w.panels.list(),
  'panels:add': ({ w }, p) => {
    w.panels.add(p.url, p.title)
  },
  'panels:rename': ({ w }, p) => w.panels.rename(p.id, p.title),
  'panels:remove': ({ w }, p) => w.panels.remove(p.id),
  'panels:reorder': ({ w }, p) => w.panels.reorder(p.ids),
  'siteinfo:get': (ctx, p) => siteInfo(ctx, p.tabId),
  'siteinfo:setBlocking': (ctx, p) => {
    const { w, core } = ctx
    const tab = core.model.getTab(p.tabId ?? core.model.activeTabId ?? '')
    const info = siteInfo(ctx, tab?.id)
    if (!tab || !info.supported) return info
    core.setSettings({ privacy: { adblockExceptions: withBlocking(core.settings.privacy.adblockExceptions, info.host, p.block) } })
    w.reload(tab.id) // takes effect on the next load; blocked content only goes away with a fresh page
    return siteInfo(ctx, tab.id)
  },
  'siteinfo:open': ({ w }) => w.openOverlay('siteinfo'),
  'settings:openSection': ({ w }, p) => w.openSettings(p.section),
  'adblock:status': ({ core }) => privacy?.adblockStatus() ?? { enabled: core.settings.privacy.adblock, ready: false, blockedTotal: 0 },
  'permissions:list': () => privacy?.listPermissions() ?? [],
  'permissions:set': (_c, p) => privacy?.setPermission(p.origin, p.permission, p.decision),
  'permissions:remove': (_c, p) => privacy?.removePermission(p.origin, p.permission),
  'permissions:clear': () => privacy?.clearPermissions(),
  'permission:respond': ({ w }, p) => w.permissions.respond(p.requestId, { decision: p.decision, remember: p.remember, sourceId: p.sourceId }),
  // Phase 3 palette — wired during integration
  'palette:index': () => {
    if (!paletteHandlers) throw new Error('palette not registered')
    return paletteHandlers.index()
  },
  'palette:execute': ({ w }, p) => w.executePalette(p.action as never),
  'palette:suggest': async (_c, p) => ({ seq: p.seq, suggestions: (await paletteHandlers?.suggest(p.query)) ?? [] }),
  // Deep history beyond the pushed top-10k (FTS), ranked by frecency.
  'palette:history': ({ core }, p) => ({
    seq: p.seq,
    entries: core.db.history.search(p.query, 30).map((h) => ({
      url: h.url,
      title: h.title,
      frecency: h.frecency,
      lastVisitAt: h.lastVisitAt,
      visitCount: h.visitCount,
    })),
  }),
  'palette:content': async ({ w }, p) => ({ seq: p.seq, matches: await w.searchPageText(p.query) }),
  'page:outline': ({ w }) => w.pageOutline(),
  'page:outlineJump': ({ w }, p) => w.jumpToHeading(p.index),
  'media:control': ({ w }, p) => w.controlNowPlaying(p.action),
  'history:recent': ({ w }) => w.recentPages(),
  'tab:snooze': ({ w }, p) => w.snoozeTab(p.tabId, p.until),
  'tab:unsnooze': ({ core }, p) => core.unsnoozeTab(p.tabId, true),
  'snoozed:list': ({ core }) => core.listSnoozed(),
  'peek:open': ({ w }, p) => {
    w.openPeek(p.url, p.openerTabId)
  },
  'peek:close': ({ w }) => w.closePeek(),
  'peek:expand': ({ w }, p) => w.peek.expand(p.target),
  'tab:back': ({ w }, p) => w.liveOrActive(p?.tabId)?.back(),
  'tab:forward': ({ w }, p) => w.liveOrActive(p?.tabId)?.forward(),
  'tab:reload': ({ w }, p) => w.reload(p?.tabId),
  'tab:certProceed': ({ w }, p) => w.liveOrActive(p?.tabId)?.certProceed(),
  'tab:errorBack': ({ w }, p) => w.liveOrActive(p?.tabId)?.errorBack(),
  'tab:stop': ({ w }, p) => w.liveOrActive(p?.tabId)?.stop(),
  'overlay:close': ({ w }) => w.closeOverlay(),
  'overlay:painted': ({ w }, p) => w.overlayPainted(p.seq),
  'overlay:exited': ({ w }, p) => w.finishOverlayExit(p.seq),
  'command:run': ({ w }, p) => w.run(p.id),
  'clipboard:writeText': (_c, p) => clipboard.writeText(p.text),
  'window:control': ({ w }, p) => w.windowControl(p.action),
  'onboarding:info': () => ({
    browsers: importSources(),
    defaultBrowser: { available: app.isPackaged, isDefault: app.isPackaged && isDefaultBrowser() },
  }),
  'onboarding:import': ({ core }, p) => {
    const r = runImport(core.db, p)
    if (r.bookmarks > 0 || r.history > 0) core.historyChanged() // refreshes the ⌘T index (history and bookmarks)
    return r
  },
  'onboarding:setDefaultBrowser': () => setDefaultBrowser(),
  'googleImport:sources': () => googleImportSources(),
  'googleImport:run': ({ w, core }, p) => runGoogleImport(core, w, p),
  'googleImport:forTab': ({ w, core }, p) => importForTab(core, w, p),
  'find:query': ({ w }, p) => w.findQuery(p.text, p.forward, p.findNext),
  'find:close': ({ w }) => w.closeFind(),
  'autofill:pick': ({ w }, p) => w.autofill.pick(p.id),
  'autofill:answer': ({ w }, p) => w.autofill.answer(p.decision),
  'autofill:close': ({ w }) => w.autofill.close(),
  'autofill:manage': ({ w }) => {
    w.autofill.close()
    w.openSettings('passwords')
  },
  'passwords:list': ({ core }) => ({ available: core.passwords.available, logins: core.passwords.list(), never: core.passwords.neverList() }),
  'passwords:reveal': ({ core }, p) => revealPassword(core.passwords, p.id),
  'passwords:copy': ({ core }, p) => copyPassword(core.passwords, p.id),
  'passwords:add': ({ core }, p) => addPassword(core.passwords, p),
  'passwords:update': ({ core }, p) => core.passwords.update(p.id, p),
  'passwords:remove': ({ core }, p) => core.passwords.remove(p.id),
  'passwords:never': ({ core }, p) => {
    const o = loginOrigin(p.origin)
    if (o) core.passwords.setNever(o, p.on)
  },
  'passwords:sources': () => passwordImportSources(),
  'passwords:importBrowser': ({ core }, p) => importBrowserPasswords(core.passwords, p),
  'passwords:importCsv': ({ w, core }, p) => importCsv(core.passwords, w.win, { trash: p.trash, path: process.env.LUMEN_TEST ? process.env.LUMEN_TEST_PASSWORD_CSV : undefined }),
  'onboarding:finish': ({ w, core }) => {
    core.setSettings({ startup: { onboardingDone: true } })
    for (const t of core.model.tabs.filter((x) => x.url === WELCOME_URL)) w.closeTab(t.id, 'close')
  },
}

function isDefaultBrowser(): boolean {
  return app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https')
}

/** Only meaningful in a packaged build; dev builds cannot be the default browser. Reports what really happened. */
function setDefaultBrowser(): import('../shared/onboarding').DefaultBrowserResult {
  if (!app.isPackaged) return { ok: false, isDefault: false, message: 'Only the installed app can be your default browser.' }
  const called = app.setAsDefaultProtocolClient('http') && app.setAsDefaultProtocolClient('https')
  const isDefault = isDefaultBrowser()
  if (isDefault) return { ok: true, isDefault, message: 'Lumen is now your default browser.' }
  return {
    ok: false,
    isDefault,
    message: called
      ? 'Not confirmed yet. Your system may be waiting for you to approve it (System Settings, Desktop & Dock, Default web browser).'
      : 'Your system declined the change. You can choose Lumen in System Settings, Desktop & Dock, Default web browser.',
  }
}

function siteInfo({ w, core }: Ctx, tabId?: string): InvokeMap['siteinfo:get'][1] {
  const tab = core.model.getTab(tabId ?? core.model.activeTabId ?? '')
  const wcId = tab ? w.liveOrActive(tab.id)?.wc.id : undefined
  return buildSiteInfo({
    url: tab?.url ?? '',
    blocked: wcId !== undefined ? (privacy?.blockedOnPage(wcId) ?? 0) : 0,
    adblockEnabled: core.settings.privacy.adblock,
    exceptions: core.settings.privacy.adblockExceptions,
  })
}

export interface PrivacyHandlers {
  blockedOnPage(webContentsId: number): number
  adblockStatus(): { enabled: boolean; ready: boolean; error?: string; blockedTotal: number }
  clearData(opts: InvokeMap['data:clear'][0]): Promise<void>
  chooseDirectory(w: BrowserWindowController): Promise<string | null>
  listPermissions(): InvokeMap['permissions:list'][1]
  setPermission(origin: string, permission: PromptKind, decision: PermissionDecision): void
  removePermission(origin: string, permission: PromptKind): void
  clearPermissions(): void
  /** Wipe cookies/storage/cache of a deleted profile's session. */
  eraseProfileData(partition: string): Promise<void>
}

let privacy: PrivacyHandlers | null = null

export interface DownloadHandlers {
  list(): InvokeMap['downloads:list'][1]
  open(id: string, confirmed: boolean): Promise<InvokeMap['downloads:open'][1]>
  show(id: string): void
  cancel(id: string): void
  retry(id: string): void
  remove(id: string): void
  clear(): void
}
let downloads: DownloadHandlers | null = null

export interface PaletteHandlers {
  index(): import('../shared/palette').PaletteIndex
  suggest(query: string): Promise<string[]>
}
let paletteHandlers: PaletteHandlers | null = null

export function registerIpc(
  core: AppCore,
  findWindow: (sender: Electron.WebContents) => BrowserWindowController | null,
  windows: () => Iterable<BrowserWindowController>,
  privacyHandlers?: PrivacyHandlers,
  palette?: PaletteHandlers,
  downloadHandlers?: DownloadHandlers,
): void {
  privacy = privacyHandlers ?? null
  downloads = downloadHandlers ?? null
  paletteHandlers = palette ?? null
  // Right-panel frame renderer: validated by PanelHost.handleInvoke (zod), sender must be a panel frame.
  for (const channel of PANEL_INVOKE_CHANNELS) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, payload: unknown) => {
      const w = [...windows()].find((x) => x.ownsPanelFrame(event.sender))
      if (!w) throw new Error(`IPC ${channel}: unknown sender`)
      return w.panels.handleInvoke(channel, payload, event.sender.id)
    })
  }
  // Media Session state from tab/panel pages (isolated-world preload). Unknown senders are ignored.
  ipcMain.on(MEDIA_STATE_CHANNEL, (event, payload: unknown) => {
    for (const w of windows()) {
      const src = w.mediaSourceFor(event.sender.id)
      if (src) {
        // Only the page's main frame may report (subframes/ads can't spoof Now Playing).
        if (event.senderFrame && event.senderFrame !== event.sender.mainFrame) return
        w.media.report(src.source, payload, src.title)
        return
      }
    }
  })

  // Two-finger swipe back/forward from a tab page's media preload (third raw channel, same sender rules as media).
  const navSwipeMsg = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('progress'), dir: z.enum(['back', 'forward']), amount: z.number().finite().min(0).max(1) }),
    z.object({ kind: z.literal('end'), dir: z.enum(['back', 'forward']), commit: z.boolean() }),
  ])
  ipcMain.on(NAV_SWIPE_CHANNEL, (event, payload: unknown) => {
    if (event.senderFrame && event.senderFrame !== event.sender.mainFrame) return
    const msg = navSwipeMsg.safeParse(payload)
    if (!msg.success) return
    for (const w of windows()) {
      const src = w.mediaSourceFor(event.sender.id)
      if (src) {
        if (src.source.kind === 'tab') w.navSwipe(src.source.id, msg.data)
        return
      }
    }
  })

  // Built-in passwords from a tab page's media preload (raw channels, same sender rules as nav-swipe: tab main
  // frames only). The origin used is the frame's real URL in main, never anything the page sends.
  const rectSchema = z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().finite().min(0).max(10_000), height: z.number().finite().min(0).max(10_000) })
  const pwFieldMsg = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('focus'), field: z.enum(['username', 'password']), rect: rectSchema }),
    z.object({ kind: z.literal('blur') }),
    z.object({ kind: z.literal('input') }),
  ])
  const pwSubmitMsg = z.object({ username: z.string().max(PW_MAX_USERNAME), password: z.string().min(1).max(PW_MAX_PASSWORD) })
  const tabSource = (event: Electron.IpcMainEvent) => {
    if (event.senderFrame && event.senderFrame !== event.sender.mainFrame) return null
    for (const w of windows()) {
      const src = w.mediaSourceFor(event.sender.id)
      if (src) return src.source.kind === 'tab' ? { w, tabId: src.source.id } : null
    }
    return null
  }
  ipcMain.on(PW_FIELD_CHANNEL, (event, payload: unknown) => {
    const msg = pwFieldMsg.safeParse(payload)
    const src = msg.success ? tabSource(event) : null
    if (src && msg.success) src.w.passwordField(src.tabId, msg.data)
  })
  ipcMain.on(PW_SUBMIT_CHANNEL, (event, payload: unknown) => {
    const msg = pwSubmitMsg.safeParse(payload)
    const src = msg.success ? tabSource(event) : null
    if (src && msg.success) src.w.passwordSubmitted(src.tabId, msg.data)
  })

  for (const channel of Object.keys(handlers) as InvokeChannel[]) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, payload: unknown) => {
      // Web content and extension pages never get Lumen's UI API, whatever else is true of the sender.
      if (isUntrustedUiSender({ inWebSession: isWebSession(event.sender.session), url: event.sender.getURL(), frameUrl: event.senderFrame?.url }))
        throw new Error(`IPC ${channel}: not available to web content`)
      // The right-panel frame (our own UI, not web content) may read state, so it follows the theme.
      // It gets no other UI channel.
      if (channel === 'state:get') {
        const pw = [...windows()].find((x) => x.ownsPanelFrame(event.sender))
        if (pw) return pw.snapshot()
      }
      const w = findWindow(event.sender)
      if (!w || !w.isUiSender(event.sender)) throw new Error(`IPC ${channel}: unknown sender`)
      const parsed = schemas[channel].safeParse(payload)
      if (!parsed.success) throw new Error(`IPC ${channel}: invalid payload`)
      return (handlers[channel] as Handler<typeof channel>)({ w, core }, parsed.data as never)
    })
  }
}

/** Profile of the asking window's active Space (Personal when the Space is private or unknown). */
function activeProfileId(w: BrowserWindowController, core: AppCore): string {
  const space = core.model.getSpace(core.model.activeSpaceId ?? '')
  void w
  return (space && !space.private && profileRegistry().byPartition(space.partition)?.id) || 'personal'
}
