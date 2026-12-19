import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => (await import('../test/fake-electron')).electronModule)
const toolkit = vi.hoisted(() => ({ is: { dev: false } }))

vi.mock('@electron-toolkit/utils', () => ({
  is: toolkit.is,
  electronApp: { setAppUserModelId: vi.fn() }
}))
vi.mock('../../resources/icon.png?asset', () => ({ default: 'icon.png' }))

import { EventEmitter } from 'node:events'
import {
  FakeBrowserWindow,
  FakeSession,
  FakeWebContents,
  FakeWebContentsView,
  Menu,
  app,
  defaultSession,
  invokeFrom,
  popups,
  resetFakes,
  sendFrom,
  session
} from '../test/fake-electron'

type AppModule = typeof import('./app')

let profile = ''
let orbitApp: AppModule

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

async function start(): Promise<AppModule> {
  vi.resetModules()
  orbitApp = await import('./app')
  await orbitApp.startOrbit()
  return orbitApp
}

const firstWindow = (): FakeBrowserWindow => FakeBrowserWindow.instances[0]
const chromeOf = (window = firstWindow()): FakeWebContents => window.webContents
const tabsOf = (window = firstWindow()): FakeWebContents[] =>
  window.children
    .filter((view) => !view.options.webPreferences?.preload)
    .map((view) => view.webContents)

function sidebarOf(): FakeWebContents {
  sendFrom(chromeOf(), 'sidebar:toggle', 'bookmarks')
  return FakeWebContentsView.instances.find((view) => view.options.webPreferences?.preload)!
    .webContents
}

beforeEach(async () => {
  resetFakes()
  profile = await mkdtemp(join(tmpdir(), 'orbit-app-'))
  app.getPath.mockImplementation(() => profile)
  app.hasLock = true
  Object.defineProperty(process, 'platform', { value: 'linux' })
})

afterEach(async () => {
  app.emit('before-quit')
  vi.useRealTimers()
  vi.restoreAllMocks()
  await rm(profile, { recursive: true, force: true })
})

describe('startup', () => {
  it('opens a window and prepares the browser session', async () => {
    await start()

    expect(app.userAgentFallback).not.toMatch(/Electron|orbit\//)
    expect(Menu.setApplicationMenu).toHaveBeenCalledWith(null)
    expect(FakeBrowserWindow.instances).toHaveLength(1)
    expect(defaultSession.setPermissionRequestHandler).toHaveBeenCalled()
    expect(defaultSession.listenerCount('will-download')).toBe(1)
  })

  it('builds the macOS menu bar on macOS', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    await start()

    const menu = Menu.setApplicationMenu.mock.calls[0][0] as { template: { label?: string }[] }
    expect(menu.template[0].label).toBe('orbit')
  })

  it('shows the Orbit icon in the Dock during macOS development only', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    await start()
    expect(app.dock.setIcon).not.toHaveBeenCalled()

    app.emit('before-quit')
    resetFakes()
    toolkit.is.dev = true

    try {
      await start()
      expect(app.dock.setIcon).toHaveBeenCalledWith('icon.png')
    } finally {
      toolkit.is.dev = false
    }
  })

  it('quits when another instance is already running', async () => {
    app.hasLock = false
    await start()

    expect(app.quit).toHaveBeenCalled()
    expect(FakeBrowserWindow.instances).toHaveLength(0)
  })

  it('restores the previous session', async () => {
    await writeFile(
      join(profile, 'session.json'),
      JSON.stringify({
        windows: [
          { tabs: [{ url: 'https://a.test/' }, { url: 'https://b.test/' }], activeIndex: 1 },
          { tabs: [{ url: 'https://c.test/' }], activeIndex: 0 }
        ]
      })
    )

    await start()

    expect(FakeBrowserWindow.instances).toHaveLength(2)
    expect(tabsOf()[0].loadURL).toHaveBeenCalledWith('https://b.test/')
  })

  it('skips restoring when the setting is off', async () => {
    await writeFile(join(profile, 'settings.json'), JSON.stringify({ restoreSession: false }))
    await writeFile(
      join(profile, 'session.json'),
      JSON.stringify({ windows: [{ tabs: [{ url: 'https://a.test/' }], activeIndex: 0 }] })
    )

    await start()

    expect(tabsOf()[0].loadURL).toHaveBeenCalledWith('https://www.google.com/')
  })

  it('handles app lifecycle events', async () => {
    await start()
    const window = firstWindow()

    FakeBrowserWindow.focused = window
    app.emit('second-instance')
    expect(window.focus).toHaveBeenCalled()

    const contents = new EventEmitter()
    app.emit('web-contents-created', {}, contents)
    const attach = { preventDefault: vi.fn() }
    contents.emit('will-attach-webview', attach)
    expect(attach.preventDefault).toHaveBeenCalled()

    app.emit('activate')
    expect(FakeBrowserWindow.instances).toHaveLength(1)

    window.close()
    app.emit('activate')
    expect(FakeBrowserWindow.instances).toHaveLength(2)

    FakeBrowserWindow.focused = null
    FakeBrowserWindow.instances[1].close()
    app.emit('second-instance')
    expect(FakeBrowserWindow.instances).toHaveLength(3)

    app.emit('window-all-closed')
    expect(app.quit).toHaveBeenCalled()
  })
})

