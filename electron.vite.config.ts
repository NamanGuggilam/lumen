import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          chrome: resolve(__dirname, 'src/renderer/chrome.html'),
          overlay: resolve(__dirname, 'src/renderer/overlay.html'),
          gallery: resolve(__dirname, 'src/renderer/gallery.html'),
        },
      },
    },
  },
})
