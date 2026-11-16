/** Gallery: the page tools card (⋯ by the address): normal page, translated page, Web Store page, new tab. */
import type { ExtensionInfo } from '../../../../shared/extensions'
import { PageToolsCard, type PageToolsActions, type PageToolsModel } from '../../overlay/PageTools'
import '../../extensions/extensions.css'

const noop = () => {}
const a: PageToolsActions = {
  run: noop,
  siteSettings: noop,
  zoom: noop,
  mute: noop,
  activateExtension: noop,
  getExtensions: noop,
  manageExtensions: noop,
  previewInstall: () => new Promise(() => {}),
  install: () => Promise.resolve({ ok: true }),
}
const tile = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 40% 48%)"/></svg>`)}`
const ext = (id: string, name: string, hue: number, extra: Partial<ExtensionInfo> = {}): ExtensionInfo => ({
  id: id.repeat(32),
  name,
  version: '1.0',
  icon: tile(hue),
  profileId: 'personal',
  enabled: true,
  pinned: false,
  allowPrivate: false,
  permissions: [],
  action: null,
  ...extra,
})
const KEYS: Record<string, string> = {
  'url.copy': '⇧⌘C', 'page.translate': '⌥⌘T', 'find.open': '⌘F', 'page.askClaude': '⇧⌘K', 'tab.readLater': '⇧⌘D', 'zoom.in': '⌘=', 'zoom.out': '⌘-', 'zoom.reset': '⌘0',
  'page.print': '⌘P', 'page.save': '⇧⌘S', 'downloads.open': '⇧⌘J', 'page.viewSource': '⌥⌘U', 'page.devtools': '⌥⌘I', 'settings.open': '⌘,',
}
const base: PageToolsModel = {
  url: 'https://arxiv.org/abs/2401.00001',
  translateFrom: null,
  muted: false,
  zoom: 100,
  extensions: [ext('a', 'Bitwarden', 210), ext('b', 'uBlock Origin', 0), ext('c', 'Zotero Connector', 20, { enabled: false })],
  storeId: null,
  shortcut: (id) => KEYS[id] ?? '',
}

export function PageToolsSection() {
  const box = { width: 300 }
  return (
    <div className="g-line" style={{ alignItems: 'flex-start' }}>
      <div style={box}>
        <PageToolsCard m={base} a={a} onDone={noop} />
      </div>
      <div style={box}>
        <PageToolsCard m={{ ...base, url: 'https://www-lemonde-fr.translate.goog/?_x_tr_sl=auto&_x_tr_tl=en', zoom: 125, muted: true }} a={a} onDone={noop} />
      </div>
      <div style={box}>
        <PageToolsCard m={{ ...base, url: 'https://chromewebstore.google.com/detail/dark-reader/' + 'e'.repeat(32), extensions: [], storeId: 'e'.repeat(32) }} a={a} onDone={noop} />
      </div>
      <div style={box}>
        <PageToolsCard m={{ ...base, url: '', extensions: [] }} a={a} onDone={noop} />
      </div>
    </div>
  )
}
