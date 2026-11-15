import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, (...args: unknown[]) => void>()
  const sent: unknown[][] = []
  const invoked: unknown[][] = []
  const exposed = new Map<string, unknown>()

  return {
    listeners,
    sent,
    invoked,
    exposed,
    contextBridge: {
      exposeInMainWorld: vi.fn((key: string, value: unknown) => {
        exposed.set(key, value)
      })
    },
    ipcRenderer: {
      send: vi.fn((...args: unknown[]) => sent.push(args)),
      invoke: vi.fn((...args: unknown[]) => {
        invoked.push(args)
        return Promise.resolve([])
      }),
      on: vi.fn((name: string, listener: (...args: unknown[]) => void) => {
        listeners.set(name, listener)
      }),
      removeListener: vi.fn((name: string) => {
        listeners.delete(name)
      })
    }
  }
})

vi.mock('electron', () => ({
  contextBridge: mocks.contextBridge,
  ipcRenderer: mocks.ipcRenderer
}))

describe('preload browser API', () => {
  beforeEach(() => {
    mocks.sent.length = 0
    mocks.invoked.length = 0
    mocks.listeners.clear()
    mocks.exposed.clear()
    vi.clearAllMocks()
    Object.defineProperty(process, 'contextIsolated', {
      configurable: true,
      value: true
    })
  })

  it('exposes only the browser API and forwards browser commands', async () => {
    vi.resetModules()
    await import('./index')

    expect(mocks.contextBridge.exposeInMainWorld).toHaveBeenCalledTimes(1)
    const browser = mocks.exposed.get('browser') as Record<string, (...args: unknown[]) => unknown>

    browser.navigate('https://example.com')
    browser.back()
    browser.forward()
    browser.reload()
    browser.newTab()
    browser.closeTab('tab-1')
    browser.switchTab('tab-2')
    browser.requestState()
    browser.toggleBookmarksSidebar()
    browser.toggleHistorySidebar()

    expect(mocks.sent).toEqual([
      ['browser:navigate', 'https://example.com'],
      ['browser:back'],
      ['browser:forward'],
      ['browser:reload'],
      ['browser:new-tab'],
      ['browser:close-tab', 'tab-1'],
      ['browser:switch-tab', 'tab-2'],
      ['browser:ready'],
      ['bookmarks:sidebar-toggle'],
      ['history:sidebar-toggle']
    ])
    expect(mocks.exposed.has('electron')).toBe(false)
  })

  it('forwards bookmark and history requests', async () => {
    vi.resetModules()
    await import('./index')
    const browser = mocks.exposed.get('browser') as Record<string, (...args: unknown[]) => unknown>
    const bookmark = { title: 'Example', url: 'https://example.com', favicon: null }

    await browser.getBookmarks()
    await browser.addBookmark(bookmark)
    await browser.removeBookmark('bookmark-1')
    await browser.getHistory()
    await browser.removeHistoryEntry('history-1')
    await browser.clearHistory()

    expect(mocks.invoked).toEqual([
      ['bookmarks:get'],
      ['bookmarks:add', bookmark],
      ['bookmarks:remove', 'bookmark-1'],
      ['history:get'],
      ['history:remove', 'history-1'],
      ['history:clear']
    ])
  })

  it('subscribes to events and unregisters listeners', async () => {
    vi.resetModules()
    await import('./index')
    const browser = mocks.exposed.get('browser') as Record<string, (...args: unknown[]) => unknown>
    const stateCallback = vi.fn()
    const focusCallback = vi.fn()
    const sidebarCallback = vi.fn()
    const removeState = browser.onState(stateCallback) as () => void
    const removeFocus = browser.onFocusAddress(focusCallback) as () => void
    const removeSidebar = browser.onBookmarksSidebarState(sidebarCallback) as () => void

    mocks.listeners.get('browser:state')?.({}, { title: 'Example' })
    mocks.listeners.get('browser:focus-address')?.({})
    mocks.listeners.get('bookmarks:sidebar-state')?.({}, true)

    expect(stateCallback).toHaveBeenCalledWith({ title: 'Example' })
    expect(focusCallback).toHaveBeenCalledOnce()
    expect(sidebarCallback).toHaveBeenCalledWith(true)

    removeState()
    removeFocus()
    removeSidebar()

    expect(mocks.listeners.size).toBe(0)
    expect(mocks.ipcRenderer.removeListener).toHaveBeenCalledTimes(3)
  })

  it('refuses to expose APIs without context isolation', async () => {
    vi.resetModules()
    Object.defineProperty(process, 'contextIsolated', {
      configurable: true,
      value: false
    })

    await expect(import('./index')).rejects.toThrow('Orbit requires context isolation')
    expect(mocks.contextBridge.exposeInMainWorld).not.toHaveBeenCalled()
  })
})
