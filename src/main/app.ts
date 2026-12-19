import { BrowserWindow, Menu, app, ipcMain, session } from 'electron'
import { electronApp, is } from '@electron-toolkit/utils'
import { randomUUID } from 'node:crypto'
import icon from '../../resources/icon.png?asset'
import { isAllowedWebURL } from '../shared/address'
import type { InvokeChannel, InvokeChannels, SendChannel, SendChannels } from '../shared/ipc'
import {
  SIDEBAR_PANELS,
  type DownloadAction,
  type NewBookmark,
  type SidebarPanel
} from '../shared/types'
import { isRecord, parseSettingsPatch } from '../shared/validate'
import { cleanUserAgent } from './browser-utils'
import { DownloadManager } from './downloads'
import { buildApplicationMenu, buildToolbarMenu, type AppMenuOptions } from './menus'
import { OrbitWindow, type ViewRole, type WindowHost } from './orbit-window'
import { PermissionController } from './permissions'
import {
  addBookmark,
  getBookmarks,
  onBookmarksChanged,
  removeBookmark
} from './services/bookmark-service'
import {
  addHistoryEntry,
  clearHistory,
  getHistory,
  onHistoryChanged,
  removeHistoryEntry,
  searchHistory,
  updateHistoryTitle
} from './services/history-service'
import {
  loadSession,
  saveSessionNow,
  scheduleSessionSave,
  type SavedSession
} from './services/session-service'
import {
  currentSettings,
  getSitePermissions,
  loadSettings,
  onSettingsChanged,
  removeSitePermission,
  setSitePermission,
  updateSettings
} from './services/settings-service'
import type { ShortcutAction } from './shortcuts'
import { buildSuggestions } from './suggestions'

type Owner = { window: OrbitWindow; role: ViewRole }

const MAX_INPUT_LENGTH = 2048
const DOWNLOAD_ACTIONS: readonly DownloadAction[] = [
  'open',
  'show',
  'cancel',
  'pause',
  'resume',
  'remove'
]

const owners = new Map<number, Owner>()
const windows = new Set<OrbitWindow>()
const configuredSessions = new WeakSet<Electron.Session>()
let isQuitting = false

export const downloads = new DownloadManager()

export const permissions = new PermissionController<OrbitWindow>(
  (contents) => {
    const owner = owners.get(contents.id)
    return owner?.role === 'tab'
      ? { window: owner.window, isPrivate: owner.window.isPrivate }
      : null
  },
  { load: getSitePermissions, save: setSitePermission },
  (window) => window.publishPermissionPrompts()
)

// -----------------------------------------------------------------------------
// Windows

function openWindows(): OrbitWindow[] {
  return [...windows].filter((window) => !window.isDestroyed)
}

function normalWindows(): OrbitWindow[] {
  return openWindows().filter((window) => !window.isPrivate)
}

function sessionSnapshot(list = normalWindows()): SavedSession {
  return {
    windows: list
      .map((window) => window.snapshot())
      .filter((saved): saved is NonNullable<typeof saved> => saved !== null)
  }
}

function configureSession(target: Electron.Session, isPrivate: boolean): void {
  if (configuredSessions.has(target)) return

  configuredSessions.add(target)
  permissions.attach(target, isPrivate)
  downloads.attach(target)
}

function menuOptions(window: OrbitWindow | undefined): AppMenuOptions {
  return {
    platform: process.platform,
    appName: app.getName(),
    isDev: is.dev,
    run: (action: ShortcutAction) => {
      const target = window && !window.isDestroyed ? window : focusedWindow()

      if (target) {
        target.runShortcut(action)
      } else if (action === 'newTab' || action === 'newWindow') {
        createWindow()
      } else if (action === 'newPrivateWindow') {
        createWindow({ isPrivate: true })
      }
    },
    inspectOrbitUI: () => (window ?? focusedWindow())?.inspectUI(),
    allowDevTools: is.dev || currentSettings().allowDevTools
  }
}

function focusedWindow(): OrbitWindow | undefined {
  const focused = BrowserWindow.getFocusedWindow()
  const list = openWindows()
  return list.find((window) => window.window === focused) ?? list.at(-1)
}

