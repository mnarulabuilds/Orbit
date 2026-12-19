import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

const page = (name: string): string => resolve(__dirname, `src/renderer/${name}.html`)

/** Vite HMR needs a websocket; keep that exception out of production HTML. */
function allowDevWebSocketCsp(): Plugin {
  return {
    name: 'orbit-dev-csp',
    transformIndexHtml(html, context) {
      if (!context.server) return html
      return html.replace(/connect-src ([^;"]+)/g, (match, sources: string) =>
        sources.includes('ws://localhost:*') ? match : `connect-src ${sources} ws://localhost:*`
      )
    }
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [allowDevWebSocketCsp()],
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
