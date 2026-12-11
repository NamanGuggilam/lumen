// Compiles Lumen's small native helpers (macOS only) into resources/bin, from where electron-builder packs them.
// Needs only the Xcode Command Line Tools (swiftc). Skipped quietly elsewhere or when swiftc is missing.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

if (process.platform !== 'darwin') process.exit(0)
mkdirSync('resources/bin', { recursive: true })
try {
  execFileSync('swiftc', ['-O', 'native/lumen-calendar.swift', '-o', 'resources/bin/lumen-calendar'], { stdio: 'inherit' })
  console.log('built resources/bin/lumen-calendar')
} catch (e) {
  console.warn('native helpers not built (swiftc missing?): calendar Spaces will say the calendar is unavailable.', e.message)
}
