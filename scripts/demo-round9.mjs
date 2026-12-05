// Demo of the icon rail, tabs across the top, tab groups, folders and the Nebula style, in a throwaway profile
// (your real Lumen and its data are not touched). Local pages only. Close the window to end it.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'

function wav(seconds = 60) {
  const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40)
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(6 * Math.sin((i * 2 * Math.PI * 220) / rate))
  return b
}
const page = (title, body) => `<!doctype html><title>${title}</title><body style="font:17px/1.5 system-ui;max-width:640px;margin:60px auto;color:#222">${body}</body>`
const srv = createServer((q, r) => {
  const name = decodeURIComponent((q.url ?? '/').slice(1))
  if (name === 'a.wav') return void r.setHeader('content-type', 'audio/wav').end(wav())
  r.setHeader('content-type', 'text/html')
  if (name === 'music') return r.end(page('Demo music', '<h1>Demo music</h1><p>A quiet tone. Press play, then let the sidebar hide: the controls stay at the foot of the rail.</p><audio id=a src=/a.wav loop controls></audio><script>navigator.mediaSession.metadata = new MediaMetadata({ title: "Quiet tone", artist: "Lumen demo" })</script>'))
  if (name === 'mail') return r.end(page('(3) Inbox', '<h1>Inbox</h1><p>This page title starts with (3), so its icon shows a 3.</p>'))
  r.end(page(name || 'Welcome', `<h1>${name || 'Welcome'}</h1><h2>What to try</h2><p>Demo page. Try: right-click a tab in the top bar, click a group chip, click a folder in the left sidebar, move the mouse to the right edge.</p><h2>A second section</h2><p>The innermost stable circular orbit shrinks as the spin grows.</p><h3>A detail</h3><p>More text.</p>`))
})
await new Promise((res) => srv.listen(0, '127.0.0.1', res))
const base = `http://127.0.0.1:${srv.address().port}`
const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_TEST_REAL_CURSOR: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-demo-')), LUMEN_START_URL: `${base}/Welcome` } })
const ev = (src, arg) => app.evaluate((_e, a) => new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(globalThis.__lumen.focused(), globalThis.__lumen.core, a.arg), { src, arg })
await new Promise((r) => setTimeout(r, 2500))
await ev(`(w, core, base) => {
  const m = core.model
  const mk = (t) => m.createTab({ url: base + '/' + encodeURIComponent(t), activate: false, intoFolder: false }).id
  const a = mk('Kerr orbits'), b = mk('ISCO notes'), c = mk('arXiv paper')
  m.createFolder({ tabIds: [a, b], group: true, name: 'Research' })
  const d = mk('Calculus final'), e = mk('Practice problems')
  m.createFolder({ tabIds: [d, e], name: 'Math 25804', color: '#6b7f99' })
  const h = mk('Reading one'), i = mk('Reading two')
  const rl = m.createFolder({ tabIds: [h, i], name: 'Reading list' })
  m.setFolderCollapsed(rl.id, true)
  const sc = mk('Scratch tab')
  m.createTab({ url: base + '/Linked page', parentId: a, activate: false })
  m.createTab({ url: base + '/Second link', parentId: a, activate: false })
  w.media.report({ kind: 'tab', id: sc }, { title: 'Quiet tone', artist: 'Lumen demo', album: '', artworkUrl: '', playbackState: 'playing' })
  const l = mk('Calendar'); m.moveTab(l, { pinned: true, index: 0 })
  w.addFavorite({ url: base + '/mail', title: 'Mail' })
  w.panels.add(base + '/music', 'Demo music')
  w.panels.add(base + '/mail', 'Mail')
  w.panels.close()
  core.setSettings({ tabs: { layout: 'horizontal' }, sidebar: { mode: 'pinned' }, appearance: { style: 'nebula' } })
  w.win.show(); w.win.focus()
}`, base)
if (process.argv[2]) {
  const { writeFileSync } = await import('node:fs')
  const shot = async (name) => writeFileSync(`${process.argv[2]}-${name}.png`, Buffer.from(await ev(`async (w) => (await w.chrome.webContents.capturePage()).toPNG().toString('base64')`), 'base64'))
  for (const theme of ['light', 'dark']) {
    await ev(`(w, core, t) => core.setSettings({ appearance: { theme: t } })`, theme)
    await new Promise((r) => setTimeout(r, 900))
    await shot(theme)
  }
  await ev(`(w, core) => { core.setSettings({ appearance: { theme: 'light' } }); w.sendSidebarIntent({ kind: 'editSpace' }, { needsColumn: true }) }`)
  await new Promise((r) => setTimeout(r, 900))
  await shot('editor')
  await ev(`(w, core) => core.setSettings({ appearance: { theme: 'system' } })`)
}
console.log('demo ready')
await new Promise((res) => app.on('close', res))
srv.close()
