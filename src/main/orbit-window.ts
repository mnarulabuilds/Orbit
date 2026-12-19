import { BrowserWindow, Menu, WebContentsView, clipboard } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import icon from '../../resources/icon.png?asset'
import { SEARCH_ENGINES, isAllowedWebURL, normalizeAddress } from '../shared/address'
import type { EventChannel, EventChannels } from '../shared/ipc'
import type {
  AnchorRect,
  BrowserState,
  FindRequest,
  PermissionPrompt,
  SearchEngineId,
  SidebarPanel,
  Suggestion,
  SuggestionsState
} from '../shared/types'
import { nextZoomFactor, zoomPercent } from './browser-utils'
import { buildPageContextMenu, buildTabContextMenu, type PageMenuParams } from './menus'
import {
  isErrorPageURL,
  loadOrbitPage,
  parseErrorPageURL,
  type ErrorPageDetails
} from './renderer-pages'
import type { SavedTab, SavedWindow } from './services/session-service'
import { matchShortcut, type ShortcutAction } from './shortcuts'
import { insertionIndex, moveTab, setPinned } from './tab-order'

export const DEFAULT_CHROME_HEIGHT = 89
export const SIDEBAR_WIDTH = 340
export const SUGGESTION_ROW_HEIGHT = 40
export const SUGGESTION_PADDING = 14
export const MAX_CLOSED_TABS = 25

export type ViewRole = 'chrome' | 'tab' | 'sidebar' | 'suggestions'

/** App-level services a window depends on. */
export type WindowHost = {
  platform: NodeJS.Platform
  session: Electron.Session
  register: (contents: Electron.WebContents, role: ViewRole, window: OrbitWindow) => void
  searchEngine: () => SearchEngineId
  suggestions: (text: string) => Promise<Suggestion[]>
  recordVisit: (url: string) => Promise<string | null>
  updateVisitTitle: (id: string, title: string) => void
  toggleBookmark: (page: { url: string; title: string; favicon: string | null }) => void
  activeDownloads: () => number
  openWindow: (options: { isPrivate: boolean }) => void
  cancelPermissionPrompts: (contents: Electron.WebContents) => void
  permissionPrompts: (window: OrbitWindow) => PermissionPrompt[]
  devToolsAllowed: () => boolean
  onStateChanged: (window: OrbitWindow) => void
  onClosing: (window: OrbitWindow) => void
  onClosed: (window: OrbitWindow) => void
  buildAppMenu: (window: OrbitWindow) => Electron.MenuItemConstructorOptions[]
}

export type CreateTabOptions = {
  url?: string
  index?: number
  isPinned?: boolean
  activate?: boolean
  /** Restored tabs load the first time they are shown. */
  lazy?: boolean
}

type ClosedTab = { url: string; isPinned: boolean; index: number }

export class Tab {
  readonly id = randomUUID()
  favicon: string | null = null
  error: ErrorPageDetails | null = null
  historyEntryId: string | null = null
  /** Set for restored tabs that have not been shown yet. */
  pendingURL: string | null = null
  /** The URL of the most recent main-frame navigation. */
  navigationURL = ''

  constructor(
    readonly view: WebContentsView,
    public isPinned: boolean
  ) {}

  get contents(): Electron.WebContents {
    return this.view.webContents
  }

  /** The address the user thinks of as this tab's page. */
  get url(): string {
    return this.pendingURL ?? this.error?.url ?? this.contents.getURL()
  }

