import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void

  class EventHub {
    listeners = new Map<string, Listener[]>()

    on(name: string, listener: Listener): void {
      const current = this.listeners.get(name) ?? []
      current.push(listener)
      this.listeners.set(name, current)
    }

    emit(name: string, ...args: unknown[]): void {
      for (const listener of this.listeners.get(name) ?? []) {
        listener(...args)
      }
    }
  }

  class FakeWebContents extends EventHub {
    url = ''
    title = ''
    loading = false
    closed = false
    windowOpenHandler: ((details: { url: string }) => unknown) | undefined
    canGoBack = false
    canGoForward = false
    navigationHistory = {
      canGoBack: vi.fn(() => this.canGoBack),
      canGoForward: vi.fn(() => this.canGoForward),
      goBack: vi.fn(),
      goForward: vi.fn()
    }
    send = vi.fn()
    loadURL = vi.fn(async (url: string) => {
      this.url = url
    })
    loadFile = vi.fn(async (file: string) => {
      this.url = file
    })
    reload = vi.fn()
    close = vi.fn(() => {
      this.closed = true
    })
    setWindowOpenHandler = vi.fn((handler: (details: { url: string }) => unknown) => {
      this.windowOpenHandler = handler
    })

    getURL(): string {
      return this.url
    }

    getTitle(): string {
      return this.title
    }

    isLoading(): boolean {
      return this.loading
    }
  }

  class FakeWebContentsView {
    static instances: FakeWebContentsView[] = []
    webContents = new FakeWebContents()
    bounds: Record<string, number> | undefined

    constructor(readonly options: { webPreferences: Record<string, unknown> }) {
      FakeWebContentsView.instances.push(this)
    }

    setBounds(bounds: Record<string, number>): void {
      this.bounds = bounds
    }
  }

  class FakeBrowserWindow extends EventHub {
    static instances: FakeBrowserWindow[] = []
    webContents = new FakeWebContents()
    childViews: FakeWebContentsView[] = []
    destroyed = false
    options: Record<string, unknown>
    contentView = {
      addChildView: vi.fn((view: FakeWebContentsView) => {
        this.childViews.push(view)
      }),
      removeChildView: vi.fn((view: FakeWebContentsView) => {
        this.childViews = this.childViews.filter((child) => child !== view)
      })
    }
    loadURL = vi.fn(async (url: string) => {
      this.webContents.url = url
    })
    loadFile = vi.fn(async (file: string) => {
      this.webContents.url = file
    })
    show = vi.fn()
    getContentSize = vi.fn((): [number, number] => [1200, 800])

    constructor(options: Record<string, unknown>) {
      super()
      this.options = options
      FakeBrowserWindow.instances.push(this)
    }

    isDestroyed(): boolean {
      return this.destroyed
    }

    close(): void {
      this.destroyed = true
      this.emit('closed')
    }

    static getAllWindows(): FakeBrowserWindow[] {
      return FakeBrowserWindow.instances.filter((window) => !window.destroyed)
    }
  }

  const app = new EventHub() as EventHub & {
    whenReady: () => Promise<void>
    quit: ReturnType<typeof vi.fn>
    getPath: (name: string) => string
  }
  app.whenReady = vi.fn(() => Promise.resolve())
  app.quit = vi.fn()
  app.getPath = vi.fn(() => '/tmp/orbit-test')

  const ipcListeners = new Map<string, Listener>()
  const ipcHandlers = new Map<string, Listener>()
  const ipcMain = {
    on: vi.fn((name: string, listener: Listener) => ipcListeners.set(name, listener)),
    handle: vi.fn((name: string, listener: Listener) => ipcHandlers.set(name, listener))
  }

  const services = {
    getBookmarks: vi.fn(async () => []),
    addBookmark: vi.fn(async () => []),
    removeBookmark: vi.fn(async () => []),
    addHistoryEntry: vi.fn(async () => null),
    getHistory: vi.fn(async () => []),
    removeHistoryEntry: vi.fn(async () => []),
    clearHistory: vi.fn(async () => undefined)
  }

  return {
    app,
    ipcMain,
    ipcListeners,
    ipcHandlers,
    services,
    FakeBrowserWindow,
    FakeWebContentsView,
    FakeWebContents,
    session: {
      defaultSession: {
        setPermissionRequestHandler: vi.fn(),
        setPermissionCheckHandler: vi.fn()
      }
    },
    electronApp: { setAppUserModelId: vi.fn() },
    optimizer: { watchWindowShortcuts: vi.fn() },
    is: { dev: false }
  }
})

