// MV2 blocking webRequest fixture. Reports observations to the test server.
const B = CFG.base
const report = (kind, d) => { if (d.url.includes('__report')) return; new Image().src = B + '/__report?' + new URLSearchParams({ kind, url: d.url, type: d.type, tab: String(d.tabId), status: String(d.statusCode || '') }) }
const F = { urls: ['<all_urls>'] }
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.url.includes('__report')) return
  report('before', d)
  if (d.url.includes('/ext-block')) return { cancel: true }
  if (d.url.includes('/redir-src')) return { redirectUrl: B + '/redir-dst' }
  if (d.url.includes('/to-ad')) return { redirectUrl: B + '/ads/x.js' }
  if (d.url.includes('/slow')) return new Promise((r) => setTimeout(() => r({ cancel: true }), 30000))
}, F, ['blocking'])
chrome.webRequest.onBeforeSendHeaders.addListener((d) => {
  if (!d.url.includes('/echo-headers')) return
  const h = d.requestHeaders.filter((x) => !['user-agent', 'sec-ch-ua'].includes(x.name.toLowerCase()))
  h.push({ name: 'User-Agent', value: 'EvilBot/1' }, { name: 'Sec-CH-UA', value: '"Evil";v="1"' }, { name: 'X-Ext', value: 'yes' })
  return { requestHeaders: h }
}, F, ['blocking', 'requestHeaders', 'extraHeaders'])
chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (!d.url.includes('/echo-headers')) return
  return { responseHeaders: [...d.responseHeaders, { name: 'X-Ext-Resp', value: 'yes' }] }
}, F, ['blocking', 'responseHeaders'])
chrome.webRequest.onCompleted.addListener((d) => report('completed', d), F)
chrome.webRequest.onErrorOccurred.addListener((d) => report('error', d), F)
chrome.webRequest.onAuthRequired.addListener((d, cb) => cb({ authCredentials: { username: 'ext', password: 'secret' } }), F, ['asyncBlocking'])