  get title(): string {
    if (this.pendingURL) return hostnameOf(this.pendingURL)
    if (this.error) return 'Can’t reach this page'

    const title = this.contents.getTitle()
    return title && title !== this.contents.getURL() ? title : hostnameOf(this.url) || 'New Tab'
  }
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

const uiWebPreferences = (devTools: boolean): Electron.WebPreferences => ({
  preload: join(__dirname, '../preload/index.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  devTools
})

/**
 * One Orbit browser window: the toolbar UI, its tabs, the sidebar and the
 * address bar suggestions popup.
 */
export class OrbitWindow {
  readonly window: BrowserWindow
  readonly isPrivate: boolean

  private tabs: Tab[] = []
  private activeTabId: string | null = null
  private closedTabs: ClosedTab[] = []
  private chromeHeight = DEFAULT_CHROME_HEIGHT
  private sidebarView: WebContentsView | null = null
  private sidebarPanel: SidebarPanel | null = null
  private suggestionsView: WebContentsView | null = null
  private suggestionsVisible = false
  private suggestionsState: SuggestionsState = { items: [], selectedIndex: -1 }
  private suggestionsQueryId = 0
  private findOpen = false
  private lastFindText = ''
  private stateTimer: ReturnType<typeof setTimeout> | null = null
  private destroyed = false

  constructor(
    private readonly host: WindowHost,
    options: { isPrivate?: boolean; restore?: SavedWindow } = {}
  ) {
    this.isPrivate = options.isPrivate ?? false

    this.window = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 760,
      minHeight: 520,
      show: false,
      title: this.isPrivate ? 'Orbit — Private' : 'Orbit',
      backgroundColor: this.isPrivate ? '#1d1f27' : '#f4f5f8',
      autoHideMenuBar: true,
      // macOS takes the icon from the app bundle (or the Dock icon set at startup).
      ...(host.platform === 'darwin' ? {} : { icon }),
      webPreferences: uiWebPreferences(host.devToolsAllowed())
    })

    const chrome = this.window.webContents
    this.prepareUIContents(chrome, 'chrome')

    this.window.on('resize', () => {
      // The popup is anchored to the address bar, which moves on resize.
      this.hideSuggestions()
      this.layout()
    })
    this.window.on('ready-to-show', () => this.window.show())
    this.window.on('close', () => this.host.onClosing(this))
    this.window.on('closed', () => this.destroy())

    void loadOrbitPage(chrome, 'index')

    const restore = options.restore

    if (restore && restore.tabs.length > 0) {
      restore.tabs.forEach((saved: SavedTab, index) => {
        this.createTab({
          url: saved.url,
          isPinned: saved.isPinned,
          activate: index === restore.activeIndex,
          lazy: index !== restore.activeIndex
        })
      })
    } else {
      this.createTab()
    }
  }

  // ---------------------------------------------------------------------------
  // Messaging

  send<K extends EventChannel>(channel: K, ...args: EventChannels[K]): void {
    if (!this.destroyed && !this.window.webContents.isDestroyed()) {
      this.window.webContents.send(channel, ...args)
    }
  }

  sendToSidebar<K extends EventChannel>(channel: K, ...args: EventChannels[K]): void {
    const contents = this.sidebarView?.webContents

    if (contents && !contents.isDestroyed()) contents.send(channel, ...args)
  }

  /** All Orbit UI web contents in this window (toolbar and sidebar). */
  uiContents(): Electron.WebContents[] {
    return [this.window.webContents, this.sidebarView?.webContents].filter(
      (contents): contents is Electron.WebContents => !!contents && !contents.isDestroyed()
    )
  }

  // ---------------------------------------------------------------------------
  // State

  get activeTab(): Tab | undefined {
    return this.tabs.find((tab) => tab.id === this.activeTabId)
  }

  get tabCount(): number {
    return this.tabs.length
  }

  getSidebarPanel(): SidebarPanel | null {
    return this.sidebarPanel
  }

  buildState(): BrowserState {
    const active = this.activeTab
    const contents = active && !active.pendingURL ? active.contents : undefined

    return {
      isPrivate: this.isPrivate,
      activeTabId: active?.id ?? '',
      url: active?.url ?? '',
      title: active?.title ?? 'New Tab',
      canGoBack: contents?.navigationHistory.canGoBack() ?? false,
      canGoForward: contents?.navigationHistory.canGoForward() ?? false,
      isLoading: contents?.isLoading() ?? false,
      zoomPercent: zoomPercent(contents?.getZoomFactor() ?? 1),
      sidebar: this.sidebarPanel,
      activeDownloads: this.host.activeDownloads(),
      tabs: this.tabs.map((tab) => ({
        id: tab.id,
        title: tab.title,
        url: tab.url,
        favicon: tab.favicon,
        isLoading: !tab.pendingURL && tab.contents.isLoading(),
        isActive: tab.id === this.activeTabId,
        isPinned: tab.isPinned
      }))
    }
  }

