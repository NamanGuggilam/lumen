// Reads chrome.windows / chrome.tabs constants at TOP LEVEL (what 1Password's worker does).
importScripts('config.js')
const NONE = chrome.windows.WINDOW_ID_NONE
const TAB_NONE = chrome.tabs.TAB_ID_NONE
// webextension-polyfill (1Password) prefers the native `browser` alias, which must carry the same APIs.
const B_NONE = globalThis.browser ? browser.windows.WINDOW_ID_NONE : 'no-browser'
fetch(CFG.base + '/__report?' + new URLSearchParams({ kind: 'top', none: String(NONE), tabNone: String(TAB_NONE), browserNone: String(B_NONE), hasStorage: String(!!chrome.storage) })).catch(() => {})
