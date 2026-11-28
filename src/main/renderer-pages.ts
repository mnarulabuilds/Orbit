import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'

export type OrbitPage = 'index' | 'sidebar' | 'suggestions' | 'error'

type Query = Record<string, string>

function devServer(): string | null {
  return is.dev && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : null
}

function pageFile(page: OrbitPage): string {
  return join(__dirname, '../renderer', `${page}.html`)
}

/** The URL of an Orbit page, without a query string. */
export function orbitPageURL(page: OrbitPage): string {
  const server = devServer()
  return server ? new URL(`/${page}.html`, server).href : pathToFileURL(pageFile(page)).href
}

/** Loads a bundled Orbit page into a web contents, in dev or production. */
export function loadOrbitPage(
  contents: Electron.WebContents,
  page: OrbitPage,
  query: Query = {}
): Promise<void> {
  const server = devServer()

  if (server) {
    const url = new URL(`/${page}.html`, server)

    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)

    return contents.loadURL(url.href)
  }

  return contents.loadFile(pageFile(page), { query })
}

export type ErrorPageDetails = {
  url: string
  code: number
  description: string
}

export function isErrorPageURL(url: string): boolean {
  const base = orbitPageURL('error')
  return url === base || url.startsWith(`${base}?`) || url.startsWith(`${base}#`)
}

/** Reads the failed URL back out of an error page address. */
export function parseErrorPageURL(url: string): ErrorPageDetails | null {
  if (!isErrorPageURL(url)) return null

  const params = new URL(url).searchParams
  const failed = params.get('url')

  if (!failed) return null

  return {
    url: failed,
    code: Number(params.get('code') ?? 0) || 0,
    description: params.get('description') ?? ''
  }
}