  /** Sends state on the next tick, merging bursts of tab events into one update. */
  scheduleState(): void {
    if (this.stateTimer || this.destroyed) return

    this.stateTimer = setTimeout(() => {
      this.stateTimer = null
      this.sendStateNow()
    }, 0)
  }

  sendStateNow(): void {
    if (this.destroyed) return

    if (this.stateTimer) {
      clearTimeout(this.stateTimer)
      this.stateTimer = null
    }

    this.send('browser:state', this.buildState())
    this.host.onStateChanged(this)
  }

  snapshot(): SavedWindow | null {
    const tabs: SavedTab[] = []
    let activeIndex = 0

    for (const tab of this.tabs) {
      if (!isAllowedWebURL(tab.url)) continue
      if (tab.id === this.activeTabId) activeIndex = tabs.length
      tabs.push({ url: tab.url, isPinned: tab.isPinned })
    }

    return tabs.length > 0 ? { tabs, activeIndex } : null
  }

  // ---------------------------------------------------------------------------
  // Layout

  setChromeHeight(height: number): void {
    const next = Math.round(height)

    if (next === this.chromeHeight || next < 40 || next > 400) return

    this.chromeHeight = next
    this.layout()
  }

  layout(): void {
    if (this.destroyed) return

    const [width, height] = this.window.getContentSize()
    const sidebarWidth = this.sidebarPanel ? Math.min(SIDEBAR_WIDTH, width) : 0
    const contentHeight = Math.max(0, height - this.chromeHeight)

    this.activeTab?.view.setBounds({
      x: 0,
      y: this.chromeHeight,
      width: Math.max(0, width - sidebarWidth),
      height: contentHeight
    })

    if (this.sidebarView && this.sidebarPanel) {
      this.sidebarView.setBounds({
        x: width - sidebarWidth,
        y: this.chromeHeight,
        width: sidebarWidth,
        height: contentHeight
      })
    }
  }

  /** Keeps the overlay views above the page: tab, then sidebar, then popup. */
  private restack(): void {
    const content = this.window.contentView
    const active = this.activeTab

    if (active) content.addChildView(active.view)
    if (this.sidebarView && this.sidebarPanel) content.addChildView(this.sidebarView)
    if (this.suggestionsView && this.suggestionsVisible) content.addChildView(this.suggestionsView)
  }

  // ---------------------------------------------------------------------------
  // Tabs

  createTab(options: CreateTabOptions = {}): Tab {
    const engineHome = SEARCH_ENGINES[this.host.searchEngine()].home
    const url = options.url && isAllowedWebURL(options.url) ? options.url : engineHome
    const isPinned = options.isPinned ?? false

    const view = new WebContentsView({
      webPreferences: {
        session: this.host.session,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: true,
        devTools: this.host.devToolsAllowed()
      }
    })
    view.setBackgroundColor('#ffffff')

    const tab = new Tab(view, isPinned)
    const index = insertionIndex(this.tabs, isPinned, options.index)

    this.tabs.splice(index, 0, tab)
    this.host.register(tab.contents, 'tab', this)
    this.wireTab(tab)

    if (options.lazy) {
      tab.pendingURL = url
    } else {
      void tab.contents.loadURL(url).catch(() => undefined)
    }

    if (options.activate ?? true) {
      this.activateTab(tab.id)
    } else {
      this.scheduleState()
    }

    return tab
  }

