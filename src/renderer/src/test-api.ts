import { vi } from 'vitest'
import type { OrbitAPI } from '../../preload'
import type { EventChannel, EventChannels } from '../../shared/ipc'

/** A fake `window.orbit` for renderer tests, with a way to emit main-process events. */
export function createTestAPI(overrides: Partial<OrbitAPI> = {}) {
  const listeners = new Map<EventChannel, ((...args: unknown[]) => void)[]>()

  const api = {
    ready: vi.fn(),
    navigate: vi.fn(),
    openURL: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    reload: vi.fn(),
    stop: vi.fn(),
    newTab: vi.fn(),
    closeTab: vi.fn(),
    switchTab: vi.fn(),
    moveTab: vi.fn(),
    showTabMenu: vi.fn(),
    setChromeHeight: vi.fn(),
    showAppMenu: vi.fn(),
    resetZoom: vi.fn(),
    find: vi.fn(),
    stopFind: vi.fn(),
    respondToPermission: vi.fn(),
    querySuggestions: vi.fn(),
    selectSuggestion: vi.fn(),
    hideSuggestions: vi.fn(),
    toggleSidebar: vi.fn(),
    closeSidebar: vi.fn(),
    getSidebarPanel: vi.fn(async () => null),
    getBookmarks: vi.fn(async () => []),
    addBookmark: vi.fn(async () => []),
    removeBookmark: vi.fn(async () => []),
    getHistory: vi.fn(async () => []),
    removeHistoryEntry: vi.fn(async () => []),
    clearHistory: vi.fn(async () => undefined),
    getDownloads: vi.fn(async () => []),
    downloadAction: vi.fn(async () => undefined),
    clearFinishedDownloads: vi.fn(async () => undefined),
    getSettings: vi.fn(async () => ({
      searchEngine: 'google' as const,
      restoreSession: true,
      allowDevTools: false
    })),
    updateSettings: vi.fn(async (patch) => ({
      searchEngine: 'google' as const,
      restoreSession: true,
      allowDevTools: false,
      ...patch
    })),
    getSitePermissions: vi.fn(async () => []),
    removeSitePermission: vi.fn(async () => []),
    on: vi.fn((channel: EventChannel, callback: (...args: unknown[]) => void) => {
      listeners.set(channel, [...(listeners.get(channel) ?? []), callback])
      return () => undefined
    }),
    ...overrides
  } as unknown as OrbitAPI

  function emit<K extends EventChannel>(channel: K, ...args: EventChannels[K]): void {
    for (const listener of listeners.get(channel) ?? []) listener(...args)
  }

  return { api, emit, mocked: api as unknown as Record<keyof OrbitAPI, ReturnType<typeof vi.fn>> }
}

/** Lets pending promise chains finish; works with fake timers too. */
export async function settle(): Promise<void> {
  for (let index = 0; index < 10; index++) await Promise.resolve()
}

/** Renders the real markup of an Orbit page (without its scripts) into the test DOM. */
export async function loadPage(page: 'index' | 'sidebar' | 'suggestions' | 'error'): Promise<void> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const html = await readFile(join(__dirname, '..', `${page}.html`), 'utf-8')
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? ''

  document.body.className = ''
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '')
}
