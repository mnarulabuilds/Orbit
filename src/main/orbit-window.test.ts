import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => (await import('../test/fake-electron')).electronModule)
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))
vi.mock('../../resources/icon.png?asset', () => ({ default: 'icon.png' }))

import {
  FakeBrowserWindow,
  FakeWebContents,
  FakeWebContentsView,
  Menu,
  clipboard,
  popups,
  resetFakes
} from '../test/fake-electron'
import { orbitPageURL } from './renderer-pages'
import {
  DEFAULT_CHROME_HEIGHT,
  OrbitWindow,
  SIDEBAR_WIDTH,
  SUGGESTION_PADDING,
  SUGGESTION_ROW_HEIGHT,
  type WindowHost
} from './orbit-window'

type MenuItem = { label?: string; click?: () => void; type?: string }

function makeHost(overrides: Partial<WindowHost> = {}): WindowHost {
  return {
    platform: 'linux',
    session: {} as Electron.Session,
    register: vi.fn(),
    searchEngine: () => 'google',
    suggestions: vi.fn(async () => [
      { kind: 'search' as const, title: 'cats', url: 'https://www.google.com/search?q=cats' },
      { kind: 'history' as const, title: 'Cats', url: 'https://cats.test/' }
    ]),
    recordVisit: vi.fn(async () => 'visit-1'),
    updateVisitTitle: vi.fn(),
    toggleBookmark: vi.fn(),
    activeDownloads: () => 0,
    openWindow: vi.fn(),
    cancelPermissionPrompts: vi.fn(),
    permissionPrompts: () => [],
    onStateChanged: vi.fn(),
    onClosing: vi.fn(),
    onClosed: vi.fn(),
    buildAppMenu: () => [{ label: 'Menu item' }],
    devToolsAllowed: () => true,
    ...overrides
  }
}

function setup(options: ConstructorParameters<typeof OrbitWindow>[1] = {}, host = makeHost()) {
  const orbit = new OrbitWindow(host, options)
  const window = FakeBrowserWindow.instances.at(-1)!
  return { orbit, window, host, chrome: window.webContents }
}

const tabViews = (): FakeWebContentsView[] =>
  FakeWebContentsView.instances.filter((view) => view.options.webPreferences?.preload === undefined)

const lastState = (chrome: FakeWebContents) =>
  chrome.send.mock.calls.filter(([channel]) => channel === 'browser:state').at(-1)?.[1]

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const lastPopupItems = (): MenuItem[] => popups.at(-1)!.template as MenuItem[]

const input = (key: string, modifiers: Partial<Electron.Input> = {}): Electron.Input =>
  ({
    type: 'keyDown',
    key,
    control: false,
    meta: false,
    alt: false,
    shift: false,
    ...modifiers
  }) as Electron.Input

