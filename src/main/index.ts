import {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain
} from 'electron'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { getBookmarks, addBookmark, removeBookmark } from './services/bookmark-service'
import type { Bookmark } from '../preload/types'
import {
  addHistoryEntry,
  getHistory,
  removeHistoryEntry,
  clearHistory
} from './services/history-service'

type Tab = {
  id: string
  view: WebContentsView
  favicon: string | null
}

let mainWindow: BrowserWindow | null = null
let tabs: Tab[] = []
let activeTabId: string | null = null
let bookmarksSidebarView: WebContentsView | null = null
let isBookmarksSidebarOpen = false
let historySidebarView: WebContentsView | null = null
let isHistorySidebarOpen = false

const TOOLBAR_HEIGHT = 140
const DEFAULT_URL = 'https://www.google.com'
const BOOKMARKS_SIDEBAR_WIDTH = 320
const HISTORY_SIDEBAR_WIDTH = 360

function getActiveTab(): Tab | undefined {
  return tabs.find((tab) => tab.id === activeTabId)
}

function normalizeAddress(input: string): string {
  const value = input.trim()

  if (!value) return DEFAULT_URL

  if (/^https?:\/\//i.test(value)) {
    return value
  }

  if (/^localhost(:\d+)?(\/.*)?$/i.test(value)) {
    return `http://${value}`
  }

  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/i.test(value)) {
    return `https://${value}`
  }

  return `https://www.google.com/search?q=${encodeURIComponent(value)}`
}

function isAllowedWebURL(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function sendBrowserState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return

  const activeTab = getActiveTab()

  mainWindow.webContents.send('browser:state', {
    activeTabId: activeTab?.id ?? '',
    url: activeTab?.view.webContents.getURL() ?? '',
    title: activeTab?.view.webContents.getTitle() ?? 'New Tab',
    canGoBack:
      activeTab?.view.webContents.navigationHistory.canGoBack() ?? false,
    canGoForward:
      activeTab?.view.webContents.navigationHistory.canGoForward() ?? false,
    isLoading: activeTab?.view.webContents.isLoading() ?? false,
    tabs: tabs.map((tab) => ({
      id: tab.id,
      title: tab.view.webContents.getTitle() || 'New Tab',
      url: tab.view.webContents.getURL(),
      favicon: tab.favicon,
      isLoading: tab.view.webContents.isLoading(),
      isActive: tab.id === activeTabId
    }))
  })
}

function layoutActiveTab(): void {
  if (!mainWindow) return

  const activeTab = getActiveTab()

  if (!activeTab) return

  const [windowWidth, windowHeight] = mainWindow.getContentSize()

  const sidebarWidth = isBookmarksSidebarOpen
    ? BOOKMARKS_SIDEBAR_WIDTH
    : 0

  const webpageWidth = Math.max(0, windowWidth - sidebarWidth)

  activeTab.view.setBounds({
    x: 0,
    y: TOOLBAR_HEIGHT,
    width: webpageWidth,
    height: Math.max(0, windowHeight - TOOLBAR_HEIGHT)
  })
}

function layoutBookmarksSidebar(): void {
  if (!mainWindow || !bookmarksSidebarView || !isBookmarksSidebarOpen) {
    return
  }

  const [windowWidth, windowHeight] = mainWindow.getContentSize()

  bookmarksSidebarView.setBounds({
    x: windowWidth - BOOKMARKS_SIDEBAR_WIDTH,
    y: TOOLBAR_HEIGHT,
    width: BOOKMARKS_SIDEBAR_WIDTH,
    height: Math.max(0, windowHeight - TOOLBAR_HEIGHT)
  })
}

function layoutHistorySidebar(): void {
  if (!mainWindow || !historySidebarView || !isHistorySidebarOpen) {
    return
  }

  const [windowWidth, windowHeight] = mainWindow.getContentSize()

  historySidebarView.setBounds({
    x: windowWidth - HISTORY_SIDEBAR_WIDTH,
    y: TOOLBAR_HEIGHT,
    width: HISTORY_SIDEBAR_WIDTH,
    height: Math.max(0, windowHeight - TOOLBAR_HEIGHT)
  })
}

function createBookmarksSidebar(): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  view.webContents.setWindowOpenHandler(() => ({
    action: 'deny'
  }))

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    const sidebarURL = new URL(
      '/bookmarks-sidebar.html',
      process.env.ELECTRON_RENDERER_URL
    )

    void view.webContents.loadURL(sidebarURL.toString())
  } else {
    void view.webContents.loadFile(
      join(__dirname, '../renderer/bookmarks-sidebar.html')
    )
  }

  return view
}

function activateTab(id: string): void {
  if (!mainWindow) return

  const nextTab = tabs.find((tab) => tab.id === id)

  if (!nextTab) return

  const previousTab = getActiveTab()

  if (previousTab?.id === nextTab.id) {
    sendBrowserState()
    return
  }

  if (previousTab) {
    mainWindow.contentView.removeChildView(previousTab.view)
  }

  activeTabId = nextTab.id
  mainWindow.contentView.addChildView(nextTab.view)

  layoutActiveTab()
  sendBrowserState()
}

