// Reproduce: mkdir /tmp/ext-eval && cd /tmp/ext-eval && npm i electron-chrome-extensions@4.10.0 electron-chrome-web-store@0.13.0, copy this file there as main.js,
// then run <lumen>/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron main.js (throwaway profile in ./profile). Probes use CDP on port 9444.
// Throwaway Phase 7 evaluation harness (not Lumen code). Runs under Lumen's castLabs Electron.
const { app, session, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const { ElectronChromeExtensions } = require('electron-chrome-extensions')
const { installExtension } = require('electron-chrome-web-store')

const OUT = path.join(__dirname, 'out')
fs.mkdirSync(OUT, { recursive: true })
app.setPath('userData', path.join(__dirname, 'profile'))
app.commandLine.appendSwitch('remote-debugging-port', '9444')

const IDS = {
  bitwarden: 'nngceckbapebfimnlniiiahkandclblb',
  onepassword: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa',
  darkreader: 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
  grammarly: 'kbfnbcaeplbcioakkpcpgfkobkghlhen',
  reactdevtools: 'fmkadmapgofadopljbjfkapdkoienihi',
  tonegenerator: 'aokfecficmehhlmjaaojhngplabgjife',
  scribbr: 'epbobagokhieoonfplomdklollconnkl',
  nordvpn: 'fjoaledfpmneenckfbpdfhkmimnjocfa',
  cleanyoutube: 'kalhfjomailhflienkfajocjodgjipie',
}

const PAGE = `<!doctype html><html><head><title>Eval</title><style>body{background:#fff;color:#000;font:16px sans-serif}</style></head>
<body><h1>Extension eval page</h1>
<form id=login action="/login" method=post><input id=user name=username autocomplete=username placeholder=Email>
<input id=pass type=password name=password autocomplete=current-password placeholder=Password><button>Sign in</button></form>
<textarea id=ta rows=5 cols=60>This are a sentence with a error.</textarea>
<div contenteditable=true id=ce>Another sentense here.</div>
<script>window.__React_probe = 1</script></body></html>`

const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); fs.appendFileSync(path.join(OUT, 'log.txt'), s + '\n') }

app.whenReady().then(async () => {
  fs.writeFileSync(path.join(OUT, 'log.txt'), '')
  const ses = session.fromPartition('persist:eval')
  // Like Lumen: an always-on webRequest listener on the session (ad blocker / client hints).
  if (process.env.WITH_WEBREQUEST !== '0') ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (d, cb) => cb({ requestHeaders: d.requestHeaders }))
  const extensions = new ElectronChromeExtensions({
    session: ses,
    license: 'GPL-3.0',
    createTab: async (details) => {
      const w = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true } })
      if (details.url) w.loadURL(details.url)
      extensions.addTab(w.webContents, w)
      log('[createTab]', details.url)
      return [w.webContents, w]
    },
  })
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(PAGE) }).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  const pageUrl = `http://127.0.0.1:${server.address().port}/`

  const results = {}
  for (const [key, id] of Object.entries(IDS)) {
    try {
      const ext = await installExtension(id, { session: ses })
      const m = ext.manifest
      results[key] = { installed: true, name: ext.name, version: m.version, mv: m.manifest_version, popup: m.action?.default_popup ?? m.browser_action?.default_popup ?? null,
        perms: [...(m.permissions ?? []), ...(m.optional_permissions ?? [])], content: (m.content_scripts ?? []).map((c) => c.matches).flat().slice(0, 4),
        devtools: m.devtools_page ?? null, background: m.background?.service_worker ?? m.background?.page ?? m.background?.scripts ?? null }
    } catch (e) {
      results[key] = { installed: false, error: String(e && e.message || e).slice(0, 300) }
    }
    log('[install]', key, results[key])
  }
  fs.writeFileSync(path.join(OUT, 'install.json'), JSON.stringify(results, null, 1))

  // Main test tab
  const win = new BrowserWindow({ width: 1100, height: 800, show: true, webPreferences: { session: ses, sandbox: true, contextIsolation: true } })
  extensions.addTab(win.webContents, win)
  extensions.selectTab(win.webContents)
  log('[page]', pageUrl)
  await win.loadURL(pageUrl)
  await new Promise((r) => setTimeout(r, 6000))
  win.webContents.focus()
  await win.webContents.executeJavaScript(`document.getElementById('user').focus(); document.getElementById('ta').focus(); 1`)
  await new Promise((r) => setTimeout(r, 3000))
  const dom = await win.webContents.executeJavaScript(`(() => ({
    darkreaderStyles: document.querySelectorAll('style.darkreader, meta[name=darkreader]').length,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    grammarlyAttrs: document.querySelectorAll('[data-gramm], [data-gr-ext-installed], grammarly-desktop-integration, grammarly-extension').length,
    gramm: document.body.getAttribute('data-gr-ext-installed') ?? document.documentElement.getAttribute('data-gr-ext-installed'),
    bitwardenEls: document.querySelectorAll('[data-bwautofill], [class*=bitwarden], bit-inline-menu, [data-bwignore]').length + document.querySelectorAll('*').length,
    customEls: [...new Set([...document.querySelectorAll('*')].map(e => e.tagName.toLowerCase()).filter(t => t.includes('-')))],
    htmlAttrs: [...document.documentElement.attributes].map(a => a.name),
    bodyAttrs: [...document.body.attributes].map(a => a.name),
    reactHook: typeof window.__REACT_DEVTOOLS_GLOBAL_HOOK__,
  }))()`)
  log('[dom]', dom)
  await win.webContents.capturePage().then((img) => fs.writeFileSync(path.join(OUT, 'page.png'), img.toPNG()))
  fs.writeFileSync(path.join(OUT, 'dom.json'), JSON.stringify(dom, null, 1))

  // Popups: load each action popup in its own window, like an action click would.
  for (const [key, r] of Object.entries(results)) {
    if (!r.installed || !r.popup) continue
    const pw = new BrowserWindow({ width: 420, height: 600, show: true, webPreferences: { session: ses, sandbox: true, contextIsolation: true } })
    const errors = []
    pw.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(String(e.message).slice(0, 200)) })
    try {
      await pw.loadURL(`chrome-extension://${IDS[key]}/${r.popup}`)
      await new Promise((res) => setTimeout(res, 5000))
      const info = await pw.webContents.executeJavaScript(`({ title: document.title, text: (document.body?.innerText || '').replace(/\\s+/g, ' ').slice(0, 160), els: document.querySelectorAll('*').length, chrome: typeof chrome, action: typeof chrome?.action })`)
      r.popupResult = { ...info, errors: errors.slice(0, 5) }
      await pw.webContents.capturePage().then((img) => fs.writeFileSync(path.join(OUT, `popup-${key}.png`), img.toPNG()))
    } catch (e) {
      r.popupResult = { error: String(e).slice(0, 200), errors }
    }
    log('[popup]', key, r.popupResult)
    pw.close()
  }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1))
  for (const [key, id] of Object.entries(IDS)) {
    const e = (ses.extensions || ses).getExtension(id)
    log('[loaded-manifest]', key, e ? { hasNativeMessaging: (e.manifest.permissions || []).includes('nativeMessaging'), perms: e.manifest.permissions } : 'not loaded')
  }
  const sw = ses.serviceWorkers.getAllRunning()
  log('[service-workers-running]', Object.values(sw).map((w) => w.scope))
  if (process.env.OPEN_DEVTOOLS) { win.webContents.openDevTools({ mode: 'detach' }); await new Promise((r) => setTimeout(r, 5000)) }
  log('[ready] harness idle; inspect via CDP on 9444')
})
