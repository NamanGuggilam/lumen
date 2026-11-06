// Dev tool: full-page screenshot of the design gallery. Usage: node scripts/gallery-shot.mjs <out.png>
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const out = process.argv[2] ?? 'gallery.png'
const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_GALLERY: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'gallery-')) } })
const page = await app.firstWindow()
await page.waitForSelector('.g-contrast div')
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(600)
await page.screenshot({ path: out, fullPage: true })
await app.close()
console.log('saved', out)