  private wireTab(tab: Tab): void {
    const contents = tab.contents

    contents.on('did-start-loading', () => this.scheduleState())
    contents.on('did-stop-loading', () => this.scheduleState())

    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) {
        tab.navigationURL = details.url
        this.host.cancelPermissionPrompts(contents)
      }
    })

    contents.on('did-redirect-navigation', (details) => {
      if (details.isMainFrame) tab.navigationURL = details.url
    })

    contents.on('did-navigate', (_event, url) => this.handleNavigation(tab, url))
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) this.handleNavigation(tab, url)
    })

    contents.on('page-title-updated', (_event, title) => {
      if (tab.historyEntryId && !tab.error) this.host.updateVisitTitle(tab.historyEntryId, title)
      this.scheduleState()
    })

    contents.on('page-favicon-updated', (_event, favicons) => {
      const favicon = favicons.find((candidate) => isAllowedWebURL(candidate))
      tab.favicon = favicon ?? null
      this.scheduleState()
    })

    contents.on('did-fail-load', (_event, code, description, validatedURL, isMainFrame) => {
      // -3 is ERR_ABORTED: a stop, a download, or a navigation that replaced this one.
      if (!isMainFrame || code === -3 || isErrorPageURL(validatedURL)) return
      // A failure reported late for an older navigation must not replace the
      // page the user has since moved on to.
      if (tab.navigationURL && validatedURL !== tab.navigationURL) return
      this.showErrorPage(tab, { url: validatedURL, code, description })
    })

    contents.on('render-process-gone', (_event, details) => {
      if (details.reason === 'clean-exit' || tab.contents.isDestroyed()) return
      this.showErrorPage(tab, {
        url: tab.url,
        code: -1000,
        description: 'This page crashed or ran out of memory.'
      })
    })

    const blockNonWeb = (event: Electron.Event, url: string): void => {
      if (!isAllowedWebURL(url) && !isErrorPageURL(url)) event.preventDefault()
    }

    contents.on('will-navigate', blockNonWeb)
    contents.on('will-redirect', blockNonWeb)

    contents.setWindowOpenHandler(({ url, disposition }) => {
      if (isAllowedWebURL(url)) {
        this.createTab({
          url,
          index: this.tabs.indexOf(tab) + 1,
          activate: disposition !== 'background-tab'
        })
      }

      return { action: 'deny' }
    })

    contents.on('before-input-event', (event, input) => this.handleInput(event, input))

    contents.on('context-menu', (_event, params) => this.showPageMenu(tab, params))

    contents.on('found-in-page', (_event, result) => {
      if (tab.id === this.activeTabId) {
        this.send('find:result', {
          activeMatchOrdinal: result.activeMatchOrdinal,
          matches: result.matches
        })
      }
    })

    contents.on('zoom-changed', (_event, direction) => {
      this.zoomTab(tab, direction === 'in' ? 1 : -1)
    })
  }

  private handleNavigation(tab: Tab, url: string): void {
    if (isErrorPageURL(url)) {
      tab.error = parseErrorPageURL(url) ?? tab.error
      tab.historyEntryId = null
    } else {
      tab.error = null
      tab.historyEntryId = null

      if (!this.isPrivate && isAllowedWebURL(url)) {
        void this.host
          .recordVisit(url)
          .then((id) => {
            if (!id || tab.contents.isDestroyed() || tab.contents.getURL() !== url) return

            tab.historyEntryId = id
            const title = tab.contents.getTitle()

            if (title && title !== url) this.host.updateVisitTitle(id, title)
          })
          .catch((error: unknown) => console.error('Failed to save history:', error))
      }
    }

    this.scheduleState()
  }

  private showErrorPage(tab: Tab, details: ErrorPageDetails): void {
    tab.error = details
    tab.historyEntryId = null

    void loadOrbitPage(tab.contents, 'error', {
      url: details.url,
      code: String(details.code),
      description: details.description
    }).catch(() => undefined)

    this.scheduleState()
  }

  activateTab(id: string): void {
    const next = this.tabs.find((tab) => tab.id === id)

    if (!next || this.destroyed) return

    const previous = this.activeTab

    if (previous?.id === next.id) {
      this.scheduleState()
      return
    }

    if (previous) {
      this.window.contentView.removeChildView(previous.view)

      if (this.findOpen && !previous.contents.isDestroyed()) {
        previous.contents.stopFindInPage('clearSelection')
      }
    }

    if (this.findOpen) {
      this.findOpen = false
      this.send('find:hide')
    }

    this.hideSuggestions()
    this.activeTabId = next.id

    if (next.pendingURL) {
      const url = next.pendingURL
      next.pendingURL = null
      void next.contents.loadURL(url).catch(() => undefined)
    }

    this.restack()
    this.layout()
    this.scheduleState()
  }

  closeTab(id: string): void {
    const index = this.tabs.findIndex((tab) => tab.id === id)

    if (index === -1) return

    const tab = this.tabs[index]
    const wasActive = tab.id === this.activeTabId

    if (isAllowedWebURL(tab.url)) {
      this.closedTabs.push({ url: tab.url, isPinned: tab.isPinned, index })
      this.closedTabs = this.closedTabs.slice(-MAX_CLOSED_TABS)
    }

    this.tabs.splice(index, 1)
    this.host.cancelPermissionPrompts(tab.contents)

    if (wasActive) {
      this.window.contentView.removeChildView(tab.view)
      this.activeTabId = null
    }

    if (!tab.contents.isDestroyed()) tab.contents.close()

    if (this.tabs.length === 0) {
      // Like other browsers, closing the last tab closes the window.
      this.window.close()
      return
    }

    if (wasActive) {
      this.activateTab(this.tabs[Math.min(index, this.tabs.length - 1)].id)
    } else {
      this.scheduleState()
    }
  }

  closeOtherTabs(id: string): void {
    for (const tab of this.tabs.filter((item) => item.id !== id)) this.closeTab(tab.id)
  }

  closeTabsToRight(id: string): void {
    const index = this.tabs.findIndex((tab) => tab.id === id)

    for (const tab of this.tabs.slice(index + 1)) this.closeTab(tab.id)
  }

  get canReopenClosedTab(): boolean {
    return this.closedTabs.length > 0
  }

  reopenClosedTab(): void {
    const closed = this.closedTabs.pop()

    if (closed) {
      this.createTab({ url: closed.url, isPinned: closed.isPinned, index: closed.index })
    }
  }

  duplicateTab(id: string): void {
    const index = this.tabs.findIndex((tab) => tab.id === id)

    if (index !== -1) {
      const tab = this.tabs[index]
      this.createTab({ url: tab.url, isPinned: tab.isPinned, index: index + 1 })
    }
  }

  moveTab(id: string, toIndex: number): void {
    this.tabs = moveTab(this.tabs, id, toIndex)
    this.scheduleState()
  }

  togglePin(id: string): void {
    const tab = this.tabs.find((item) => item.id === id)

    if (tab) {
      this.tabs = setPinned(this.tabs, id, !tab.isPinned)
      this.scheduleState()
    }
  }

  private selectRelativeTab(offset: number): void {
    if (this.tabs.length < 2) return

    const index = this.tabs.findIndex((tab) => tab.id === this.activeTabId)
    const next = (index + offset + this.tabs.length) % this.tabs.length

    this.activateTab(this.tabs[next].id)
  }

  private selectTabAt(index: number): void {
    const tab = index < 0 ? this.tabs.at(-1) : this.tabs[index]

    if (tab) this.activateTab(tab.id)
  }

  showTabMenu(id: string): void {
    const tab = this.tabs.find((item) => item.id === id)

    if (!tab) return

    const index = this.tabs.indexOf(tab)
    const template = buildTabContextMenu(
      {
        isPinned: tab.isPinned,
        tabCount: this.tabs.length,
        tabsToRight: this.tabs.length - index - 1,
        canReopen: this.canReopenClosedTab
      },
      {
        newTab: () => this.newTabAndFocus(),
        duplicate: () => this.duplicateTab(id),
        togglePin: () => this.togglePin(id),
        close: () => this.closeTab(id),
        closeOthers: () => this.closeOtherTabs(id),
        closeToRight: () => this.closeTabsToRight(id),
        reopenClosed: () => this.reopenClosedTab()
      },
      this.host.platform
    )

    Menu.buildFromTemplate(template).popup({ window: this.window })
  }

  newTabAndFocus(): void {
    this.createTab()
    this.focusAddressBar()
  }

  /** Gives the toolbar keyboard focus, then focuses its address field. */
  focusAddressBar(): void {
    this.window.webContents.focus()
    this.send('browser:focus-address')
  }

  // ---------------------------------------------------------------------------
  // Navigation

  navigate(input: string): void {
    const tab = this.activeTab

    this.hideSuggestions()

    if (!tab) return

    const target = normalizeAddress(input, this.host.searchEngine())

    if (isAllowedWebURL(target)) {
      tab.pendingURL = null
      void tab.contents.loadURL(target).catch(() => undefined)
      tab.contents.focus()
    }
  }

  openURL(url: string, disposition: 'current' | 'new-tab'): void {
    if (!isAllowedWebURL(url)) return

    this.hideSuggestions()

    const active = this.activeTab

    if (disposition === 'new-tab' || !active) {
      this.createTab({ url, index: active ? this.tabs.indexOf(active) + 1 : undefined })
      return
    }

    active.pendingURL = null
    void active.contents.loadURL(url).catch(() => undefined)
    active.contents.focus()
  }

  back(): void {
    const history = this.activeTab?.contents.navigationHistory
    if (history?.canGoBack()) history.goBack()
  }

  forward(): void {
    const history = this.activeTab?.contents.navigationHistory
    if (history?.canGoForward()) history.goForward()
  }

  reload(ignoreCache = false): void {
    const tab = this.activeTab

    if (!tab) return

    if (tab.error) {
      const url = tab.error.url
      void tab.contents.loadURL(url).catch(() => undefined)
    } else if (ignoreCache) {
      tab.contents.reloadIgnoringCache()
    } else {
      tab.contents.reload()
    }
  }

  stop(): void {
    this.activeTab?.contents.stop()
  }

  // ---------------------------------------------------------------------------
  // Zoom

  private zoomTab(tab: Tab, direction: 1 | -1): void {
    const contents = tab.contents
    contents.setZoomFactor(nextZoomFactor(contents.getZoomFactor(), direction))
    this.scheduleState()
  }

  zoom(direction: 1 | -1 | 0): void {
    const tab = this.activeTab

    if (!tab) return

    if (direction === 0) {
      tab.contents.setZoomFactor(1)
      this.scheduleState()
    } else {
      this.zoomTab(tab, direction)
    }
  }

  // ---------------------------------------------------------------------------
  // Find in page

  openFind(): void {
    if (!this.activeTab) return

    this.findOpen = true
    this.send('find:show')
  }

  find(request: FindRequest): void {
    const contents = this.activeTab?.contents

    if (!contents) return

    this.findOpen = true
    this.lastFindText = request.text

    if (!request.text) {
      contents.stopFindInPage('clearSelection')
      this.send('find:result', { activeMatchOrdinal: 0, matches: 0 })
      return
    }

    // Electron's `findNext` means "start a new search", the opposite of ours.
    contents.findInPage(request.text, { forward: request.forward, findNext: !request.findNext })
  }

  private findAgain(forward: boolean): void {
    if (this.findOpen && this.lastFindText) {
      this.find({ text: this.lastFindText, forward, findNext: true })
    } else {
      this.openFind()
    }
  }

  stopFind(): void {
    this.findOpen = false
    this.activeTab?.contents.stopFindInPage('clearSelection')
    this.activeTab?.contents.focus()
  }

  // ---------------------------------------------------------------------------
  // Sidebar

  toggleSidebar(panel: SidebarPanel): void {
    if (this.sidebarPanel === panel) {
      this.closeSidebar()
    } else {
      this.openSidebar(panel)
    }
  }

  openSidebar(panel: SidebarPanel): void {
    if (!this.sidebarView) {
      this.sidebarView = new WebContentsView({
        webPreferences: uiWebPreferences(this.host.devToolsAllowed())
      })
      this.prepareUIContents(this.sidebarView.webContents, 'sidebar')
      void loadOrbitPage(this.sidebarView.webContents, 'sidebar')
    }

    this.sidebarPanel = panel
    this.hideSuggestions()
    this.restack()
    this.layout()
    this.sendToSidebar('sidebar:panel', panel)
    this.scheduleState()
  }

  closeSidebar(): void {
    if (!this.sidebarPanel) return

    const hadFocus = this.sidebarView?.webContents.isFocused() ?? false

    if (this.sidebarView) this.window.contentView.removeChildView(this.sidebarView)

    this.sidebarPanel = null
    this.sendToSidebar('sidebar:panel', null)
    this.layout()
    this.scheduleState()

    if (hadFocus) this.activeTab?.contents.focus()
  }

  // ---------------------------------------------------------------------------
  // Address bar suggestions

  async querySuggestions(text: string, anchor: AnchorRect): Promise<void> {
    const queryId = ++this.suggestionsQueryId
    const items = text.trim() ? await this.host.suggestions(text) : []

    if (queryId !== this.suggestionsQueryId || this.destroyed) return

    if (items.length === 0) {
      this.hideSuggestions()
      return
    }

    if (!this.suggestionsView) {
      this.suggestionsView = new WebContentsView({
        webPreferences: uiWebPreferences(this.host.devToolsAllowed())
      })
      this.suggestionsView.setBackgroundColor('#00000000')
      this.prepareUIContents(this.suggestionsView.webContents, 'suggestions')
      void loadOrbitPage(this.suggestionsView.webContents, 'suggestions')
    }

    this.suggestionsState = { items, selectedIndex: -1 }
    this.suggestionsView.setBounds({
      x: Math.round(anchor.x),
      y: Math.round(anchor.y + anchor.height + 4),
      width: Math.round(anchor.width),
      height: items.length * SUGGESTION_ROW_HEIGHT + SUGGESTION_PADDING
    })

    this.suggestionsVisible = true
    this.restack()
    this.publishSuggestions()
  }

  selectSuggestion(index: number): void {
    if (!this.suggestionsVisible) return

    const max = this.suggestionsState.items.length - 1
    this.suggestionsState = {
      ...this.suggestionsState,
      selectedIndex: Math.min(Math.max(Math.trunc(index), -1), max)
    }
    this.publishSuggestions()
  }

  hideSuggestions(): void {
    this.suggestionsQueryId++

    if (!this.suggestionsVisible) return

    if (this.suggestionsView) this.window.contentView.removeChildView(this.suggestionsView)

    this.suggestionsVisible = false
    this.suggestionsState = { items: [], selectedIndex: -1 }
    this.publishSuggestions()
  }

  private publishSuggestions(): void {
    this.send('suggestions:state', this.suggestionsState)

    const contents = this.suggestionsView?.webContents

    if (contents && !contents.isDestroyed())
      contents.send('suggestions:state', this.suggestionsState)
  }

  getSuggestionsState(): SuggestionsState {
    return this.suggestionsState
  }

  // ---------------------------------------------------------------------------
  // Permissions

  publishPermissionPrompts(): void {
    this.send('permission:prompts', this.host.permissionPrompts(this))
  }

  // ---------------------------------------------------------------------------
  // Shortcuts and menus

  private handleInput(event: Electron.Event, input: Electron.Input): void {
    const action = matchShortcut(input, this.host.platform)

    if (action) {
      event.preventDefault()
      this.runShortcut(action)
    }
  }

  runShortcut(action: ShortcutAction): void {
    const active = this.activeTab

    switch (action) {
      case 'newTab':
        return this.newTabAndFocus()
      case 'newWindow':
        return this.host.openWindow({ isPrivate: false })
      case 'newPrivateWindow':
        return this.host.openWindow({ isPrivate: true })
      case 'closeTab':
        if (active) this.closeTab(active.id)
        return
      case 'reopenClosedTab':
        return this.reopenClosedTab()
      case 'focusAddress':
        return this.focusAddressBar()
      case 'reload':
        return this.reload()
      case 'hardReload':
        return this.reload(true)
      case 'back':
        return this.back()
      case 'forward':
        return this.forward()
      case 'nextTab':
        return this.selectRelativeTab(1)
      case 'previousTab':
        return this.selectRelativeTab(-1)
      case 'selectLastTab':
        return this.selectTabAt(-1)
      case 'find':
        return this.openFind()
      case 'findNext':
        return this.findAgain(true)
      case 'findPrevious':
        return this.findAgain(false)
      case 'zoomIn':
        return this.zoom(1)
      case 'zoomOut':
        return this.zoom(-1)
      case 'zoomReset':
        return this.zoom(0)
      case 'bookmarkPage':
        if (active && isAllowedWebURL(active.url)) {
          this.host.toggleBookmark({
            url: active.url,
            title: active.title,
            favicon: active.favicon
          })
        }
        return
      case 'toggleBookmarks':
        return this.toggleSidebar('bookmarks')
      case 'toggleHistory':
        return this.toggleSidebar('history')
      case 'toggleDownloads':
        return this.toggleSidebar('downloads')
      case 'openSettings':
        return this.openSidebar('settings')
      case 'devTools':
        if (this.host.devToolsAllowed()) active?.contents.toggleDevTools()
        return
      default: {
        const match = /^selectTab(\d)$/.exec(action)
        if (match) this.selectTabAt(Number(match[1]) - 1)
      }
    }
  }

  showAppMenu(x: number, y: number): void {
    Menu.buildFromTemplate(this.host.buildAppMenu(this)).popup({
      window: this.window,
      x: Math.round(x),
      y: Math.round(y)
    })
  }

  inspectUI(): void {
    if (!this.host.devToolsAllowed()) return
    this.window.webContents.openDevTools({ mode: 'detach' })
  }

  private showPageMenu(tab: Tab, params: Electron.ContextMenuParams): void {
    const contents = tab.contents
    const template = buildPageContextMenu(params as unknown as PageMenuParams, {
      isOrbitUI: false,
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      openInNewTab: (url) =>
        this.createTab({ url, index: this.tabs.indexOf(tab) + 1, activate: false }),
      copyText: (text) => clipboard.writeText(text),
      download: (url) => contents.downloadURL(url),
      copyImageAt: (x, y) => contents.copyImageAt(x, y),
      searchFor: (text) =>
        this.createTab({
          url: SEARCH_ENGINES[this.host.searchEngine()].searchURL(text),
          index: this.tabs.indexOf(tab) + 1
        }),
      edit: (command) => contents[command](),
      replaceMisspelling: (word) => contents.replaceMisspelling(word),
      back: () => contents.navigationHistory.goBack(),
      forward: () => contents.navigationHistory.goForward(),
      reload: () => contents.reload(),
      bookmarkPage: () =>
        this.host.toggleBookmark({ url: tab.url, title: tab.title, favicon: tab.favicon }),
      inspect: (x, y) => {
        if (this.host.devToolsAllowed()) contents.inspectElement(x, y)
      }
    })

    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window: this.window })
    }
  }

  /** Shared hardening and wiring for Orbit's own UI pages. */
  private prepareUIContents(contents: Electron.WebContents, role: ViewRole): void {
    this.host.register(contents, role, this)

    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.on('before-input-event', (event, input) => this.handleInput(event, input))
    contents.on('context-menu', (_event, params) => {
      const template = buildPageContextMenu(params as unknown as PageMenuParams, {
        isOrbitUI: true,
        canGoBack: false,
        canGoForward: false,
        openInNewTab: () => undefined,
        copyText: (text) => clipboard.writeText(text),
        download: () => undefined,
        copyImageAt: () => undefined,
        searchFor: () => undefined,
        edit: (command) => contents[command](),
        replaceMisspelling: (word) => contents.replaceMisspelling(word),
        back: () => undefined,
        forward: () => undefined,
        reload: () => undefined,
        bookmarkPage: () => undefined,
        inspect: () => undefined
      })

      if (template.length > 0) Menu.buildFromTemplate(template).popup({ window: this.window })
    })
  }

  // ---------------------------------------------------------------------------
  // Teardown

  focus(): void {
    if (this.window.isMinimized()) this.window.restore()
    this.window.focus()
  }

  get isDestroyed(): boolean {
    return this.destroyed
  }

  private destroy(): void {
    if (this.destroyed) return

    this.destroyed = true

    if (this.stateTimer) clearTimeout(this.stateTimer)

    // Views are not destroyed with their window; close them explicitly.
    for (const tab of this.tabs) {
      this.host.cancelPermissionPrompts(tab.contents)
      if (!tab.contents.isDestroyed()) tab.contents.close()
    }

    for (const view of [this.sidebarView, this.suggestionsView]) {
      if (view && !view.webContents.isDestroyed()) view.webContents.close()
    }

    this.tabs = []
    this.activeTabId = null
    this.sidebarView = null
    this.suggestionsView = null
    this.host.onClosed(this)
  }
}
