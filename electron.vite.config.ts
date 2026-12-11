import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          // Tab + panel pages: isolated-world Media Session reader (no API exposed to the page).
          media: resolve(__dirname, 'src/preload/media.ts'),
          // Extension pages + workers only (Phase 7b): never attached to web pages' sessions' tabs' views.
          extensionCompat: resolve(__dirname, 'src/preload/extensionCompat.ts'),
        },
      },
    },
  },
  renderer: {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          chrome: resolve(__dirname, 'src/renderer/chrome.html'),
          overlay: resolve(__dirname, 'src/renderer/overlay.html'),
          gallery: resolve(__dirname, 'src/renderer/gallery.html'),
          panel: resolve(__dirname, 'src/renderer/panel.html'),
          settings: resolve(__dirname, 'src/renderer/settings.html'),
          downloads: resolve(__dirname, 'src/renderer/downloads.html'),
          trail: resolve(__dirname, 'src/renderer/trail.html'),
          onboarding: resolve(__dirname, 'src/renderer/onboarding.html'),
        },
      },
    },
  },
})