vi.mock('electron', () => ({
  app: mocks.app,
  BrowserWindow: mocks.FakeBrowserWindow,
  WebContentsView: mocks.FakeWebContentsView,
  ipcMain: mocks.ipcMain,
  session: mocks.session
}))

vi.mock('@electron-toolkit/utils', () => ({
  electronApp: mocks.electronApp,
  optimizer: mocks.optimizer,
  is: mocks.is
}))

vi.mock('./services/bookmark-service', () => ({
  getBookmarks: mocks.services.getBookmarks,
  addBookmark: mocks.services.addBookmark,
  removeBookmark: mocks.services.removeBookmark
}))

vi.mock('./services/history-service', () => ({
  addHistoryEntry: mocks.services.addHistoryEntry,
  getHistory: mocks.services.getHistory,
  removeHistoryEntry: mocks.services.removeHistoryEntry,
  clearHistory: mocks.services.clearHistory
}))

async function startApp(): Promise<InstanceType<typeof mocks.FakeBrowserWindow>> {
  vi.resetModules()
  await import('./index')
  await Promise.resolve()
  return mocks.FakeBrowserWindow.instances.at(-1)!
}

const hostPlatform = process.platform

function emitIpc(name: string, sender: object, ...args: unknown[]): void {
  mocks.ipcListeners.get(name)?.({ sender }, ...args)
}

function handleIpc(name: string, sender: object, ...args: unknown[]): unknown {
  return mocks.ipcHandlers.get(name)?.({ sender }, ...args)
}

function currentTabIds(window: InstanceType<typeof mocks.FakeBrowserWindow>): string[] {
  const stateCall = window.webContents.send.mock.calls
    .filter(([channel]) => channel === 'browser:state')
    .at(-1)

  return (stateCall?.[1] as { tabs: { id: string }[] }).tabs.map((tab) => tab.id)
}

beforeEach(() => {
  Object.defineProperty(process, 'platform', {
    configurable: true,
    value: 'darwin'
  })
  mocks.ipcListeners.clear()
  mocks.ipcHandlers.clear()
  mocks.FakeBrowserWindow.instances.length = 0
  mocks.FakeWebContentsView.instances.length = 0
  mocks.app.listeners.clear()
  mocks.services.getBookmarks.mockResolvedValue([])
  mocks.services.addBookmark.mockResolvedValue([])
  mocks.services.removeBookmark.mockResolvedValue([])
  mocks.services.addHistoryEntry.mockResolvedValue(null)
  mocks.services.getHistory.mockResolvedValue([])
  mocks.services.removeHistoryEntry.mockResolvedValue([])
  mocks.services.clearHistory.mockResolvedValue(undefined)
  vi.clearAllMocks()
})

afterEach(() => {
  Object.defineProperty(process, 'platform', {
    configurable: true,
    value: hostPlatform
  })
})