function createTab(initialURL = DEFAULT_URL): void {
  if (!mainWindow) return

  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  const tab: Tab = {
    id: randomUUID(),
    view,
    favicon: null
  }

  tabs.push(tab)

  const contents = view.webContents

  contents.on('did-start-loading', sendBrowserState)
  contents.on('did-stop-loading', sendBrowserState)

  contents.on('did-navigate', (_event, url) => {
    if (!isAllowedWebURL(url)) return

    void addHistoryEntry({
      url,
      title: contents.getTitle()
    }).catch((error: unknown) => {
      console.error('Failed to save browser history:', error)
    })

    sendBrowserState()
  })

  contents.on('did-navigate-in-page', sendBrowserState)
  contents.on('page-title-updated', sendBrowserState)
  contents.on('page-favicon-updated', (_event, favicons) => {
    const tabExists = tabs.find((item) => item.id === tab.id)

    if (!tabExists) return

    tab.favicon = favicons[0] ?? null
    sendBrowserState()
  })
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedWebURL(url)) {
      event.preventDefault()
    }
  })

  contents.setWindowOpenHandler(({ url }) => {
    // For now, open links requesting a new window in a new Orbit tab.
    if (isAllowedWebURL(url)) {
      createTab(url)
    }

    return { action: 'deny' }
  })

  // Shortcuts also work while focus is inside website content.
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return

    const key = input.key.toLowerCase()
    const command =
      process.platform === 'darwin' ? input.meta : input.control

    if (command && key === 'l') {
      event.preventDefault()
      mainWindow?.webContents.send('browser:focus-address')
      return
    }

    if (command && key === 't') {
      event.preventDefault()
      createTab()
      return
    }

    if (command && key === 'w') {
      event.preventDefault()
      closeTab(tab.id)
      return
    }

    if (command && key === 'r') {
      event.preventDefault()
      contents.reload()
      return
    }

    if (input.alt && input.key === 'ArrowLeft') {
      event.preventDefault()

      if (contents.navigationHistory.canGoBack()) {
        contents.navigationHistory.goBack()
      }

      return
    }

    if (input.alt && input.key === 'ArrowRight') {
      event.preventDefault()

      if (contents.navigationHistory.canGoForward()) {
        contents.navigationHistory.goForward()
      }

      return
    }

    if (input.control && input.key === 'Tab') {
      event.preventDefault()

      const currentIndex = tabs.findIndex((item) => item.id === activeTabId)

      if (tabs.length > 1) {
        const nextIndex = (currentIndex + 1) % tabs.length
        activateTab(tabs[nextIndex].id)
      }
    }
  })

  activateTab(tab.id)

  if (isAllowedWebURL(initialURL)) {
    void contents.loadURL(initialURL)
  } else {
    void contents.loadURL(DEFAULT_URL)
  }
}

