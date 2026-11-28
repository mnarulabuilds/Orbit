import { resolve } from 'path'
import { defineConfig } from 'electron-vite'

const page = (name: string): string => resolve(__dirname, `src/renderer/${name}.html`)

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    build: {
      rollupOptions: {
        input: {
          index: page('index'),
          sidebar: page('sidebar'),
          suggestions: page('suggestions'),
          error: page('error')
        }
      }
    }
  }
})