describe('IPC authorization', () => {
  it('lets the toolbar drive the browser', async () => {
    await start()
    const chrome = chromeOf()
    const [tab] = tabsOf()

    sendFrom(chrome, 'browser:navigate', 'example.com')
    expect(tab.loadURL).toHaveBeenLastCalledWith('https://example.com/')

    sendFrom(chrome, 'tabs:new')
    expect(tabsOf()).toHaveLength(1)
    expect(FakeWebContentsView.instances).toHaveLength(2)
  })

  it('ignores browser commands from web pages and the sidebar', async () => {
    await start()
    const [tab] = tabsOf()
    const sidebar = sidebarOf()

    sendFrom(tab, 'browser:navigate', 'evil.test')
    sendFrom(sidebar, 'browser:navigate', 'evil.test')
    sendFrom(new FakeWebContents(), 'tabs:new')

    expect(tab.loadURL).not.toHaveBeenCalledWith('https://evil.test/')
    expect(FakeWebContentsView.instances).toHaveLength(2)

    await expect(invokeFrom(tab, 'bookmarks:get')).rejects.toThrow('Unauthorized: bookmarks:get')
    await expect(invokeFrom(chromeOf(), 'history:get')).rejects.toThrow('Unauthorized: history:get')
    await expect(invokeFrom(tab, 'settings:update', { searchEngine: 'bing' })).rejects.toThrow(
      'Unauthorized'
    )
  })

  it('lets the sidebar open links, but only web links', async () => {
    await start()
    const [tab] = tabsOf()
    const sidebar = sidebarOf()

    sendFrom(sidebar, 'browser:open-url', 'https://ok.test/', 'current')
    expect(tab.loadURL).toHaveBeenLastCalledWith('https://ok.test/')

    sendFrom(sidebar, 'browser:open-url', 'file:///etc/passwd', 'current')
    sendFrom(sidebar, 'browser:open-url', 42, 'current')
    expect(tab.loadURL).toHaveBeenLastCalledWith('https://ok.test/')

    sendFrom(sidebar, 'browser:open-url', 'https://new.test/', 'new-tab')
    expect(FakeWebContentsView.instances.at(-1)?.webContents.loadURL).toHaveBeenCalledWith(
      'https://new.test/'
    )
  })

  it('validates payloads before using them', async () => {
    await start()
    const chrome = chromeOf()
    const [tab] = tabsOf()
    const calls = tab.loadURL.mock.calls.length

    sendFrom(chrome, 'browser:navigate', { url: 'x' })
    sendFrom(chrome, 'browser:navigate', 'a'.repeat(5000))
    sendFrom(chrome, 'tabs:close', 7)
    sendFrom(chrome, 'tabs:switch', '')
    sendFrom(chrome, 'tabs:move', 'id', 'far')
    sendFrom(chrome, 'tabs:context-menu', null)
    sendFrom(chrome, 'chrome:height', 'tall')
    sendFrom(chrome, 'chrome:app-menu', 1)
    sendFrom(chrome, 'sidebar:toggle', 'secrets')
    sendFrom(chrome, 'find:query', { text: 1 })
    sendFrom(chrome, 'permission:respond', 'id', 'yes', true)
    sendFrom(chrome, 'suggestions:query', 'x', { x: 'a' })
    sendFrom(chrome, 'suggestions:select', 'first')

    expect(tab.loadURL.mock.calls.length).toBe(calls)
    expect(tabsOf()).toHaveLength(1)

    const sidebar = sidebarOf()
    await expect(invokeFrom(chrome, 'bookmarks:add', { url: 5 })).rejects.toThrow(
      'Invalid bookmark data.'
    )
    await expect(invokeFrom(chrome, 'bookmarks:remove', '')).rejects.toThrow('Invalid bookmark ID.')
    await expect(invokeFrom(sidebar, 'history:remove', 3)).rejects.toThrow(
      'Invalid history entry ID.'
    )
    await expect(invokeFrom(sidebar, 'downloads:action', 'id', 'delete-all')).rejects.toThrow(
      'Invalid download action.'
    )
    await expect(invokeFrom(sidebar, 'settings:update', { searchEngine: 'evil' })).rejects.toThrow()
    await expect(invokeFrom(sidebar, 'permissions:remove', 1, 2)).rejects.toThrow(
      'Invalid permission.'
    )
  })
})

