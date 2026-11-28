/**
 * A small in-memory stand-in for the parts of Electron that Orbit's main
 * process uses, so window and IPC logic can be unit tested without launching
 * Electron. End-to-end tests in /e2e cover the real thing.
 */
import { EventEmitter } from 'node:events'
import { vi } from 'vitest'

function createFakes() {
  let nextId = 1

  class FakeWebContents extends EventEmitter {
    readonly id = nextId++
    url = ''
    title = ''
    loading = false
    destroyed = false
    focused = false
    zoomFactor = 1
    canGoBackValue = false
    canGoForwardValue = false
    windowOpenHandler: ((details: { url: string; disposition: string }) => unknown) | null = null

    navigationHistory = {
      canGoBack: vi.fn(() => this.canGoBackValue),
      canGoForward: vi.fn(() => this.canGoForwardValue),
      goBack: vi.fn(),
      goForward: vi.fn()
    }

    send = vi.fn()
    loadURL = vi.fn(async (url: string) => {
      this.url = url
    })
    loadFile = vi.fn(async (file: string, options?: { query?: Record<string, string> }) => {
      const query = new URLSearchParams(options?.query ?? {}).toString()
      this.url = `file://${file}${query ? `?${query}` : ''}`
    })
    reload = vi.fn()
    reloadIgnoringCache = vi.fn()
    stop = vi.fn()
    focus = vi.fn(() => {
      this.focused = true
    })
    findInPage = vi.fn()
    stopFindInPage = vi.fn()
    toggleDevTools = vi.fn()
    openDevTools = vi.fn()
    downloadURL = vi.fn()
    copyImageAt = vi.fn()
    inspectElement = vi.fn()
    replaceMisspelling = vi.fn()
    copy = vi.fn()
    setWindowOpenHandler = vi.fn((handler) => {
      this.windowOpenHandler = handler
    })
    close = vi.fn(() => {
      if (this.destroyed) return
      this.destroyed = true
      this.emit('destroyed')
    })

    constructor(readonly session: unknown = defaultSession) {
      super()
    }

    getURL(): string {
      return this.url
    }
    getTitle(): string {
      return this.title
    }
    isLoading(): boolean {
      return this.loading
    }
    isDestroyed(): boolean {
      return this.destroyed
    }
    isFocused(): boolean {
      return this.focused
    }
    getZoomFactor(): number {
      return this.zoomFactor
    }
    setZoomFactor(factor: number): void {
      this.zoomFactor = factor
    }
  }

  class FakeWebContentsView {
    static instances: FakeWebContentsView[] = []
    webContents: FakeWebContents
    bounds = { x: 0, y: 0, width: 0, height: 0 }
    setBackgroundColor = vi.fn()

    constructor(readonly options: { webPreferences?: Record<string, unknown> } = {}) {
      this.webContents = new FakeWebContents(options.webPreferences?.session ?? defaultSession)
      FakeWebContentsView.instances.push(this)
    }

    setBounds(bounds: typeof this.bounds): void {
      this.bounds = bounds
    }
    getBounds(): typeof this.bounds {
      return this.bounds
    }
  }

  class FakeBrowserWindow extends EventEmitter {
    static instances: FakeBrowserWindow[] = []
    static focused: FakeBrowserWindow | null = null

    webContents = new FakeWebContents()
    children: FakeWebContentsView[] = []
    destroyed = false
    size: [number, number] = [1200, 800]
    minimized = false

    contentView = {
      addChildView: vi.fn((view: FakeWebContentsView) => {
        this.children = this.children.filter((child) => child !== view)
        this.children.push(view)
      }),
      removeChildView: vi.fn((view: FakeWebContentsView) => {
        this.children = this.children.filter((child) => child !== view)
      })
    }

    show = vi.fn()
    focus = vi.fn()
    restore = vi.fn()

    constructor(readonly options: Record<string, unknown>) {
      super()
      FakeBrowserWindow.instances.push(this)
    }

    getContentSize(): [number, number] {
      return this.size
    }
    isMinimized(): boolean {
      return this.minimized
    }
    isDestroyed(): boolean {
      return this.destroyed
    }
    close(): void {
      if (this.destroyed) return
      this.emit('close')
      this.destroyed = true
      this.emit('closed')
    }

    static getAllWindows(): FakeBrowserWindow[] {
      return FakeBrowserWindow.instances.filter((window) => !window.destroyed)
    }
    static getFocusedWindow(): FakeBrowserWindow | null {
      return FakeBrowserWindow.focused
    }
  }

  class FakeSession extends EventEmitter {
    setPermissionRequestHandler = vi.fn()
    setPermissionCheckHandler = vi.fn()
    clearStorageData = vi.fn(async () => undefined)

    constructor(readonly partition = '') {
      super()
    }
  }

  const defaultSession = new FakeSession()

  const popups: { template: unknown[]; options: unknown }[] = []

  const Menu = {
    buildFromTemplate: vi.fn((template: unknown[]) => ({
      template,
      popup: vi.fn((options: unknown) => popups.push({ template, options }))
    })),
    setApplicationMenu: vi.fn()
  }

  const clipboard = { writeText: vi.fn() }

  type IpcHandler = (event: { sender: FakeWebContents }, ...args: unknown[]) => unknown

  const ipcListeners = new Map<string, IpcHandler>()
  const ipcHandlers = new Map<string, IpcHandler>()

  const ipcMain = {
    on: vi.fn((channel: string, handler: IpcHandler) => ipcListeners.set(channel, handler)),
    handle: vi.fn((channel: string, handler: IpcHandler) => ipcHandlers.set(channel, handler))
  }

  /** Simulates `ipcRenderer.send` from a given web contents. */
  function sendFrom(sender: FakeWebContents, channel: string, ...args: unknown[]): void {
    const handler = ipcListeners.get(channel)
    if (!handler) throw new Error(`No IPC listener for ${channel}`)
    handler({ sender }, ...args)
  }

  /** Simulates `ipcRenderer.invoke` from a given web contents. */
  async function invokeFrom(
    sender: FakeWebContents,
    channel: string,
    ...args: unknown[]
  ): Promise<unknown> {
    const handler = ipcHandlers.get(channel)
    if (!handler) throw new Error(`No IPC handler for ${channel}`)
    return handler({ sender }, ...args)
  }

  class FakeApp extends EventEmitter {
    userAgentFallback =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) orbit/1.0.0 Chrome/140.0.0.0 Electron/44.0.0 Safari/537.36'
    hasLock = true
    quit = vi.fn()
    whenReady = vi.fn(async () => undefined)
    getName = vi.fn(() => 'orbit')
    getPath = vi.fn(() => '/tmp/orbit-test')
    requestSingleInstanceLock = vi.fn(() => this.hasLock)
    dock = { setIcon: vi.fn() }
  }

  const app = new FakeApp()

  const session = {
    defaultSession,
    fromPartition: vi.fn((partition: string) => new FakeSession(partition))
  }

  const shell = { openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() }

  function resetFakes(): void {
    FakeWebContentsView.instances = []
    FakeBrowserWindow.instances = []
    FakeBrowserWindow.focused = null
    popups.length = 0
    ipcListeners.clear()
    ipcHandlers.clear()
    app.removeAllListeners()
    defaultSession.removeAllListeners()
    vi.clearAllMocks()
  }

  const electronModule = {
    app,
    BrowserWindow: FakeBrowserWindow,
    WebContentsView: FakeWebContentsView,
    Menu,
    clipboard,
    ipcMain,
    session,
    shell
  }

  return {
    FakeWebContents,
    FakeWebContentsView,
    FakeBrowserWindow,
    FakeSession,
    defaultSession,
    popups,
    Menu,
    clipboard,
    ipcListeners,
    ipcHandlers,
    ipcMain,
    sendFrom,
    invokeFrom,
    app,
    session,
    shell,
    resetFakes,
    electronModule
  }
}

type Fakes = ReturnType<typeof createFakes>

// Shared across module resets so tests and the code under test see the same fakes.
const store = globalThis as typeof globalThis & { __orbitFakeElectron?: Fakes }
const fakes: Fakes = (store.__orbitFakeElectron ??= createFakes())

export const {
  FakeWebContents,
  FakeWebContentsView,
  FakeBrowserWindow,
  FakeSession,
  defaultSession,
  popups,
  Menu,
  clipboard,
  ipcListeners,
  ipcHandlers,
  ipcMain,
  sendFrom,
  invokeFrom,
  app,
  session,
  shell,
  resetFakes,
  electronModule
} = fakes

export type FakeWebContents = InstanceType<Fakes['FakeWebContents']>
export type FakeWebContentsView = InstanceType<Fakes['FakeWebContentsView']>
export type FakeBrowserWindow = InstanceType<Fakes['FakeBrowserWindow']>
export type FakeSession = InstanceType<Fakes['FakeSession']>
