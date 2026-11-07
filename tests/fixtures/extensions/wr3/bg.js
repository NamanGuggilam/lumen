// MV3 service-worker fixture: observation + (ignored) blocking + onAuthRequired provider.
importScripts('config.js')
const B = CFG.base
const report = (kind, d) => { if (d.url.includes('__report')) return; fetch(B + '/__report?' + new URLSearchParams({ kind: 'sw-' + kind, url: d.url, type: d.type })).catch(() => {}) }
fetch(B + '/__report?' + new URLSearchParams({ kind: 'sw-env', wr: String(chrome.webRequest.onBeforeRequest.addListener).slice(0, 40), id: typeof chrome.identity })).catch(() => {})
const F = { urls: ['http://127.0.0.1/*', 'http://localhost/*'] }
chrome.webRequest.onBeforeRequest.addListener((d) => { report('before', d) }, F)
chrome.webRequest.onCompleted.addListener((d) => report('completed', d), F)
// MV3 may not block: this must be ignored (the request still succeeds).
chrome.webRequest.onBeforeRequest.addListener((d) => (d.url.includes('/mv3-block') ? { cancel: true } : undefined), F, ['blocking'])
chrome.webRequest.onAuthRequired.addListener((d, cb) => cb({ authCredentials: { username: 'ext', password: 'secret' } }), F, ['asyncBlocking'])