describe('toolbar and sidebar features', () => {
  it('handles toolbar messages', async () => {
    await start()
    const chrome = chromeOf()
    const [tab] = tabsOf()
    tab.canGoBackValue = true
    tab.canGoForwardValue = true

    sendFrom(chrome, 'browser:ready')
    expect(chrome.send).toHaveBeenCalledWith('browser:state', expect.any(Object))
    expect(chrome.send).toHaveBeenCalledWith('permission:prompts', [])

    sendFrom(chrome, 'browser:back')
    sendFrom(chrome, 'browser:forward')
    sendFrom(chrome, 'browser:reload')
    sendFrom(chrome, 'browser:stop')
    expect(tab.navigationHistory.goBack).toHaveBeenCalled()
    expect(tab.navigationHistory.goForward).toHaveBeenCalled()
    expect(tab.reload).toHaveBeenCalled()
    expect(tab.stop).toHaveBeenCalled()

    sendFrom(chrome, 'chrome:height', 100)
    expect(firstWindow().children[0].bounds.y).toBe(100)

    sendFrom(chrome, 'find:query', { text: 'hi', forward: true, findNext: false })
    expect(tab.findInPage).toHaveBeenCalledWith('hi', { forward: true, findNext: true })
    sendFrom(chrome, 'find:stop')
    expect(tab.stopFindInPage).toHaveBeenCalled()

    tab.zoomFactor = 2
    sendFrom(chrome, 'zoom:reset')
    expect(tab.zoomFactor).toBe(1)

    sendFrom(chrome, 'chrome:app-menu', 5, 6)
    expect(popups.at(-1)?.options).toMatchObject({ x: 5, y: 6 })

    sendFrom(chrome, 'tabs:new')
    const second = FakeWebContentsView.instances.at(-1)!.webContents
    const ids = (): string[] => {
      sendFrom(chrome, 'browser:ready')
      const state = chrome.send.mock.calls
        .filter(([channel]) => channel === 'browser:state')
        .at(-1)![1]
      return state.tabs.map((item: { id: string }) => item.id)
    }
    const [firstId, secondId] = ids()

    sendFrom(chrome, 'tabs:move', secondId, 0)
    expect(ids()).toEqual([secondId, firstId])
    sendFrom(chrome, 'tabs:switch', firstId)
    sendFrom(chrome, 'tabs:context-menu', firstId)
    expect(popups.length).toBeGreaterThan(1)
    sendFrom(chrome, 'tabs:close', secondId)
    expect(second.isDestroyed()).toBe(true)
  })

  it('shows suggestions from history and bookmarks', async () => {
    await start()
    const chrome = chromeOf()

    await invokeFrom(chrome, 'bookmarks:add', {
      url: 'https://cats.test/',
      title: 'Cats',
      favicon: null
    })
    sendFrom(chrome, 'suggestions:query', 'cat', { x: 1, y: 2, width: 300, height: 30 })
    await vi.waitFor(() =>
      expect(chrome.send).toHaveBeenCalledWith(
        'suggestions:state',
        expect.objectContaining({
          items: expect.arrayContaining([
            expect.objectContaining({ kind: 'bookmark', url: 'https://cats.test/' })
          ])
        })
      )
    )

    sendFrom(chrome, 'suggestions:select', 1)
    expect(chrome.send).toHaveBeenLastCalledWith(
      'suggestions:state',
      expect.objectContaining({ selectedIndex: 1 })
    )
    sendFrom(chrome, 'suggestions:hide')
    expect(chrome.send).toHaveBeenLastCalledWith('suggestions:state', {
      items: [],
      selectedIndex: -1
    })
  })

  it('serves and broadcasts bookmarks, history, settings and permissions', async () => {
    await start()
    const chrome = chromeOf()
    const sidebar = sidebarOf()
    const [tab] = tabsOf()

    const [bookmark] = (await invokeFrom(chrome, 'bookmarks:add', {
      url: 'https://a.test/',
      title: 'A',
      favicon: null
    })) as { id: string }[]
    expect(chrome.send).toHaveBeenCalledWith('bookmarks:changed', [
      expect.objectContaining({ url: 'https://a.test/' })
    ])
    expect(sidebar.send).toHaveBeenCalledWith('bookmarks:changed', expect.any(Array))
    expect(await invokeFrom(sidebar, 'bookmarks:get')).toHaveLength(1)
    expect(await invokeFrom(sidebar, 'bookmarks:remove', bookmark.id)).toEqual([])

    tab.url = 'https://visited.test/'
    tab.emit('did-navigate', {}, 'https://visited.test/')
    await vi.waitFor(async () => expect(await invokeFrom(sidebar, 'history:get')).toHaveLength(1))
    expect(sidebar.send).toHaveBeenCalledWith('history:changed')

    tab.emit('page-title-updated', {}, 'Visited')
    await vi.waitFor(async () =>
      expect(((await invokeFrom(sidebar, 'history:get')) as { title: string }[])[0].title).toBe(
        'Visited'
      )
    )

    const [entry] = (await invokeFrom(sidebar, 'history:get')) as { id: string }[]
    expect(await invokeFrom(sidebar, 'history:remove', entry.id)).toEqual([])
    await invokeFrom(sidebar, 'history:clear')

    expect(await invokeFrom(sidebar, 'settings:get')).toEqual({
      searchEngine: 'google',
      restoreSession: true,
      allowDevTools: false
    })
    expect(await invokeFrom(sidebar, 'settings:update', { searchEngine: 'bing' })).toMatchObject({
      searchEngine: 'bing'
    })
    expect(sidebar.send).toHaveBeenCalledWith(
      'settings:changed',
      expect.objectContaining({ searchEngine: 'bing' })
    )

    sendFrom(chrome, 'browser:navigate', 'kittens')
    expect(tab.loadURL).toHaveBeenLastCalledWith('https://www.bing.com/search?q=kittens')

    await writeFile(
      join(profile, 'site-permissions.json'),
      JSON.stringify([{ origin: 'https://a.test', permission: 'geolocation', decision: 'allow' }])
    )
    expect(await invokeFrom(sidebar, 'permissions:list')).toEqual([])
    expect(
      await invokeFrom(sidebar, 'permissions:remove', 'https://a.test', 'geolocation')
    ).toEqual([])

    expect(await invokeFrom(sidebar, 'sidebar:get-panel')).toBe('bookmarks')
    sendFrom(sidebar, 'sidebar:close')
    expect(await invokeFrom(sidebar, 'sidebar:get-panel')).toBeNull()

    expect(await invokeFrom(sidebar, 'downloads:get')).toEqual([])
    await invokeFrom(sidebar, 'downloads:clear-finished')
    await expect(invokeFrom(sidebar, 'downloads:action', 'missing', 'open')).rejects.toThrow(
      'Unknown download.'
    )
  })

  it('toggles the current page bookmark from the keyboard', async () => {
    await start()
    const chrome = chromeOf()
    const [tab] = tabsOf()
    tab.url = 'https://a.test/'
    tab.title = 'A'

    const press = (): void => {
      tab.emit(
        'before-input-event',
        { preventDefault: vi.fn() },
        {
          type: 'keyDown',
          key: 'd',
          control: true,
          meta: false,
          alt: false,
          shift: false
        }
      )
    }

    press()
    await vi.waitFor(async () => expect(await invokeFrom(chrome, 'bookmarks:get')).toHaveLength(1))
    press()
    await vi.waitFor(async () => expect(await invokeFrom(chrome, 'bookmarks:get')).toHaveLength(0))
  })

  it('asks for permissions and records the answer', async () => {
    await start()
    const chrome = chromeOf()
    const [tab] = tabsOf()
    tab.url = 'https://cam.test/'

    const request = defaultSession.setPermissionRequestHandler.mock.calls[0][0] as (
      ...args: unknown[]
    ) => void
    const callback = vi.fn()
    request(tab, 'geolocation', callback, { requestingUrl: 'https://cam.test/' })

    const prompts = chrome.send.mock.calls
      .filter(([channel]) => channel === 'permission:prompts')
      .at(-1)![1]
    expect(prompts[0]).toMatchObject({ origin: 'https://cam.test', permission: 'geolocation' })

    sendFrom(chrome, 'permission:respond', prompts[0].id, true, true)
    expect(callback).toHaveBeenCalledWith(true)

    await vi.waitFor(async () =>
      expect(JSON.parse(await readFile(join(profile, 'site-permissions.json'), 'utf-8'))).toEqual([
        { origin: 'https://cam.test', permission: 'geolocation', decision: 'allow' }
      ])
    )
  })

  it('reports download progress to sidebars and the toolbar badge', async () => {
    await start()
    const chrome = chromeOf()
    const sidebar = sidebarOf()

    const item = Object.assign(new EventEmitter(), {
      getFilename: () => 'file.zip',
      setSavePath: vi.fn(),
      getURL: () => 'https://files.test/file.zip',
      getTotalBytes: () => 10,
      getReceivedBytes: () => 0,
      isPaused: () => false
    })
    defaultSession.emit('will-download', {}, item)

    expect(sidebar.send).toHaveBeenCalledWith(
      'downloads:changed',
      expect.arrayContaining([expect.objectContaining({ filename: 'file.zip' })])
    )
    await flush()
    expect(chrome.send).toHaveBeenCalledWith(
      'browser:state',
      expect.objectContaining({ activeDownloads: 1 })
    )
  })

  it('runs toolbar menu actions, opening windows when needed', async () => {
    await start()
    const chrome = chromeOf()

    sendFrom(chrome, 'chrome:app-menu', 0, 0)
    const items = popups.at(-1)!.template as { label?: string; click?: () => void }[]
    items.find((item) => item.label === 'New Window')!.click!()
    expect(FakeBrowserWindow.instances).toHaveLength(2)

    FakeBrowserWindow.instances[0].close()
    FakeBrowserWindow.instances[1].close()
    items.find((item) => item.label === 'New Tab')!.click!()
    expect(FakeBrowserWindow.getAllWindows()).toHaveLength(1)

    FakeBrowserWindow.getAllWindows()[0].close()
    items.find((item) => item.label === 'New Private Window')!.click!()
    expect(session.fromPartition).toHaveBeenCalled()

    FakeBrowserWindow.getAllWindows()[0].close()
    items.find((item) => item.label === 'Find…')!.click!()
    expect(FakeBrowserWindow.getAllWindows()).toHaveLength(0)
  })
})