function windowHost(target: Electron.Session): WindowHost {
  return {
    platform: process.platform,
    session: target,
    register: (contents, role, window) => {
      const id = contents.id
      owners.set(id, { window, role })
      contents.once('destroyed', () => owners.delete(id))
    },
    searchEngine: () => currentSettings().searchEngine,
    suggestions: (text) =>
      buildSuggestions(text, {
        engine: currentSettings().searchEngine,
        bookmarks: getBookmarks,
        searchHistory
      }),
    recordVisit: async (url) => (await addHistoryEntry({ url, title: '' }))?.id ?? null,
    updateVisitTitle: (id, title) => {
      void updateHistoryTitle(id, title).catch((error: unknown) =>
        console.error('Failed to update history title:', error)
      )
    },
    toggleBookmark: (page) => {
      void toggleBookmark(page).catch((error: unknown) =>
        console.error('Failed to update bookmark:', error)
      )
    },
    activeDownloads: () => downloads.activeCount(),
    openWindow: (options) => createWindow(options),
    cancelPermissionPrompts: (contents) => permissions.cancelFor(contents),
    devToolsAllowed: () => is.dev || currentSettings().allowDevTools,
    permissionPrompts: (window) => permissions.prompts(window),
    onStateChanged: (window) => {
      if (!window.isPrivate && !isQuitting) scheduleSessionSave(sessionSnapshot())
    },
    onClosing: (window) => {
      const normal = normalWindows()

      // Closing the last normal window: remember it as the session to restore.
      if (!isQuitting && !window.isPrivate && normal.length === 1 && normal[0] === window) {
        saveSessionNow(sessionSnapshot([window]))
      }
    },
    onClosed: (window) => {
      windows.delete(window)

      if (!isQuitting && !window.isPrivate && normalWindows().length > 0) {
        scheduleSessionSave(sessionSnapshot())
      }

      if (window.isPrivate) {
        void target.clearStorageData().catch(() => undefined)
      }
    },
    buildAppMenu: (window) => buildToolbarMenu(menuOptions(window))
  }
}

export function createWindow(
  options: { isPrivate?: boolean; restore?: SavedSession['windows'][number] } = {}
): OrbitWindow {
  const isPrivate = options.isPrivate ?? false
  const target = isPrivate
    ? session.fromPartition(`orbit-private-${randomUUID()}`)
    : session.defaultSession

  configureSession(target, isPrivate)

  const window = new OrbitWindow(windowHost(target), { isPrivate, restore: options.restore })
  windows.add(window)
  return window
}

async function toggleBookmark(page: {
  url: string
  title: string
  favicon: string | null
}): Promise<void> {
  const existing = (await getBookmarks()).find((bookmark) => bookmark.url === page.url)

  if (existing) {
    await removeBookmark(existing.id)
  } else {
    await addBookmark(page)
  }
}

// -----------------------------------------------------------------------------
// IPC

type Untrusted<T extends unknown[]> = { [K in keyof T]: unknown }

function ownerOf(sender: Electron.WebContents, roles: readonly ViewRole[]): Owner | null {
  const owner = owners.get(sender.id)
  return owner && roles.includes(owner.role) && !owner.window.isDestroyed ? owner : null
}

function on<K extends SendChannel>(
  channel: K,
  roles: readonly ViewRole[],
  handler: (owner: Owner, ...args: Untrusted<SendChannels[K]>) => void
): void {
  ipcMain.on(channel, (event, ...args) => {
    const owner = ownerOf(event.sender, roles)
    if (owner) handler(owner, ...(args as Untrusted<SendChannels[K]>))
  })
}

function handle<K extends InvokeChannel>(
  channel: K,
  roles: readonly ViewRole[],
  handler: (
    owner: Owner,
    ...args: Untrusted<InvokeChannels[K]['args']>
  ) => Promise<InvokeChannels[K]['result']> | InvokeChannels[K]['result']
): void {
  ipcMain.handle(channel, async (event, ...args) => {
    const owner = ownerOf(event.sender, roles)
    if (!owner) throw new Error(`Unauthorized: ${channel}`)
    return handler(owner, ...(args as Untrusted<InvokeChannels[K]['args']>))
  })
}

const isString = (value: unknown, max = MAX_INPUT_LENGTH): value is string =>
  typeof value === 'string' && value.length <= max