describe('Orbit main process', () => {
  it('initializes a sandboxed window and denies browser permissions by default', async () => {
    const window = await startApp()
    const tab = mocks.FakeWebContentsView.instances[0]
    const mainPreferences = window.options.webPreferences as Record<string, unknown>

    expect(mocks.electronApp.setAppUserModelId).toHaveBeenCalledWith('com.orbit.browser')
    expect(mainPreferences).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    })
    expect(tab.options.webPreferences.sandbox).toBe(true)
    expect(mocks.session.defaultSession.setPermissionRequestHandler).toHaveBeenCalledOnce()
    expect(mocks.session.defaultSession.setPermissionCheckHandler).toHaveBeenCalledOnce()

    const permissionRequest =
      mocks.session.defaultSession.setPermissionRequestHandler.mock.calls[0][0]
    const callback = vi.fn()
    permissionRequest({}, 'geolocation', callback)
    expect(callback).toHaveBeenCalledWith(false)

    const permissionCheck = mocks.session.defaultSession.setPermissionCheckHandler.mock.calls[0][0]
    expect(permissionCheck({}, 'notifications')).toBe(false)
  })

  it('authorizes UI IPC callers and validates bookmark and history inputs', async () => {
    const window = await startApp()
    const remoteContents = new mocks.FakeWebContents()
    const bookmarkInput = {
      title: 'Example',
      url: 'https://example.com',
      favicon: null
    }

    await expect(handleIpc('bookmarks:get', remoteContents)).rejects.toThrow(
      'Unauthorized bookmark access.'
    )
    await expect(handleIpc('bookmarks:get', window.webContents)).resolves.toEqual([])
    await expect(handleIpc('bookmarks:add', remoteContents, bookmarkInput)).rejects.toThrow(
      'Unauthorized bookmark access.'
    )
    await expect(handleIpc('bookmarks:add', window.webContents, null)).rejects.toThrow(
      'Invalid bookmark data.'
    )
    await handleIpc('bookmarks:add', window.webContents, bookmarkInput)
    expect(mocks.services.addBookmark).toHaveBeenCalledWith(bookmarkInput)

    await expect(handleIpc('bookmarks:remove', window.webContents, '')).rejects.toThrow(
      'Invalid bookmark ID.'
    )
    await handleIpc('bookmarks:remove', window.webContents, 'bookmark-1')

    await expect(handleIpc('history:get', remoteContents)).rejects.toThrow(
      'Unauthorized history access.'
    )
    await expect(handleIpc('history:get', window.webContents)).resolves.toEqual([])
    await expect(handleIpc('history:remove', window.webContents, '')).rejects.toThrow(
      'Invalid history entry ID.'
    )
    await handleIpc('history:remove', window.webContents, 'visit-1')
    await handleIpc('history:clear', window.webContents)

    expect(mocks.services.removeBookmark).toHaveBeenCalledWith('bookmark-1')
    expect(mocks.services.removeHistoryEntry).toHaveBeenCalledWith('visit-1')
    expect(mocks.services.clearHistory).toHaveBeenCalledOnce()
  })

  it('normalizes navigation and routes browser controls only from the main UI', async () => {
    const window = await startApp()
    const tab = mocks.FakeWebContentsView.instances[0]
    const remoteContents = new mocks.FakeWebContents()
    const tabContents = tab.webContents

    emitIpc('browser:navigate', remoteContents, 'https://blocked.example')
    emitIpc('browser:navigate', window.webContents, 'x'.repeat(2049))
    emitIpc('browser:navigate', window.webContents, null)
    expect(tabContents.loadURL).toHaveBeenCalledTimes(1)

    emitIpc('browser:navigate', window.webContents, '  ')
    expect(tabContents.loadURL).toHaveBeenLastCalledWith('https://www.google.com')
    emitIpc('browser:navigate', window.webContents, 'http://example.com')
    expect(tabContents.loadURL).toHaveBeenLastCalledWith('http://example.com')
    emitIpc('browser:navigate', window.webContents, 'example.com')
    expect(tabContents.loadURL).toHaveBeenLastCalledWith('https://example.com')
    emitIpc('browser:navigate', window.webContents, 'localhost:3000/app')
    expect(tabContents.loadURL).toHaveBeenLastCalledWith('http://localhost:3000/app')
    emitIpc('browser:navigate', window.webContents, 'search for orbit')
    expect(tabContents.loadURL).toHaveBeenLastCalledWith(
      'https://www.google.com/search?q=search%20for%20orbit'
    )

    const stateMessageCount = window.webContents.send.mock.calls.length
    emitIpc('browser:ready', remoteContents)
    expect(window.webContents.send).toHaveBeenCalledTimes(stateMessageCount)
    emitIpc('browser:ready', window.webContents)
    expect(window.webContents.send).toHaveBeenCalledWith(
      'browser:state',
      expect.objectContaining({ activeTabId: expect.any(String) })
    )

    tabContents.canGoBack = true
    tabContents.canGoForward = true
    emitIpc('browser:back', window.webContents)
    emitIpc('browser:forward', window.webContents)
    emitIpc('browser:reload', window.webContents)
    expect(tabContents.navigationHistory.goBack).toHaveBeenCalledOnce()
    expect(tabContents.navigationHistory.goForward).toHaveBeenCalledOnce()
    expect(tabContents.reload).toHaveBeenCalledOnce()

    emitIpc('browser:new-tab', window.webContents)
    const tabs = mocks.FakeWebContentsView.instances
    expect(tabs).toHaveLength(2)
    const [firstTabId, secondTabId] = currentTabIds(window)
    emitIpc('browser:switch-tab', window.webContents, 'unknown-tab')
    emitIpc('browser:close-tab', window.webContents, {})
    emitIpc('browser:close-tab', window.webContents, 'missing')
    emitIpc('browser:switch-tab', window.webContents, firstTabId)
    expect(window.childViews).toContain(tabs[0])
    emitIpc('browser:close-tab', window.webContents, secondTabId)
    expect(tabs[1].webContents.closed).toBe(true)
    emitIpc('browser:close-tab', window.webContents, firstTabId)
    expect(tabs[0].webContents.closed).toBe(true)
    expect(mocks.FakeWebContentsView.instances).toHaveLength(3)
  })

  it('enforces web navigation policy, handles tab events, and opens valid popups as tabs', async () => {
    const window = await startApp()
    const tab = mocks.FakeWebContentsView.instances[0]
    const contents = tab.webContents
    const preventDefault = vi.fn()

    contents.emit('will-navigate', { preventDefault }, 'file:///private/secret')
    expect(preventDefault).toHaveBeenCalledOnce()
    contents.emit('will-navigate', { preventDefault }, 'https://example.com')
    expect(preventDefault).toHaveBeenCalledOnce()

    contents.title = 'Example'
    contents.emit('did-navigate', {}, 'file:///private/secret')
    expect(mocks.services.addHistoryEntry).not.toHaveBeenCalled()
    contents.emit('did-navigate', {}, 'https://example.com/')
    expect(mocks.services.addHistoryEntry).toHaveBeenCalledWith({
      url: 'https://example.com/',
      title: 'Example'
    })
    contents.emit('did-navigate-in-page')
    contents.emit('page-title-updated')
    contents.emit('did-start-loading')
    contents.emit('did-stop-loading')
    contents.emit('page-favicon-updated', {}, ['https://example.com/icon.png'])

    const popupResult = contents.windowOpenHandler?.({
      url: 'https://popup.example'
    })
    expect(popupResult).toEqual({ action: 'deny' })
    expect(mocks.FakeWebContentsView.instances).toHaveLength(2)
    const invalidPopup = contents.windowOpenHandler?.({
      url: 'javascript:alert(1)'
    })
    expect(invalidPopup).toEqual({ action: 'deny' })
    expect(mocks.FakeWebContentsView.instances).toHaveLength(2)

    const shortcutEvent = { preventDefault: vi.fn() }
    contents.emit('before-input-event', shortcutEvent, {
      type: 'char',
      key: 't',
      control: true,
      meta: true,
      alt: false
    })
    contents.emit('before-input-event', shortcutEvent, {
      type: 'keyDown',
      key: 'l',
      control: false,
      meta: true,
      alt: false
    })
    expect(window.webContents.send).toHaveBeenCalledWith('browser:focus-address')
    contents.emit('before-input-event', shortcutEvent, {
      type: 'keyDown',
      key: 'ArrowLeft',
      control: false,
      meta: false,
      alt: true
    })
    contents.emit('before-input-event', shortcutEvent, {
      type: 'keyDown',
      key: 'ArrowRight',
      control: false,
      meta: false,
      alt: true
    })
    contents.emit('before-input-event', shortcutEvent, {
      type: 'keyDown',
      key: 'Tab',
      control: true,
      meta: false,
      alt: false
    })
    contents.emit('before-input-event', shortcutEvent, {
      type: 'keyDown',
      key: 't',
      control: false,
      meta: true,
      alt: false
    })
    contents.emit('before-input-event', shortcutEvent, {
      type: 'keyDown',
      key: 'r',
      control: false,
      meta: true,
      alt: false
    })
    contents.emit('before-input-event', shortcutEvent, {
      type: 'keyDown',
      key: 'w',
      control: false,
      meta: true,
      alt: false
    })
    contents.emit('page-favicon-updated', {}, [])
    expect(shortcutEvent.preventDefault).toHaveBeenCalled()
  })

  it('opens and closes sidebars, lays them out, and reopens windows after activation', async () => {
    const window = await startApp()
    const remoteContents = new mocks.FakeWebContents()

    emitIpc('bookmarks:sidebar-toggle', remoteContents)
    expect(mocks.FakeWebContentsView.instances).toHaveLength(1)
    emitIpc('bookmarks:sidebar-toggle', window.webContents)
    const bookmarkSidebar = mocks.FakeWebContentsView.instances[1]
    expect(bookmarkSidebar.options.webPreferences).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    })
    expect(bookmarkSidebar.bounds).toEqual({
      x: 880,
      y: 140,
      width: 320,
      height: 660
    })

    emitIpc('bookmarks:sidebar-toggle', bookmarkSidebar.webContents)
    expect(window.childViews).not.toContain(bookmarkSidebar)
    emitIpc('bookmarks:sidebar-toggle', window.webContents)
    expect(window.childViews).toContain(bookmarkSidebar)

    emitIpc('history:sidebar-toggle', window.webContents)
    const historySidebar = mocks.FakeWebContentsView.instances[2]
    expect(window.childViews).toContain(historySidebar)
    expect(window.childViews).not.toContain(bookmarkSidebar)
    expect(historySidebar.bounds).toEqual({
      x: 840,
      y: 140,
      width: 360,
      height: 660
    })

    await expect(handleIpc('history:get', bookmarkSidebar.webContents)).rejects.toThrow(
      'Unauthorized history access.'
    )
    await expect(handleIpc('history:get', historySidebar.webContents)).resolves.toEqual([])
    emitIpc('history:sidebar-toggle', historySidebar.webContents)
    expect(window.childViews).not.toContain(historySidebar)
    emitIpc('history:sidebar-toggle', window.webContents)
    expect(window.childViews).toContain(historySidebar)

    window.getContentSize.mockReturnValue([200, 100])
    window.emit('resize')
    expect(historySidebar.bounds?.width).toBe(360)

    const before = mocks.FakeBrowserWindow.instances.length
    mocks.app.emit('activate')
    expect(mocks.FakeBrowserWindow.instances).toHaveLength(before)
    window.close()
    mocks.app.emit('activate')
    expect(mocks.FakeBrowserWindow.instances).toHaveLength(before + 1)

    const readyWindow = mocks.FakeBrowserWindow.instances.at(-1)!
    readyWindow.emit('ready-to-show')
    expect(readyWindow.show).toHaveBeenCalledOnce()

    const previousPlatform = process.platform
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: 'win32'
    })
    try {
      mocks.app.emit('window-all-closed')
      expect(mocks.app.quit).toHaveBeenCalledOnce()
    } finally {
      Object.defineProperty(process, 'platform', {
        configurable: true,
        value: previousPlatform
      })
    }

    const closedWindowSendCount = window.webContents.send.mock.calls.length
    readyWindow.close()
    mocks.FakeWebContentsView.instances[0].webContents.emit('did-stop-loading')
    window.emit('resize')
    emitIpc('browser:ready', window.webContents)
    expect(window.webContents.send).toHaveBeenCalledTimes(closedWindowSendCount)
  })

  it('loads app and sidebar pages from the dev server when configured', async () => {
    mocks.is.dev = true
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173')

    try {
      const window = await startApp()
      expect(window.loadURL).toHaveBeenCalledWith('http://localhost:5173')
      emitIpc('bookmarks:sidebar-toggle', window.webContents)
      expect(mocks.FakeWebContentsView.instances[1].webContents.loadURL).toHaveBeenCalledWith(
        'http://localhost:5173/bookmarks-sidebar.html'
      )
      emitIpc('history:sidebar-toggle', window.webContents)
      expect(mocks.FakeWebContentsView.instances[2].webContents.loadURL).toHaveBeenCalledWith(
        'http://localhost:5173/history.html'
      )
    } finally {
      vi.unstubAllEnvs()
      mocks.is.dev = false
    }
  })
})
