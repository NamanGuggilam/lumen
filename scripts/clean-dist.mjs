// After packaging, keep only the final .dmg(s) in dist/ (the unpacked .app, blockmaps and builder
// metadata take hundreds of MB). Set LUMEN_KEEP_APP=1 to keep dist/mac-*/Lumen.app for testing.
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
const dist = 'dist'
for (const f of readdirSync(dist)) {
  const p = join(dist, f)
  if (f.endsWith('.dmg')) continue
  if (process.env.LUMEN_KEEP_APP && /^mac/.test(f) && statSync(p).isDirectory()) continue
  rmSync(p, { recursive: true, force: true })
}
console.log('dist/ now:', readdirSync(dist).join(', '))
