import { afterEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  send: vi.fn(),
  invoke: vi.fn(async () => 'result'),
  on: vi.fn(),
  removeListener: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: {
    send: electron.send,
    invoke: electron.invoke,
    on: electron.on,
    removeListener: electron.removeListener
  }
}))

async function loadPreload(contextIsolated = true) {
  vi.resetModules()
  Object.defineProperty(process, 'contextIsolated', { value: contextIsolated, configurable: true })
  return (await import('./index')).orbitAPI
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('preload', () => {
  it('exposes the Orbit API under window.orbit', async () => {
    const api = await loadPreload()
    expect(electron.exposeInMainWorld).toHaveBeenCalledWith('orbit', api)
  })

  it('refuses to run without context isolation', async () => {
    await expect(loadPreload(false)).rejects.toThrow('Orbit requires context isolation')
  })

  it('maps methods to their IPC channels', async () => {
    const api = await loadPreload()

    api.ready()
    api.navigate('a')
    api.openURL('https://a.test/')
    api.openURL('https://a.test/', 'new-tab')
    api.back()
    api.forward()
    api.reload()
    api.stop()
    api.newTab()
    api.closeTab('t')
    api.switchTab('t')
    api.moveTab('t', 2)
    api.showTabMenu('t')
    api.setChromeHeight(90)
    api.showAppMenu(1, 2)
    api.resetZoom()
    api.find({ text: 'x', forward: true, findNext: false })
    api.stopFind()
    api.respondToPermission('p', true, false)
    api.querySuggestions('x', { x: 0, y: 0, width: 1, height: 1 })
    api.selectSuggestion(1)
    api.hideSuggestions()
    api.toggleSidebar('history')
    api.closeSidebar()

    expect((electron.send.mock.calls as unknown[][]).map(([channel]) => channel)).toEqual([
      'browser:ready',
      'browser:navigate',
      'browser:open-url',
      'browser:open-url',
      'browser:back',
      'browser:forward',
      'browser:reload',
      'browser:stop',
      'tabs:new',
      'tabs:close',
      'tabs:switch',
      'tabs:move',
      'tabs:context-menu',
      'chrome:height',
      'chrome:app-menu',
      'zoom:reset',
      'find:query',
      'find:stop',
      'permission:respond',
      'suggestions:query',
      'suggestions:select',
      'suggestions:hide',
      'sidebar:toggle',
      'sidebar:close'
    ])
    expect(electron.send).toHaveBeenCalledWith('browser:open-url', 'https://a.test/', 'current')

    await api.getSidebarPanel()
    await api.getBookmarks()
    await api.addBookmark({ url: 'https://a.test/', title: 'A', favicon: null })
    await api.removeBookmark('b')
    await api.getHistory()
    await api.removeHistoryEntry('h')
    await api.clearHistory()
    await api.getDownloads()
    await api.downloadAction('d', 'open')
    await api.clearFinishedDownloads()
    await api.getSettings()
    await api.updateSettings({ searchEngine: 'bing' })
    await api.getSitePermissions()
    await api.removeSitePermission('https://a.test', 'geolocation')

    expect((electron.invoke.mock.calls as unknown[][]).map(([channel]) => channel)).toEqual([
      'sidebar:get-panel',
      'bookmarks:get',
      'bookmarks:add',
      'bookmarks:remove',
      'history:get',
      'history:remove',
      'history:clear',
      'downloads:get',
      'downloads:action',
      'downloads:clear-finished',
      'settings:get',
      'settings:update',
      'permissions:list',
      'permissions:remove'
    ])
  })

  it('subscribes to known events only and can unsubscribe', async () => {
    const api = await loadPreload()
    const callback = vi.fn()

    const stop = api.on('browser:state', callback)
    const listener = (electron.on.mock.calls[0] as unknown[])[1] as (...args: unknown[]) => void
    listener({}, { url: 'x' })
    expect(callback).toHaveBeenCalledWith({ url: 'x' })

    stop()
    expect(electron.removeListener).toHaveBeenCalledWith('browser:state', listener)

    expect(() => api.on('secret:channel' as never, callback)).toThrow('Unknown event channel')
  })
})