beforeEach(() => {
  resetFakes()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('OrbitWindow tabs', () => {
  it('opens with one tab showing the search engine home page', async () => {
    const { chrome, host, orbit } = setup()

    expect(chrome.loadFile).toHaveBeenCalledWith(expect.stringMatching(/index\.html$/), {
      query: {}
    })
    expect(tabViews()).toHaveLength(1)
    expect(tabViews()[0].webContents.loadURL).toHaveBeenCalledWith('https://www.google.com/')
    expect(host.register).toHaveBeenCalledWith(chrome, 'chrome', orbit)

    await flush()
    expect(lastState(chrome)).toMatchObject({ isPrivate: false, sidebar: null, zoomPercent: 100 })
    expect(host.onStateChanged).toHaveBeenCalledWith(orbit)
  })

  it('creates, switches, moves, pins and closes tabs', async () => {
    const { orbit, chrome, window } = setup()
    const first = orbit.activeTab!
    const second = orbit.createTab({ url: 'https://two.test/' })
    const third = orbit.createTab({ url: 'https://three.test/', activate: false })

    expect(orbit.activeTab).toBe(second)
    expect(window.children.at(-1)?.webContents).toBe(second.contents)

    orbit.moveTab(third.id, 0)
    orbit.togglePin(second.id)
    orbit.togglePin('missing')
    orbit.sendStateNow()

    expect(lastState(chrome).tabs.map((tab: { id: string }) => tab.id)).toEqual([
      second.id,
      third.id,
      first.id
    ])

    orbit.activateTab(first.id)
    orbit.activateTab('missing')
    expect(orbit.activeTab).toBe(first)

    // Closing the active last tab selects its neighbour on the left.
    orbit.closeTab(first.id)
    expect(orbit.activeTab).toBe(third)
    expect(first.contents.close).toHaveBeenCalled()
    expect(orbit.tabCount).toBe(2)

    orbit.closeTab(third.id)
    orbit.closeTab('missing')
    expect(orbit.tabCount).toBe(1)
  })

  it('reopens closed tabs where they were', () => {
    const { orbit } = setup()
    const first = orbit.activeTab!
    ;(first.contents as unknown as FakeWebContents).url = 'https://one.test/'
    const second = orbit.createTab({ url: 'https://two.test/' })

    expect(orbit.canReopenClosedTab).toBe(false)
    orbit.closeTab(first.id)
    expect(orbit.canReopenClosedTab).toBe(true)

    orbit.reopenClosedTab()
    orbit.reopenClosedTab()

    expect(orbit.tabCount).toBe(2)
    expect(orbit.activeTab?.url).toBe('https://one.test/')
    expect(orbit.snapshot()?.tabs.map((tab) => tab.url)).toEqual([
      'https://one.test/',
      'https://two.test/'
    ])
    expect(second.contents.isDestroyed()).toBe(false)
  })

  it('duplicates tabs and closes others or tabs to the right', () => {
    const { orbit } = setup()
    const first = orbit.activeTab!
    ;(first.contents as unknown as FakeWebContents).url = 'https://one.test/'

    orbit.duplicateTab(first.id)
    orbit.duplicateTab('missing')
    orbit.createTab({ url: 'https://three.test/' })
    expect(orbit.tabCount).toBe(3)

    orbit.closeTabsToRight(first.id)
    expect(orbit.tabCount).toBe(1)

    orbit.createTab({ url: 'https://four.test/' })
    orbit.closeOtherTabs(first.id)
    expect(orbit.tabCount).toBe(1)
  })

  it('closes the window when its last tab closes', () => {
    const { orbit, window, host } = setup()

    orbit.closeTab(orbit.activeTab!.id)

    expect(window.destroyed).toBe(true)
    expect(host.onClosing).toHaveBeenCalledWith(orbit)
    expect(host.onClosed).toHaveBeenCalledWith(orbit)
    expect(orbit.isDestroyed).toBe(true)
  })

  it('restores saved tabs and loads background tabs lazily', () => {
    const { orbit } = setup({
      restore: {
        tabs: [
          { url: 'https://pinned.test/', isPinned: true },
          { url: 'https://active.test/', isPinned: false },
          { url: 'https://later.test/', isPinned: false }
        ],
        activeIndex: 1
      }
    })

    const [pinned, active, later] = tabViews()

    expect(pinned.webContents.loadURL).not.toHaveBeenCalled()
    expect(active.webContents.loadURL).toHaveBeenCalledWith('https://active.test/')
    expect(later.webContents.loadURL).not.toHaveBeenCalled()

    const state = orbit.buildState()
    expect(state.tabs[0]).toMatchObject({ title: 'pinned.test', isPinned: true, isLoading: false })
    expect(state.url).toBe('https://active.test/')

    orbit.activateTab(state.tabs[2].id)
    expect(later.webContents.loadURL).toHaveBeenCalledWith('https://later.test/')
  })

  it('snapshots only web tabs, keeping the active index', () => {
    const { orbit } = setup()
    ;(orbit.activeTab!.contents as unknown as FakeWebContents).url = 'about:blank'
    expect(orbit.snapshot()).toBeNull()

    const tab = orbit.createTab({ url: 'https://a.test/' })
    ;(tab.contents as unknown as FakeWebContents).url = 'https://a.test/'

    expect(orbit.snapshot()).toEqual({
      tabs: [{ url: 'https://a.test/', isPinned: false }],
      activeIndex: 0
    })
  })

  it('opens new tabs from the tab menu and focuses the address bar', () => {
    const { orbit, chrome } = setup()
    const tab = orbit.activeTab!

    orbit.showTabMenu('missing')
    expect(popups).toHaveLength(0)

    orbit.showTabMenu(tab.id)
    const items = lastPopupItems()

    items.find((item) => item.label === 'Pin Tab')!.click!()
    items.find((item) => item.label === 'Duplicate')!.click!()
    items.find((item) => item.label === 'New Tab')!.click!()

    expect(orbit.tabCount).toBe(3)
    expect(chrome.focus).toHaveBeenCalled()
    expect(chrome.send).toHaveBeenCalledWith('browser:focus-address')

    for (const label of [
      'Close Tabs to the Right',
      'Close Other Tabs',
      'Reopen Closed Tab',
      'Close Tab'
    ]) {
      lastPopupItems().find((item) => item.label === label)!.click!()
    }
  })
})

describe('OrbitWindow navigation', () => {
  it('navigates the active tab from typed input', () => {
    const { orbit } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    orbit.navigate('example.com')
    expect(contents.loadURL).toHaveBeenLastCalledWith('https://example.com/')
    expect(contents.focus).toHaveBeenCalled()

    orbit.openURL('https://b.test/', 'current')
    expect(contents.loadURL).toHaveBeenLastCalledWith('https://b.test/')

    orbit.openURL('javascript:alert(1)', 'current')
    expect(contents.loadURL).toHaveBeenLastCalledWith('https://b.test/')

    orbit.openURL('https://c.test/', 'new-tab')
    expect(orbit.tabCount).toBe(2)
  })

  it('goes back, forward, reloads and stops', () => {
    const { orbit } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    orbit.back()
    orbit.forward()
    expect(contents.navigationHistory.goBack).not.toHaveBeenCalled()

    contents.canGoBackValue = true
    contents.canGoForwardValue = true
    orbit.back()
    orbit.forward()
    orbit.reload()
    orbit.reload(true)
    orbit.stop()

    expect(contents.navigationHistory.goBack).toHaveBeenCalled()
    expect(contents.navigationHistory.goForward).toHaveBeenCalled()
    expect(contents.reload).toHaveBeenCalled()
    expect(contents.reloadIgnoringCache).toHaveBeenCalled()
    expect(contents.stop).toHaveBeenCalled()
  })

  it('records history and fills in titles', async () => {
    const { orbit, host } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    contents.url = 'https://a.test/'
    contents.title = 'A page'
    contents.emit('did-navigate', {}, 'https://a.test/')
    await flush()

    expect(host.recordVisit).toHaveBeenCalledWith('https://a.test/')
    expect(host.updateVisitTitle).toHaveBeenCalledWith('visit-1', 'A page')

    contents.emit('page-title-updated', {}, 'Renamed')
    expect(host.updateVisitTitle).toHaveBeenLastCalledWith('visit-1', 'Renamed')

    contents.emit('did-navigate-in-page', {}, 'https://a.test/#part', false)
    expect(host.recordVisit).toHaveBeenCalledTimes(1)

    contents.emit('did-navigate-in-page', {}, 'https://a.test/#part', true)
    expect(host.recordVisit).toHaveBeenCalledTimes(2)
  })

  it('does not record history in private windows', () => {
    const { orbit, host } = setup({ isPrivate: true })
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    contents.emit('did-navigate', {}, 'https://a.test/')

    expect(host.recordVisit).not.toHaveBeenCalled()
    expect(orbit.buildState().isPrivate).toBe(true)
  })

  it('shows an error page for failed loads and retries the failed address', () => {
    const { orbit } = setup()
    const tab = orbit.activeTab!
    const contents = tab.contents as unknown as FakeWebContents

    contents.emit('did-start-navigation', {
      url: 'https://down.test/',
      isMainFrame: true,
      isSameDocument: false
    })
    contents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://down.test/', true)

    expect(contents.loadFile).toHaveBeenLastCalledWith(expect.stringMatching(/error\.html$/), {
      query: { url: 'https://down.test/', code: '-105', description: 'ERR_NAME_NOT_RESOLVED' }
    })

    contents.emit('did-navigate', {}, contents.url)

    expect(orbit.buildState()).toMatchObject({
      url: 'https://down.test/',
      title: 'Can’t reach this page'
    })

    orbit.reload()
    expect(contents.loadURL).toHaveBeenLastCalledWith('https://down.test/')

    contents.emit('did-navigate', {}, 'https://up.test/')
    expect(tab.error).toBeNull()
  })

  it('ignores aborted, subframe and stale failures', () => {
    const { orbit } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents
    const loads = (): number => contents.loadFile.mock.calls.length

    contents.emit('did-start-navigation', {
      url: 'https://new.test/',
      isMainFrame: true,
      isSameDocument: false
    })
    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://new.test/', true)
    contents.emit('did-fail-load', {}, -105, 'x', 'https://new.test/', false)
    contents.emit('did-fail-load', {}, -105, 'x', 'https://old.test/', true)
    contents.emit('did-fail-load', {}, -105, 'x', orbitPageURL('error'), true)

    expect(loads()).toBe(0)

    contents.emit('did-redirect-navigation', { url: 'https://redirected.test/', isMainFrame: true })
    contents.emit('did-fail-load', {}, -105, 'x', 'https://redirected.test/', true)
    expect(loads()).toBe(1)
  })

  it('restores error details when returning to an error page', () => {
    const { orbit } = setup()
    const tab = orbit.activeTab!
    const errorURL = `${orbitPageURL('error')}?url=${encodeURIComponent('https://x.test/')}&code=-106`

    ;(tab.contents as unknown as FakeWebContents).emit('did-navigate', {}, errorURL)

    expect(tab.error).toEqual({ url: 'https://x.test/', code: -106, description: '' })
  })

  it('shows an error page when the page crashes', () => {
    const { orbit } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents
    contents.url = 'https://a.test/'

    contents.emit('render-process-gone', {}, { reason: 'clean-exit' })
    expect(contents.loadFile).not.toHaveBeenCalled()

    contents.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(contents.loadFile).toHaveBeenCalledWith(expect.stringMatching(/error\.html$/), {
      query: expect.objectContaining({ code: '-1000' })
    })
  })

  it('blocks navigation to non-web schemes', () => {
    const { orbit } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents
    const event = (): { preventDefault: ReturnType<typeof vi.fn> } => ({ preventDefault: vi.fn() })

    const blocked = event()
    contents.emit('will-navigate', blocked, 'file:///etc/passwd')
    const redirected = event()
    contents.emit('will-redirect', redirected, 'smb://share')
    const allowed = event()
    contents.emit('will-navigate', allowed, 'https://ok.test/')

    expect(blocked.preventDefault).toHaveBeenCalled()
    expect(redirected.preventDefault).toHaveBeenCalled()
    expect(allowed.preventDefault).not.toHaveBeenCalled()
  })

  it('opens popups as tabs and denies the native window', () => {
    const { orbit } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    expect(
      contents.windowOpenHandler!({ url: 'https://popup.test/', disposition: 'foreground-tab' })
    ).toEqual({
      action: 'deny'
    })
    expect(orbit.tabCount).toBe(2)
    expect(orbit.activeTab?.url).toBe('https://popup.test/')

    contents.windowOpenHandler!({ url: 'https://bg.test/', disposition: 'background-tab' })
    contents.windowOpenHandler!({ url: 'file:///x', disposition: 'foreground-tab' })
    expect(orbit.tabCount).toBe(3)
    expect(orbit.activeTab?.url).toBe('https://popup.test/')
  })

  it('tracks favicons, loading and permission prompt cleanup', async () => {
    const { orbit, host, chrome } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    contents.emit('page-favicon-updated', {}, [
      'data:image/png;base64,xx',
      'https://a.test/icon.png'
    ])
    contents.loading = true
    contents.emit('did-start-loading')
    contents.emit('did-start-navigation', {
      url: 'https://a.test/',
      isMainFrame: true,
      isSameDocument: true
    })
    expect(host.cancelPermissionPrompts).not.toHaveBeenCalled()
    contents.emit('did-start-navigation', {
      url: 'https://b.test/',
      isMainFrame: true,
      isSameDocument: false
    })
    expect(host.cancelPermissionPrompts).toHaveBeenCalledWith(contents)
    await flush()

    expect(lastState(chrome)).toMatchObject({ isLoading: true })
    expect(lastState(chrome).tabs[0]).toMatchObject({
      favicon: 'https://a.test/icon.png',
      isLoading: true
    })

    contents.emit('page-favicon-updated', {}, [])
    contents.emit('did-stop-loading')
    expect(orbit.buildState().tabs[0].favicon).toBeNull()
  })
})

describe('OrbitWindow layout and panels', () => {
  it('lays out the page below the toolbar and beside the sidebar', () => {
    const { orbit, window, chrome } = setup()
    const tab = tabViews()[0]

    expect(tab.bounds).toEqual({
      x: 0,
      y: DEFAULT_CHROME_HEIGHT,
      width: 1200,
      height: 800 - DEFAULT_CHROME_HEIGHT
    })

    orbit.setChromeHeight(120.4)
    orbit.setChromeHeight(10)
    orbit.setChromeHeight(1000)
    expect(tab.bounds.y).toBe(120)

    orbit.toggleSidebar('history')
    const sidebar = FakeWebContentsView.instances.find(
      (view) => view.options.webPreferences?.preload
    )!

    expect(sidebar.webContents.loadFile).toHaveBeenCalledWith(
      expect.stringMatching(/sidebar\.html$/),
      {
        query: {}
      }
    )
    expect(tab.bounds.width).toBe(1200 - SIDEBAR_WIDTH)
    expect(sidebar.bounds).toEqual({
      x: 1200 - SIDEBAR_WIDTH,
      y: 120,
      width: SIDEBAR_WIDTH,
      height: 680
    })
    expect(window.children.at(-1)).toBe(sidebar)
    expect(orbit.getSidebarPanel()).toBe('history')

    // Switching panels reuses the sidebar view.
    orbit.toggleSidebar('bookmarks')
    expect(sidebar.webContents.send).toHaveBeenLastCalledWith('sidebar:panel', 'bookmarks')
    expect(tab.bounds.width).toBe(1200 - SIDEBAR_WIDTH)

    // New tabs stay below the sidebar.
    orbit.createTab({ url: 'https://new.test/' })
    expect(window.children.at(-1)).toBe(sidebar)

    window.size = [1000, 700]
    window.emit('resize')
    expect(sidebar.bounds.x).toBe(1000 - SIDEBAR_WIDTH)

    sidebar.webContents.focused = true
    orbit.toggleSidebar('bookmarks')
    expect(orbit.getSidebarPanel()).toBeNull()
    expect(window.children).not.toContain(sidebar)
    expect(orbit.activeTab!.contents.focus).toHaveBeenCalled()
    expect(orbit.activeTab!.view.getBounds().width).toBe(1000)

    orbit.closeSidebar()
    expect(orbit.uiContents()).toEqual([chrome, sidebar.webContents])
  })

  it('shows, updates and hides address suggestions above everything', async () => {
    const { orbit, window, chrome, host } = setup()

    orbit.openSidebar('downloads')
    await orbit.querySuggestions('cats', { x: 100, y: 40, width: 600, height: 34 })

    const popup = FakeWebContentsView.instances.at(-1)!
    expect(window.children.at(-1)).toBe(popup)
    expect(popup.bounds).toEqual({
      x: 100,
      y: 78,
      width: 600,
      height: 2 * SUGGESTION_ROW_HEIGHT + SUGGESTION_PADDING
    })
    expect(chrome.send).toHaveBeenLastCalledWith(
      'suggestions:state',
      expect.objectContaining({ selectedIndex: -1 })
    )

    orbit.selectSuggestion(1)
    orbit.selectSuggestion(9)
    expect(orbit.getSuggestionsState().selectedIndex).toBe(1)
    expect(popup.webContents.send).toHaveBeenLastCalledWith(
      'suggestions:state',
      expect.objectContaining({ selectedIndex: 1 })
    )

    window.emit('resize')
    expect(window.children).not.toContain(popup)
    expect(orbit.getSuggestionsState().items).toEqual([])
    orbit.selectSuggestion(0)
    expect(orbit.getSuggestionsState().selectedIndex).toBe(-1)

    // Stale results and empty results do not show the popup.
    const pending = orbit.querySuggestions('dogs', { x: 0, y: 0, width: 1, height: 1 })
    orbit.hideSuggestions()
    await pending
    expect(window.children).not.toContain(popup)

    vi.mocked(host.suggestions).mockResolvedValueOnce([])
    await orbit.querySuggestions('zzz', { x: 0, y: 0, width: 1, height: 1 })
    await orbit.querySuggestions('   ', { x: 0, y: 0, width: 1, height: 1 })
    expect(window.children).not.toContain(popup)
  })

  it('zooms the active tab', () => {
    const { orbit } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    orbit.zoom(1)
    expect(contents.zoomFactor).toBe(1.1)
    contents.emit('zoom-changed', {}, 'in')
    expect(contents.zoomFactor).toBe(1.25)
    contents.emit('zoom-changed', {}, 'out')
    orbit.zoom(-1)
    expect(contents.zoomFactor).toBe(1)
    orbit.zoom(1)
    orbit.zoom(0)
    expect(orbit.buildState().zoomPercent).toBe(100)
  })

  it('finds in page and reports results for the active tab', () => {
    const { orbit, chrome } = setup()
    const contents = orbit.activeTab!.contents as unknown as FakeWebContents

    orbit.openFind()
    expect(chrome.send).toHaveBeenCalledWith('find:show')

    orbit.find({ text: 'orbit', forward: true, findNext: false })
    expect(contents.findInPage).toHaveBeenLastCalledWith('orbit', { forward: true, findNext: true })

    orbit.runShortcut('findNext')
    expect(contents.findInPage).toHaveBeenLastCalledWith('orbit', {
      forward: true,
      findNext: false
    })
    orbit.runShortcut('findPrevious')
    expect(contents.findInPage).toHaveBeenLastCalledWith('orbit', {
      forward: false,
      findNext: false
    })

    contents.emit('found-in-page', {}, { activeMatchOrdinal: 2, matches: 5 })
    expect(chrome.send).toHaveBeenLastCalledWith('find:result', {
      activeMatchOrdinal: 2,
      matches: 5
    })

    orbit.find({ text: '', forward: true, findNext: false })
    expect(contents.stopFindInPage).toHaveBeenCalledWith('clearSelection')
    expect(chrome.send).toHaveBeenLastCalledWith('find:result', {
      activeMatchOrdinal: 0,
      matches: 0
    })

    // Switching tabs closes the find bar and clears highlights.
    orbit.find({ text: 'orbit', forward: true, findNext: false })
    const other = orbit.createTab({ url: 'https://b.test/' })
    expect(chrome.send).toHaveBeenCalledWith('find:hide')
    ;(other.contents as unknown as FakeWebContents).emit(
      'found-in-page',
      {},
      { activeMatchOrdinal: 1, matches: 1 }
    )
    contents.emit('found-in-page', {}, { activeMatchOrdinal: 9, matches: 9 })
    expect(chrome.send).not.toHaveBeenCalledWith('find:result', {
      activeMatchOrdinal: 9,
      matches: 9
    })

    orbit.runShortcut('findNext')
    expect(chrome.send).toHaveBeenLastCalledWith('find:show')
    orbit.stopFind()
    expect(other.contents.stopFindInPage).toHaveBeenCalled()
  })

  it('publishes permission prompts and opens the app menu', () => {
    const prompts = [
      {
        id: 'p',
        origin: 'https://a.test',
        permission: 'geolocation',
        description: 'know your location'
      }
    ]
    const { orbit, chrome } = setup({}, makeHost({ permissionPrompts: () => prompts }))

    orbit.publishPermissionPrompts()
    expect(chrome.send).toHaveBeenLastCalledWith('permission:prompts', prompts)

    orbit.showAppMenu(10.6, 20.2)
    expect(popups.at(-1)?.options).toMatchObject({ x: 11, y: 20 })

    orbit.inspectUI()
    expect(chrome.openDevTools).toHaveBeenCalledWith({ mode: 'detach' })
  })

  it('does not open developer tools when they are gated off', () => {
    const { orbit, chrome } = setup({}, makeHost({ devToolsAllowed: () => false }))
    const tab = orbit.activeTab!.contents as unknown as FakeWebContents

    orbit.runShortcut('devTools')
    orbit.inspectUI()
    tab.emit(
      'context-menu',
      {},
      {
        x: 1,
        y: 2,
        linkURL: '',
        srcURL: '',
        mediaType: 'none',
        selectionText: '',
        isEditable: false,
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: {}
      }
    )
    lastPopupItems()
      .find((item) => item.label === 'Inspect')
      ?.click?.()

    expect(tab.toggleDevTools).not.toHaveBeenCalled()
    expect(chrome.openDevTools).not.toHaveBeenCalled()
    expect(tab.inspectElement).not.toHaveBeenCalled()
    expect(FakeBrowserWindow.instances.at(-1)!.options.webPreferences).toMatchObject({
      devTools: false
    })
  })
})

describe('OrbitWindow shortcuts and menus', () => {
  it('dispatches keyboard shortcuts from any Orbit web contents', () => {
    const { orbit, chrome, host } = setup()
    const tab = orbit.activeTab!.contents as unknown as FakeWebContents

    const event = { preventDefault: vi.fn() }
    tab.emit('before-input-event', event, input('t', { control: true }))
    expect(event.preventDefault).toHaveBeenCalled()
    expect(orbit.tabCount).toBe(2)

    const plain = { preventDefault: vi.fn() }
    chrome.emit('before-input-event', plain, input('a'))
    expect(plain.preventDefault).not.toHaveBeenCalled()

    chrome.emit('before-input-event', { preventDefault: vi.fn() }, input('n', { control: true }))
    chrome.emit(
      'before-input-event',
      { preventDefault: vi.fn() },
      input('N', { control: true, shift: true })
    )
    expect(host.openWindow).toHaveBeenCalledWith({ isPrivate: false })
    expect(host.openWindow).toHaveBeenCalledWith({ isPrivate: true })
  })

  it('runs every shortcut action', () => {
    const { orbit, host, chrome } = setup()
    const first = orbit.activeTab!
    ;(first.contents as unknown as FakeWebContents).url = 'https://one.test/'
    orbit.createTab({ url: 'https://two.test/' })
    const active = (): FakeWebContents => orbit.activeTab!.contents as unknown as FakeWebContents

    orbit.runShortcut('selectTab1')
    expect(orbit.activeTab).toBe(first)
    orbit.runShortcut('selectTab8')
    expect(orbit.activeTab).toBe(first)
    orbit.runShortcut('selectLastTab')
    orbit.runShortcut('nextTab')
    expect(orbit.activeTab).toBe(first)
    orbit.runShortcut('previousTab')
    expect(orbit.activeTab).not.toBe(first)

    orbit.runShortcut('focusAddress')
    expect(chrome.send).toHaveBeenCalledWith('browser:focus-address')

    orbit.runShortcut('reload')
    orbit.runShortcut('hardReload')
    expect(active().reload).toHaveBeenCalled()
    expect(active().reloadIgnoringCache).toHaveBeenCalled()

    active().canGoBackValue = true
    active().canGoForwardValue = true
    orbit.runShortcut('back')
    orbit.runShortcut('forward')
    expect(active().navigationHistory.goBack).toHaveBeenCalled()
    expect(active().navigationHistory.goForward).toHaveBeenCalled()

    orbit.runShortcut('zoomIn')
    orbit.runShortcut('zoomOut')
    orbit.runShortcut('zoomReset')
    orbit.runShortcut('find')

    active().url = 'https://two.test/'
    orbit.runShortcut('bookmarkPage')
    expect(host.toggleBookmark).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://two.test/' })
    )

    orbit.runShortcut('toggleBookmarks')
    expect(orbit.getSidebarPanel()).toBe('bookmarks')
    orbit.runShortcut('toggleHistory')
    orbit.runShortcut('toggleDownloads')
    orbit.runShortcut('openSettings')
    expect(orbit.getSidebarPanel()).toBe('settings')

    orbit.runShortcut('devTools')
    expect(active().toggleDevTools).toHaveBeenCalled()

    orbit.runShortcut('closeTab')
    expect(orbit.tabCount).toBe(1)
    orbit.runShortcut('reopenClosedTab')
    expect(orbit.tabCount).toBe(2)
  })

  it('shows page context menus with working actions', () => {
    const { orbit } = setup()
    const tab = orbit.activeTab!
    const contents = tab.contents as unknown as FakeWebContents

    contents.emit(
      'context-menu',
      {},
      {
        x: 5,
        y: 6,
        linkURL: 'https://link.test/',
        srcURL: '',
        mediaType: 'none',
        selectionText: 'orbit',
        isEditable: false,
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: {}
      }
    )

    const items = lastPopupItems()
    items.find((item) => item.label === 'Open Link in New Tab')!.click!()
    items.find((item) => item.label === 'Copy Link Address')!.click!()
    items.find((item) => item.label === 'Save Link As…')!.click!()
    items.find((item) => item.label === 'Copy')!.click!()
    items.find((item) => item.label?.startsWith('Search for'))!.click!()
    items.find((item) => item.label === 'Inspect')!.click!()

    expect(orbit.tabCount).toBe(3)
    expect(clipboard.writeText).toHaveBeenCalledWith('https://link.test/')
    expect(contents.downloadURL).toHaveBeenCalledWith('https://link.test/')
    expect(contents.copy).toHaveBeenCalled()
    expect(contents.inspectElement).toHaveBeenCalledWith(5, 6)

    contents.emit(
      'context-menu',
      {},
      {
        x: 0,
        y: 0,
        linkURL: '',
        srcURL: 'https://img.test/a.png',
        mediaType: 'image',
        selectionText: '',
        isEditable: true,
        misspelledWord: 'teh',
        dictionarySuggestions: ['the'],
        editFlags: { canCopy: true }
      }
    )
    const imageItems = lastPopupItems()
    imageItems.find((item) => item.label === 'Copy Image')!.click!()
    imageItems.find((item) => item.label === 'the')!.click!()
    expect(contents.copyImageAt).toHaveBeenCalledWith(0, 0)
    expect(contents.replaceMisspelling).toHaveBeenCalledWith('the')

    contents.emit(
      'context-menu',
      {},
      {
        x: 0,
        y: 0,
        linkURL: '',
        srcURL: '',
        mediaType: 'none',
        selectionText: '',
        isEditable: false,
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: {}
      }
    )
    const pageItems = lastPopupItems()
    for (const label of ['Back', 'Forward', 'Reload', 'Bookmark This Page']) {
      pageItems.find((item) => item.label === label)!.click!()
    }
    expect(contents.navigationHistory.goBack).toHaveBeenCalled()
    expect(contents.reload).toHaveBeenCalled()
  })

  it('hardens Orbit UI pages', () => {
    const { chrome } = setup()
    const navigation = { preventDefault: vi.fn() }

    chrome.emit('will-navigate', navigation, 'https://evil.test/')
    expect(navigation.preventDefault).toHaveBeenCalled()
    expect(
      chrome.windowOpenHandler!({ url: 'https://x.test/', disposition: 'new-window' })
    ).toEqual({
      action: 'deny'
    })

    const before = Menu.buildFromTemplate.mock.calls.length
    chrome.emit(
      'context-menu',
      {},
      {
        x: 0,
        y: 0,
        linkURL: '',
        srcURL: '',
        mediaType: 'none',
        selectionText: '',
        isEditable: false,
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: {}
      }
    )
    expect(Menu.buildFromTemplate.mock.calls.length).toBe(before)

    chrome.emit(
      'context-menu',
      {},
      {
        x: 0,
        y: 0,
        linkURL: 'https://x.test/',
        srcURL: '',
        mediaType: 'none',
        selectionText: 'text',
        isEditable: true,
        misspelledWord: 'teh',
        dictionarySuggestions: ['the'],
        editFlags: { canCopy: true }
      }
    )
    const items = lastPopupItems()
    expect(items.map((item) => item.label)).not.toContain('Open Link in New Tab')
    items.find((item) => item.label === 'Copy')!.click!()
    items.find((item) => item.label === 'the')!.click!()
    expect(chrome.copy).toHaveBeenCalled()
    expect(chrome.replaceMisspelling).toHaveBeenCalledWith('the')
  })
})

describe('OrbitWindow lifecycle', () => {
  it('closes every view when the window closes and stops sending', () => {
    const { orbit, window, host, chrome } = setup()

    orbit.openSidebar('history')
    orbit.createTab({ url: 'https://b.test/' })
    const views = FakeWebContentsView.instances

    window.close()

    expect(views.every((view) => view.webContents.isDestroyed())).toBe(true)
    expect(host.cancelPermissionPrompts).toHaveBeenCalled()

    chrome.send.mockClear()
    orbit.send('find:show')
    orbit.sendToSidebar('find:show')
    orbit.scheduleState()
    orbit.sendStateNow()
    orbit.layout()
    orbit.activateTab('anything')
    expect(chrome.send).not.toHaveBeenCalled()

    window.emit('closed')
    expect(host.onClosed).toHaveBeenCalledTimes(1)
  })

  it('shows itself when ready and can be focused', () => {
    const { orbit, window } = setup()

    window.emit('ready-to-show')
    expect(window.show).toHaveBeenCalled()

    window.minimized = true
    orbit.focus()
    expect(window.restore).toHaveBeenCalled()
    expect(window.focus).toHaveBeenCalled()
  })

  it('uses the Orbit icon and private window styling', () => {
    setup({ isPrivate: true })
    const window = FakeBrowserWindow.instances.at(-1)!

    expect(window.options).toMatchObject({ icon: 'icon.png', title: 'Orbit — Private' })

    setup({}, makeHost({ platform: 'win32' }))
    expect(FakeBrowserWindow.instances.at(-1)!.options.icon).toBe('icon.png')

    // macOS uses the app bundle's icon instead of a window icon.
    setup({}, makeHost({ platform: 'darwin' }))
    expect(FakeBrowserWindow.instances.at(-1)!.options.icon).toBeUndefined()
  })
})
