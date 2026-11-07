/**
 * electron-builder afterPack (Phase 8). Order matters (castLabs EVS wiki): on macOS the VMP signature must be
 * applied BEFORE Apple code signing; electron-builder signs after afterPack, and so does our ad-hoc fallback.
 *  1. VMP-sign the packaged app with castLabs EVS (production Widevine signature: Spotify full tracks).
 *     Skipped with a loud warning when the EVS client/account isn't set up (see docs/DRM-SETUP.md).
 *  2. No Developer ID configured (mac.identity: null): ad-hoc sign so it runs on Apple silicon.
 */
const { execFileSync } = require('node:child_process')
const { existsSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const os = require('node:os')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const appPath = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  // Electron's sample app ships in the castLabs dist; Lumen doesn't need it (remove before any signing).
  rmSync(join(appPath, 'Contents', 'Resources', 'default_app.asar'), { force: true })
  const py = join(process.env.LUMEN_EVS_VENV || join(os.homedir(), '.lumen-evs'), 'bin', 'python')

  if (process.env.LUMEN_SKIP_VMP) {
    console.log('  • VMP signing skipped (LUMEN_SKIP_VMP)')
  } else if (!existsSync(py)) {
    console.warn('  ⚠ VMP signing SKIPPED: EVS client not found. Widevine will use the development signature;')
    console.warn('    Spotify may refuse full tracks. Set up EVS (docs/DRM-SETUP.md) and rebuild.')
  } else {
    console.log('  • VMP signing (castLabs EVS) …')
    execFileSync(py, ['-m', 'castlabs_evs.vmp', '-n', 'sign-pkg', context.appOutDir], { stdio: 'inherit' })
    execFileSync(py, ['-m', 'castlabs_evs.vmp', '-n', 'verify-pkg', context.appOutDir], { stdio: 'inherit' })
  }

  const identity = context.packager.platformSpecificBuildOptions.identity
  if (identity === null || identity === undefined) {
    console.log('  • ad-hoc code signing (no Developer ID configured)')
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', appPath], { stdio: 'inherit' })
    execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' })
  }
}