function closeTab(id: string): void {
  if (!mainWindow) return

  const index = tabs.findIndex((tab) => tab.id === id)

  if (index === -1) return

  const tab = tabs[index]
  const wasActive = tab.id === activeTabId

  if (wasActive) {
    mainWindow.contentView.removeChildView(tab.view)
    activeTabId = null
  }

  tabs.splice(index, 1)

  // Closing the final tab creates a fresh one.
  if (tabs.length === 0) {
    tab.view.webContents.close()
    createTab()
    return
  }

  tab.view.webContents.close()

  if (wasActive) {
    const nextIndex = Math.min(index, tabs.length - 1)
    activateTab(tabs[nextIndex].id)
  } else {
    sendBrowserState()
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.on('resize', () => {
    layoutActiveTab()
    layoutBookmarksSidebar()
    layoutHistorySidebar()
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
    tabs = []
    activeTabId = null
    isBookmarksSidebarOpen = false
  })

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  createTab()
}

function createHistorySidebar(): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  view.webContents.setWindowOpenHandler(() => ({
    action: 'deny'
  }))

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    void view.webContents.loadURL(
      new URL('/history.html', process.env.ELECTRON_RENDERER_URL).toString()
    )
  } else {
    void view.webContents.loadFile(
      join(__dirname, '../renderer/history.html')
    )
  }

  return view
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.orbit.browser')

  app.on('browser-window-created', (_event, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.on('browser:ready', (event) => {
    if (event.sender === mainWindow?.webContents) {
      sendBrowserState()
    }
  })

  ipcMain.on('browser:navigate', (event, input: unknown) => {
    if (event.sender !== mainWindow?.webContents) return
    if (typeof input !== 'string' || input.length > 2048) return

    const tab = getActiveTab()

    if (!tab) return

    const target = normalizeAddress(input)

    if (isAllowedWebURL(target)) {
      void tab.view.webContents.loadURL(target)
    }
  })

  ipcMain.on('browser:back', (event) => {
    if (event.sender !== mainWindow?.webContents) return

    const contents = getActiveTab()?.view.webContents

    if (contents?.navigationHistory.canGoBack()) {
      contents.navigationHistory.goBack()
    }
  })

  ipcMain.on('browser:forward', (event) => {
    if (event.sender !== mainWindow?.webContents) return

    const contents = getActiveTab()?.view.webContents

    if (contents?.navigationHistory.canGoForward()) {
      contents.navigationHistory.goForward()
    }
  })

  ipcMain.on('browser:reload', (event) => {
    if (event.sender !== mainWindow?.webContents) return

    getActiveTab()?.view.webContents.reload()
  })

  ipcMain.on('browser:new-tab', (event) => {
    if (event.sender !== mainWindow?.webContents) return

    createTab()
  })

  ipcMain.on('browser:close-tab', (event, id: unknown) => {
    if (event.sender !== mainWindow?.webContents) return
    if (typeof id !== 'string') return

    closeTab(id)
  })

  ipcMain.on('browser:switch-tab', (event, id: unknown) => {
    if (event.sender !== mainWindow?.webContents) return
    if (typeof id !== 'string') return

    activateTab(id)
  })

  ipcMain.handle('bookmarks:get', async () => {
    return getBookmarks()
  })

  ipcMain.handle(
    'bookmarks:add',
    async (_event, input: Omit<Bookmark, 'id' | 'createdAt'>) => {
      if (
        !input ||
        typeof input.url !== 'string' ||
        typeof input.title !== 'string' ||
        (input.favicon !== null && typeof input.favicon !== 'string')
      ) {
        throw new Error('Invalid bookmark data.')
      }

      return addBookmark({
        title: input.title.slice(0, 500),
        url: input.url,
        favicon: input.favicon
      })
    }
  )

  ipcMain.handle('bookmarks:remove', async (_event, id: string) => {
    if (typeof id !== 'string' || id.length === 0) {
      throw new Error('Invalid bookmark ID.')
    }

    return removeBookmark(id)
  })

  ipcMain.on('bookmarks:sidebar-toggle', (event) => {
    const sender = event.sender

    const isMainRenderer = sender === mainWindow?.webContents
    const isSidebar = sender === bookmarksSidebarView?.webContents

    if (!isMainRenderer && !isSidebar) return
    if (!mainWindow) return

    isBookmarksSidebarOpen = !isBookmarksSidebarOpen

    if (isBookmarksSidebarOpen) {
      if (!bookmarksSidebarView) {
        bookmarksSidebarView = createBookmarksSidebar()
      }
      if (isHistorySidebarOpen && historySidebarView) {
        mainWindow?.contentView.removeChildView(historySidebarView)
        isHistorySidebarOpen = false
      }

      mainWindow.contentView.addChildView(bookmarksSidebarView)
      layoutBookmarksSidebar()
    } else if (bookmarksSidebarView) {
      mainWindow.contentView.removeChildView(bookmarksSidebarView)
    }

    layoutActiveTab()

    mainWindow.webContents.send(
      'bookmarks:sidebar-state',
      isBookmarksSidebarOpen
    )
  })

  ipcMain.handle('history:get', async (event) => {
    const isMainRenderer = event.sender === mainWindow?.webContents
    const isBookmarksSidebar = event.sender === bookmarksSidebarView?.webContents
    const isHistorySidebar = event.sender === historySidebarView?.webContents

    if (!isMainRenderer && !isBookmarksSidebar && !isHistorySidebar) {
      throw new Error('Unauthorized history access.')
    }

    return getHistory()
  })

  ipcMain.handle('history:remove', async (event, id: unknown) => {
    const isMainRenderer = event.sender === mainWindow?.webContents
    const isBookmarksSidebar = event.sender === bookmarksSidebarView?.webContents
    const isHistorySidebar = event.sender === historySidebarView?.webContents

    if (!isMainRenderer && !isBookmarksSidebar && !isHistorySidebar) {
      throw new Error('Unauthorized history access.')
    }


    if (typeof id !== 'string' || id.length === 0) {
      throw new Error('Invalid history entry ID.')
    }

    return removeHistoryEntry(id)
  })

  ipcMain.handle('history:clear', async (event) => {
    const isMainRenderer = event.sender === mainWindow?.webContents
    const isBookmarksSidebar = event.sender === bookmarksSidebarView?.webContents
    const isHistorySidebar = event.sender === historySidebarView?.webContents

    if (!isMainRenderer && !isBookmarksSidebar && !isHistorySidebar) {
      throw new Error('Unauthorized history access.')
    }

    await clearHistory()
  })

  ipcMain.on('history:sidebar-toggle', (event) => {
    const sender = event.sender

    if (sender !== mainWindow?.webContents &&
      sender !== historySidebarView?.webContents) {
      return
    }

    if (!mainWindow) return

    isHistorySidebarOpen = !isHistorySidebarOpen

    if (isHistorySidebarOpen) {
      if (!historySidebarView) {
        historySidebarView = createHistorySidebar()
      }

      if (isBookmarksSidebarOpen && bookmarksSidebarView) {
        mainWindow?.contentView.removeChildView(bookmarksSidebarView)
        isBookmarksSidebarOpen = false
      }

      mainWindow.contentView.addChildView(historySidebarView)
      layoutHistorySidebar()
    } else if (historySidebarView) {
      mainWindow.contentView.removeChildView(historySidebarView)
    }

    layoutActiveTab()
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})