const isId = (value: unknown): value is string => isString(value, 200) && value.length > 0

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isPanel = (value: unknown): value is SidebarPanel =>
  SIDEBAR_PANELS.includes(value as SidebarPanel)

function parseNewBookmark(input: unknown): NewBookmark {
  if (
    !isRecord(input) ||
    !isString(input.url, 8192) ||
    !isString(input.title, 10_000) ||
    (input.favicon !== null && !isString(input.favicon, 8192))
  ) {
    throw new Error('Invalid bookmark data.')
  }

  return { url: input.url, title: input.title, favicon: input.favicon }
}

const CHROME: ViewRole[] = ['chrome']
const UI: ViewRole[] = ['chrome', 'sidebar']
const SIDEBAR: ViewRole[] = ['sidebar']

export function registerIpc(): void {
  on('browser:ready', CHROME, ({ window }) => {
    window.sendStateNow()
    window.publishPermissionPrompts()
  })

  on('browser:navigate', CHROME, ({ window }, input) => {
    if (isString(input)) window.navigate(input)
  })

  on('browser:open-url', ['chrome', 'sidebar', 'suggestions'], ({ window }, url, disposition) => {
    if (isString(url, 8192) && isAllowedWebURL(url)) {
      window.openURL(url, disposition === 'new-tab' ? 'new-tab' : 'current')
    }
  })

  on('browser:back', CHROME, ({ window }) => window.back())
  on('browser:forward', CHROME, ({ window }) => window.forward())
  on('browser:reload', CHROME, ({ window }) => window.reload())
  on('browser:stop', CHROME, ({ window }) => window.stop())

  on('tabs:new', CHROME, ({ window }) => window.newTabAndFocus())
  on('tabs:close', CHROME, ({ window }, id) => {
    if (isId(id)) window.closeTab(id)
  })
  on('tabs:switch', CHROME, ({ window }, id) => {
    if (isId(id)) window.activateTab(id)
  })
  on('tabs:move', CHROME, ({ window }, id, toIndex) => {
    if (isId(id) && isFiniteNumber(toIndex)) window.moveTab(id, toIndex)
  })
  on('tabs:context-menu', CHROME, ({ window }, id) => {
    if (isId(id)) window.showTabMenu(id)
  })

  on('chrome:height', CHROME, ({ window }, height) => {
    if (isFiniteNumber(height)) window.setChromeHeight(height)
  })
  on('chrome:app-menu', CHROME, ({ window }, x, y) => {
    if (isFiniteNumber(x) && isFiniteNumber(y)) window.showAppMenu(x, y)
  })

  on('sidebar:toggle', UI, ({ window }, panel) => {
    if (isPanel(panel)) window.toggleSidebar(panel)
  })
  on('sidebar:close', UI, ({ window }) => window.closeSidebar())

  on('find:query', CHROME, ({ window }, request) => {
    if (
      isRecord(request) &&
      isString(request.text, 1000) &&
      typeof request.forward === 'boolean' &&
      typeof request.findNext === 'boolean'
    ) {
      window.find({ text: request.text, forward: request.forward, findNext: request.findNext })
    }
  })
  on('find:stop', CHROME, ({ window }) => window.stopFind())
  on('zoom:reset', CHROME, ({ window }) => window.zoom(0))

  on('permission:respond', CHROME, ({ window }, id, allow, remember) => {
    if (isId(id) && typeof allow === 'boolean' && typeof remember === 'boolean') {
      void permissions
        .respond(window, id, allow, remember)
        .catch((error: unknown) => console.error('Failed to save permission decision:', error))
    }
  })

  on('suggestions:query', CHROME, ({ window }, text, anchor) => {
    if (
      isString(text) &&
      isRecord(anchor) &&
      [anchor.x, anchor.y, anchor.width, anchor.height].every(isFiniteNumber)
    ) {
      void window
        .querySuggestions(text, {
          x: anchor.x as number,
          y: anchor.y as number,
          width: anchor.width as number,
          height: anchor.height as number
        })
        .catch((error: unknown) => console.error('Failed to build suggestions:', error))
    }
  })
  on('suggestions:select', CHROME, ({ window }, index) => {
    if (isFiniteNumber(index)) window.selectSuggestion(index)
  })
  on('suggestions:hide', CHROME, ({ window }) => window.hideSuggestions())

  handle('bookmarks:get', UI, () => getBookmarks())
  handle('bookmarks:add', UI, (_owner, input) => addBookmark(parseNewBookmark(input)))
  handle('bookmarks:remove', UI, (_owner, id) => {
    if (!isId(id)) throw new Error('Invalid bookmark ID.')
    return removeBookmark(id)
  })

  handle('history:get', SIDEBAR, () => getHistory())
  handle('history:remove', SIDEBAR, (_owner, id) => {
    if (!isId(id)) throw new Error('Invalid history entry ID.')
    return removeHistoryEntry(id)
  })
  handle('history:clear', SIDEBAR, () => clearHistory())

  handle('downloads:get', SIDEBAR, () => downloads.list())
  handle('downloads:action', SIDEBAR, (_owner, id, action) => {
    if (!isId(id) || !DOWNLOAD_ACTIONS.includes(action as DownloadAction)) {
      throw new Error('Invalid download action.')
    }
    return downloads.perform(id, action as DownloadAction)
  })
  handle('downloads:clear-finished', SIDEBAR, () => downloads.clearFinished())

  handle('settings:get', SIDEBAR, () => currentSettings())
  handle('settings:update', SIDEBAR, (_owner, patch) => updateSettings(parseSettingsPatch(patch)))

  handle('permissions:list', SIDEBAR, () => getSitePermissions())
  handle('permissions:remove', SIDEBAR, async (_owner, origin, permission) => {
    if (!isString(origin, 500) || !isString(permission, 100)) {
      throw new Error('Invalid permission.')
    }
    permissions.forget(origin, permission)
    return removeSitePermission(origin, permission)
  })

  handle('sidebar:get-panel', SIDEBAR, ({ window }) => window.getSidebarPanel())
}