describe('private windows', () => {
  it('use their own session, skip history and clear data on close', async () => {
    const module = await start()
    const window = module.createWindow({ isPrivate: true })
    const privateSession = session.fromPartition.mock.results[0].value as FakeSession
    const browserWindow = FakeBrowserWindow.instances.at(-1)!
    const [tab] = tabsOf(browserWindow)

    expect(window.isPrivate).toBe(true)
    expect(privateSession.partition).toMatch(/^orbit-private-/)
    expect(privateSession.setPermissionRequestHandler).toHaveBeenCalled()

    tab.emit('did-navigate', {}, 'https://secret.test/')
    await flush()

    const sidebar = sidebarOf()
    expect(await invokeFrom(sidebar, 'history:get')).toEqual([])

    browserWindow.close()
    expect(privateSession.clearStorageData).toHaveBeenCalled()
  })
})

describe('session saving', () => {
  const savedSession = async (): Promise<unknown> =>
    JSON.parse(await readFile(join(profile, 'session.json'), 'utf-8'))

  it('saves open windows when quitting', async () => {
    await start()
    const [tab] = tabsOf()
    tab.url = 'https://keep.test/'

    app.emit('before-quit')
    app.emit('before-quit')

    expect(await savedSession()).toEqual({
      windows: [{ tabs: [{ url: 'https://keep.test/', isPinned: false }], activeIndex: 0 }]
    })
  })

  it('remembers the last window when it is closed', async () => {
    const module = await start()
    const [tab] = tabsOf()
    tab.url = 'https://last.test/'

    module.createWindow({ isPrivate: true })
    firstWindow().close()

    expect(await savedSession()).toEqual({
      windows: [{ tabs: [{ url: 'https://last.test/', isPinned: false }], activeIndex: 0 }]
    })
  })

  it('saves changes in the background while browsing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const module = await start()
    const second = module.createWindow()

    const [tab] = tabsOf()
    tab.url = 'https://one.test/'
    ;(second.activeTab!.contents as unknown as FakeWebContents).url = 'https://two.test/'
    second.scheduleState()

    await vi.advanceTimersByTimeAsync(1500)
    FakeBrowserWindow.instances[1].close()
    await vi.advanceTimersByTimeAsync(1500)
    vi.useRealTimers()

    await vi.waitFor(async () =>
      expect(await savedSession()).toEqual({
        windows: [{ tabs: [{ url: 'https://one.test/', isPinned: false }], activeIndex: 0 }]
      })
    )
  })
})
