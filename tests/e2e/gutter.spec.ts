/**
 * Gutter regression (2026-11-06): in auto-hide mode the frame between the window edge and the page card
 * must be plain glass. Nothing from a hidden sidebar or panel (text, icons, outlines, shadows) and no
 * hint "bar" may render in it. Captures the real composited window (all native views) with macOS
 * screencapture, then checks every row of each side gutter is uniform across the gutter's width:
 * a bar, a pill, a letter or an outline all break that. The gutter colour itself follows OS vibrancy
 * (the desktop behind the window), so rows may differ from each other; columns within a row may not.
 */
import { _electron as electron, expect, test, type ElectronApplication, type TestInfo } from '@playwright/test'
import { execSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.skip(process.platform !== 'darwin', 'composited-window capture uses macOS screencapture')
test.describe.configure({ mode: 'serial' })

const W = 1100
const H = 720
/** Max per-channel spread allowed across one gutter row (0–255). Text, a pill or an outline is far above this. */
const MAX_ROW_SPREAD = 12
const page = (t: string) => 'data:text/html,' + encodeURIComponent(`<title>${t}</title><body style="margin:0;background:#fff;font:40px system-ui;padding:40px">${t}</body>`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let winidBin = ''
test.beforeAll(() => {
  winidBin = join(mkdtempSync(join(tmpdir(), 'lumen-winid-')), 'winid')
  execSync(`swiftc -O scripts/winid.swift -o ${winidBin}`)
})

async function launch(theme: 'light' | 'dark'): Promise<ElectronApplication> {
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-gutter-')), LUMEN_START_URL: page('Wikipedia Innermost stable circular orbit') },
  })
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumen?.focused()), { timeout: 20_000 }).toBe(true)
  await app.evaluate(
    (_e, [theme, urls, W, H]) => {
      const L = (globalThis as any).__lumen
      L.core.setSettings({ appearance: { theme }, sidebar: { mode: 'auto' }, rightPanel: { mode: 'auto' } })
      for (const u of urls as string[]) L.core.model.createTab({ url: u, activate: false })
      const w = L.focused()
      w.win.setBounds({ x: 200, y: 120, width: W, height: H })
      w.testCursor = { x: (W as number) / 2, y: (H as number) / 2 }
    },
    [theme, ['Wikipedia Kerr metric', 'Black holes', 'GitHub NamanGuggilam', 'Hacker News'].map(page), W, H] as const,
  )
  await sleep(1500)
  return app
}

const cursor = (app: ElectronApplication, x: number) =>
  app.evaluate((_e, [x, y]) => {
    ;(globalThis as any).__lumen.focused().testCursor = { x, y }
  }, [x, H / 2] as const)

/** Capture the window, then measure both side gutters; crops are attached for review. */
async function measure(app: ElectronApplication, info: TestInfo, name: string): Promise<{ left: number; right: number }> {
  const file = info.outputPath(`${name}.png`)
  execSync(`screencapture -x -o -l$(${winidBin}) "${file}"`)
  expect(existsSync(file)).toBe(true)
  const r = await app.evaluate(
    ({ nativeImage }, [file, W, H, outBase]) => {
      const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs')
      const img = nativeImage.createFromPath(file as string)
      const { width, height } = img.getSize()
      const sf = width / (W as number)
      const inset = (globalThis as any).__lumen.core.settings.appearance.pageInset as number
      const bmp = img.toBitmap() // BGRA
      const spread = (x0: number, x1: number) => {
        let worst = 0
        for (let y = Math.round(60 * sf); y < height - Math.round(60 * sf); y += 2) {
          for (let c = 0; c < 3; c++) {
            let lo = 255
            let hi = 0
            for (let x = x0; x <= x1; x++) {
              const v = bmp[(y * width + x) * 4 + c]!
              if (v < lo) lo = v
              if (v > hi) hi = v
            }
            worst = Math.max(worst, hi - lo)
          }
        }
        return worst
      }
      // Inner columns only: skip the window's own edge pixel and the card's hairline.
      const lx0 = Math.round(1 * sf)
      const lx1 = Math.round((inset - 1) * sf) - 1
      const left = spread(lx0, lx1)
      const right = spread(width - 1 - lx1, width - 1 - lx0)
      // Zoomed crops of both gutters for the report.
      for (const [side, x] of [['left', 0], ['right', width - Math.round(28 * sf)]] as const) {
        const crop = img.crop({ x, y: Math.round(120 * sf), width: Math.round(28 * sf), height: Math.round(320 * sf) })
        fs.writeFileSync(`${outBase}-${side}-zoom.png`, crop.resize({ width: Math.round(28 * sf) * 4, quality: 'good' }).toPNG())
      }
      void H
      return { left, right }
    },
    [file, W, H, info.outputPath(name)] as const,
  )
  return r
}

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: hidden sidebars and panel leave both gutters plain in every hide path`, async ({}, info) => {
    test.setTimeout(120_000)
    const app = await launch(theme)
    try {
      const results: Record<string, { left: number; right: number }> = {}
      results.idle = await measure(app, info, `${theme}-idle`)
      await cursor(app, 60) // resting near the left edge: overlay primed off-screen
      await sleep(700)
      results.primedLeft = await measure(app, info, `${theme}-primed-left`)
      await cursor(app, 1) // reveal, then leave
      await sleep(1000)
      await cursor(app, W / 2)
      await sleep(1200)
      results.afterHideLeft = await measure(app, info, `${theme}-after-hide-left`)
      await cursor(app, W - 60) // right panel primed
      await sleep(700)
      results.primedRight = await measure(app, info, `${theme}-primed-right`)
      await cursor(app, W - 1)
      await sleep(1000)
      await cursor(app, W / 2)
      await sleep(1200)
      results.afterHideRight = await measure(app, info, `${theme}-after-hide-right`)
      // ⌘S cycle: hidden → peek → pinned → hidden (the docked sidebar's exit)
      for (let i = 0; i < 3; i++) {
        await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
        await sleep(700)
      }
      await sleep(800)
      results.afterCycle = await measure(app, info, `${theme}-after-cmd-s-cycle`)
      await info.attach('gutter-spreads.json', { body: JSON.stringify(results, null, 1), contentType: 'application/json' })
      for (const [state, r] of Object.entries(results)) {
        expect(r.left, `${state}: left gutter`).toBeLessThanOrEqual(MAX_ROW_SPREAD)
        expect(r.right, `${state}: right gutter`).toBeLessThanOrEqual(MAX_ROW_SPREAD)
      }
    } finally {
      await app.close()
    }
  })
}

test('the old pill hint would fail this check (the test can see a bar)', async ({}, info) => {
  const app = await launch('light')
  try {
    // Simulate the removed "bar inside the bar" in the gutter of the browser chrome view.
    await app.evaluate(() =>
      (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript(`(() => {
        const d = document.createElement('div')
        d.style.cssText = 'position:absolute;left:2px;top:52px;bottom:52px;width:4px;border-radius:999px;background:rgb(120 130 170);z-index:9'
        document.body.appendChild(d); return 1 })()`),
    )
    await sleep(500)
    const r = await measure(app, info, 'control-pill')
    expect(r.left).toBeGreaterThan(MAX_ROW_SPREAD)
  } finally {
    await app.close()
  }
})
