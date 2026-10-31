import { resolve } from 'path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          'bookmarks-sidebar': resolve(
            __dirname,
            'src/renderer/bookmarks-sidebar.html'
          ),
          'history': resolve(__dirname, 'src/renderer/history.html'),
        }
      }
    }
  }
})