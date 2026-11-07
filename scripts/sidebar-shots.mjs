// Dev tool: real-app screenshots of the two-column sidebar (pinned), light + dark: colour-circle rail, URL pill,
// Favorites grid, locked tab with subpages, a folder.
// Usage: node scripts/sidebar-shots.mjs <outDir>   (needs `npm run build`; macOS only)
import { _electron as electron } from '@playwright/test'
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [outDir = 'docs/screenshots'] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const winid = join(tmpdir(), 'lumen-winid')
if (!existsSync(winid)) execSync(`swiftc -O scripts/winid.swift -o ${winid}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const page = (t) => `data:text/html,${encodeURIComponent(`<meta charset="utf-8"><title>${t}</title><body style="font:15px system-ui;padding:40px;color:#444">${t}</body>`)}`
for (const theme of ['light', 'dark']) {
  const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'sbshots-')), LUMEN_START_URL: page('Kerr–Newman ISCO notes') } })
  const ev = (src, a) => app.evaluate((_e, [s, a]) => { const L = globalThis.__lumen; return new Function('w', 'core', 'arg', `return (${s})(w, core, arg)`)(L?.focused(), L?.core, a) }, [src, a])
  while (!(await ev('w => !!w?.activeTab()').catch(() => false))) await sleep(100)
  await ev(`(w, core, theme) => {
    const page = (t) => 'data:text/html,' + encodeURIComponent('<meta charset="utf-8"><title>' + t + '</title><body style="font:15px system-ui;padding:40px;color:#444">' + t + '</body>')
    core.setSettings({ appearance: { theme }, sidebar: { mode: 'pinned' } })
    const m = core.model
    // Spaces get Lucide glyphs (stored as lucide:<name>)
    const icons = ['lucide:flask-conical', 'lucide:code', 'lucide:graduation-cap']
    m.spaces.filter((s) => !s.kind || s.kind === 'normal').forEach((s, i) => m.updateSpace(s.id, { icon: icons[i] }))
    const mk = (title, extra = {}) => { const t = m.createTab({ url: page(title), activate: false, ...extra }); m.renameTab(t.id, title); return t }
    const l1 = mk('Claude'), l2 = mk('Learn Anything'), l3 = mk('arXiv')
    m.lockTab(l1.id); m.lockTab(l2.id); m.lockTab(l3.id)
    // a new subpage goes first among its siblings: create them bottom-up
    mk('Nonlinear dynamics course', { parentId: l1.id })
    const active = mk('Kerr-Newman ISCO draft', { parentId: l1.id })
    mk('Theoretical Physics: notes', { parentId: l1.id })
    const a = mk('Gmail'), b = mk('Outlook'), c = mk('Classroom')
    m.createFolder({ name: 'Mail', tabIds: [a.id, b.id, c.id] })
    const p = mk('Black holes')
    mk('Penrose process', { parentId: p.id }); mk('ER = EPR', { parentId: p.id })
    mk('Desmos'); mk('Hacker News')
    for (const [name, color, icon] of [['Reading', '#8a9a7b', 'lucide:leaf'], ['Work', '#c2a878', 'lucide:briefcase']]) m.createSpace({ name, color, icon })
    m.activateSpace(m.spaces[0].id)
    m.activateTab(active.id)
    // Favorites (shared by the profile): swatch favicons so no network is needed.
    const sw = (h) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(' + h + ' 40% 52%)"/></svg>')
    const prof = core.favoriteProfileOf(m.activeSpaceId)
    ;[['Gmail', 'https://mail.google.com/', 10], ['Calendar', 'https://calendar.google.com/', 215], ['Notion', 'https://www.notion.so/', 0], ['Figma', 'https://www.figma.com/', 285], ['Reddit', 'https://www.reddit.com/', 18], ['GitHub', 'https://github.com/', 150]].forEach(([title, url, h]) => core.favorites.add(prof, { url, title, faviconUrl: sw(h) }))
  }`, theme)
  await ev('w => { w.testCursor = { x: 700, y: 400 }; w.win.setBounds({ ...w.win.getBounds(), width: 1280, height: 820 }) }')
  await sleep(2500)
  await ev(`(w, core) => core.model.updateTabMeta(core.model.activeTabId, { url: 'https://arxiv.org/abs/1306.0533' })`) // the URL pill shows the domain with a lock
  await sleep(500)
  execSync(`screencapture -x -o -l$(${winid}) ${join(outDir, `sidebar-${theme}.png`)}`)
  await app.close()
}
console.log('done', outDir)