// -----------------------------------------------------------------------------
// Broadcasts

function broadcastChanges(): void {
  onBookmarksChanged((bookmarks) => {
    for (const window of openWindows()) {
      for (const contents of window.uiContents()) contents.send('bookmarks:changed', bookmarks)
    }
  })

  onHistoryChanged(() => {
    for (const window of openWindows()) window.sendToSidebar('history:changed')
  })

  onSettingsChanged((settings) => {
    for (const window of openWindows()) window.sendToSidebar('settings:changed', settings)

    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate(buildApplicationMenu(menuOptions(undefined))))
    }
  })

  downloads.onChange((list) => {
    for (const window of openWindows()) {
      window.sendToSidebar('downloads:changed', list)
      window.scheduleState()
    }
  })
}

// -----------------------------------------------------------------------------
// Startup

export async function startOrbit(): Promise<void> {
  app.userAgentFallback = cleanUserAgent(app.userAgentFallback, app.getName())

  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }

  app.on('second-instance', () => {
    const window = focusedWindow()
    if (window) window.focus()
    else createWindow()
  })

  // Orbit never uses <webview>; refuse it everywhere.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })

  app.on('before-quit', () => {
    if (isQuitting) return

    isQuitting = true

    // On Windows and Linux the windows may already be closed by now; the last
    // one saved itself while closing.
    if (normalWindows().length > 0) saveSessionNow(sessionSnapshot())
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  await app.whenReady()

  electronApp.setAppUserModelId('com.orbit.browser')

  // Packaged builds take the Dock icon from the app bundle; during development
  // Electron would otherwise show its own icon.
  if (process.platform === 'darwin' && is.dev) app.dock?.setIcon(icon)

  const [settings] = await Promise.all([
    loadSettings(),
    permissions.load().catch((error: unknown) => {
      console.error('Failed to load site permissions:', error)
    })
  ])

  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate(buildApplicationMenu(menuOptions(undefined)))
      : null
  )

  registerIpc()
  broadcastChanges()

  const saved = settings.restoreSession ? await loadSession() : { windows: [] }

  if (saved.windows.length > 0) {
    for (const restore of saved.windows) createWindow({ restore })
  } else {
    createWindow()
  }

  app.on('activate', () => {
    if (openWindows().length === 0) createWindow()
  })
}
