import { defineConfig } from '@playwright/test'
// Smoke tests against the PACKAGED app (dist/mac-*/Lumen.app). Build with `LUMEN_KEEP_APP=1 npm run dist:mac` first.
export default defineConfig({ testDir: 'tests/packaged', timeout: 120_000, workers: 1, reporter: 'list' })
