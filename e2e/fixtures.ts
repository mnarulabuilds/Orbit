import {
  _electron as electron,
  test as base,
  expect,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/** A tiny local site so the tests never depend on the internet. */
export function startSite(): Promise<{ server: Server; origin: string }> {
  const pages: Record<string, string> = {
    '/': '<title>Orbit Test Home</title><h1>Home</h1><a id="next" href="/second">Second</a>',
    '/second': '<title>Second Page</title><p>orbit orbit</p>',
    '/popup':
      '<title>Popup Opener</title><a id="open" href="/second" target="_blank">open in new window</a>',
    '/notify':
      '<title>Notify</title><button id="ask" onclick="Notification.requestPermission().then(r => document.title = r)">ask</button>',
    '/ua': '<title>UA</title><script>document.title = navigator.userAgent</script>',
    '/file-link':
      '<title>File Link</title><a id="file" href="file:///etc/passwd">open local file</a>'
  }

  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname

    if (path === '/download') {
      response.writeHead(200, {
        'content-type': 'text/plain',
        'content-disposition': 'attachment; filename="orbit-test.txt"'
      })
      response.end('hello from orbit')
      return
    }

    const body = pages[path]
    response.writeHead(body ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
    response.end(body ?? '<title>Not found</title>')
  })

  return new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolvePromise({ server, origin: `http://127.0.0.1:${port}` })
    })
  })
}

export async function launchOrbit(home: string): Promise<ElectronApplication> {
  return electron.launch({
    // Launch the project folder so the app name matches `npm run dev`, with a
    // throwaway profile so tests never touch real browsing data.
    args: [resolve(__dirname, '..'), '--no-sandbox', `--user-data-dir=${join(home, 'profile')}`],
    env: {
      ...process.env,
      // On Linux this also keeps downloads inside the temporary folder.
      HOME: home,
      XDG_CONFIG_HOME: join(home, '.config')
    }
  })
}

/** The page for one of Orbit's own UI documents, such as "index" or "sidebar". */
export async function orbitPage(app: ElectronApplication, name: string): Promise<Page> {
  const matches = (page: Page): boolean => new URL(page.url()).pathname.endsWith(`/${name}.html`)

  await expect.poll(() => app.windows().some(matches), { timeout: 15_000 }).toBe(true)

  return app.windows().find(matches)!
}

export type ViewInfo = {
  url: string
  bounds: { x: number; y: number; width: number; height: number }
}

/** The views stacked in the first window, bottom to top, with their bounds. */
export function views(app: ElectronApplication): Promise<{ size: number[]; views: ViewInfo[] }> {
  return app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]

    return {
      size: window.getContentSize(),
      views: window.contentView.children.map((view) => ({
        url: (view as Electron.WebContentsView).webContents.getURL(),
        bounds: view.getBounds()
      }))
    }
  })
}

type Fixtures = {
  home: string
  site: { origin: string }
  orbit: ElectronApplication
  chrome: Page
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  home: async ({}, use) => {
    const home = await mkdtemp(join(tmpdir(), 'orbit-e2e-'))
    await mkdir(join(home, 'Downloads'))
    await use(home)
    await rm(home, { recursive: true, force: true })
  },
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, use) => {
    const { server, origin } = await startSite()
    await use({ origin })
    server.close()
  },
  orbit: async ({ home }, use) => {
    const app = await launchOrbit(home)
    await use(app)
    await app.close().catch(() => undefined)
  },
  chrome: async ({ orbit }, use) => {
    const page = await orbitPage(orbit, 'index')
    await page.waitForSelector('.tab')
    await use(page)
  }
})

export { expect }

export async function go(chrome: Page, address: string): Promise<void> {
  const input = chrome.locator('#address')
  await input.click()
  await input.fill(address)
  await input.press('Enter')
}

type Modifier = 'control' | 'meta' | 'shift' | 'alt'

/**
 * Presses a shortcut as a native key event. Playwright's own keyboard goes
 * through the DevTools protocol, which skips Electron's before-input-event
 * hook where Orbit handles its shortcuts.
 */
export async function shortcut(
  app: ElectronApplication,
  keyCode: string,
  modifiers: Modifier[] = []
): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow, webContents }, { keyCode, modifiers }) => {
      const target =
        webContents.getFocusedWebContents() ?? BrowserWindow.getAllWindows()[0]?.webContents

      if (!target) throw new Error('No focused web contents')

      target.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
      target.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    },
    { keyCode, modifiers }
  )
}

export const commandKey: Modifier = process.platform === 'darwin' ? 'meta' : 'control'
