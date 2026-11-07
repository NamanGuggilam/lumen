// Dev tool: real-app screenshots of the Sigma-style sidebar (pinned), light + dark.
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
  await ev(`(w, core, arg) => {
    core.setSettings({ appearance: { theme: arg.theme }, sidebar: { mode: 'pinned' } })
    const m = core.model
    const mk = (title, extra = {}) => { const t = m.createTab({ url: arg.page(title), activate: false, ...extra }); m.renameTab(t.id, title); return t }
    const l1 = mk('arXiv'), l2 = mk('GitHub'), l3 = mk('Google Scholar')
    m.lockTab(l1.id); m.lockTab(l2.id); m.lockTab(l3.id)
    const a = mk('Gmail'), b = mk('Outlook'), c = mk('Classroom')
    m.createFolder({ name: 'Mail', tabIds: [a.id, b.id, c.id] })
    const p = mk('Black holes')
    mk('Penrose process', { parentId: p.id }); mk('ER = EPR', { parentId: p.id })
    mk('Desmos'); mk('Hacker News')
    for (const [name, color] of [['Reading', '#9a7fa8'], ['Research', '#5f8f8b']]) m.createSpace({ name, color })
  }`, { theme, page: undefined }).catch(async () => {
    // functions can't cross the bridge: inline the page helper instead
    await ev(`(w, core, theme) => {
      const page = (t) => 'data:text/html,' + encodeURIComponent('<meta charset="utf-8"><title>' + t + '</title><body style="font:15px system-ui;padding:40px;color:#444">' + t + '</body>')
      core.setSettings({ appearance: { theme }, sidebar: { mode: 'pinned' } })
      const m = core.model
      const mk = (title, extra = {}) => { const t = m.createTab({ url: page(title), activate: false, ...extra }); m.renameTab(t.id, title); return t }
      const l1 = mk('arXiv'), l2 = mk('GitHub'), l3 = mk('Google Scholar')
      m.lockTab(l1.id); m.lockTab(l2.id); m.lockTab(l3.id)
      const a = mk('Gmail'), b = mk('Outlook'), c = mk('Classroom')
      m.createFolder({ name: 'Mail', tabIds: [a.id, b.id, c.id] })
      const p = mk('Black holes')
      mk('Penrose process', { parentId: p.id }); mk('ER = EPR', { parentId: p.id })
      mk('Desmos'); mk('Hacker News')
      for (const [name, color] of [['Reading', '#9a7fa8'], ['Research', '#5f8f8b']]) m.createSpace({ name, color })
    }`, theme)
  })
  await ev('w => { w.testCursor = { x: 700, y: 400 }; w.win.setBounds({ ...w.win.getBounds(), width: 1280, height: 820 }) }')
  await sleep(2500)
  execSync(`screencapture -x -o -l$(${winid}) ${join(outDir, `sidebar-${theme}.png`)}`)
  await app.close()
}
console.log('done', outDir)
