import type { MenuItemConstructorOptions } from 'electron'
import { isAllowedWebURL } from '../shared/address'
import { primaryAccelerator, type Platform, type ShortcutAction } from './shortcuts'

/** Template builders for Orbit's menus. They are pure so they can be tested. */

export type EditCommand = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll'

export type PageMenuParams = {
  x: number
  y: number
  linkURL: string
  srcURL: string
  mediaType: string
  selectionText: string
  isEditable: boolean
  misspelledWord: string
  dictionarySuggestions: string[]
  editFlags: {
    canUndo: boolean
    canRedo: boolean
    canCut: boolean
    canCopy: boolean
    canPaste: boolean
    canSelectAll: boolean
  }
}

export type PageMenuActions = {
  canGoBack: boolean
  canGoForward: boolean
  /** Orbit UI pages only get editing commands. */
  isOrbitUI: boolean
  openInNewTab: (url: string) => void
  copyText: (text: string) => void
  download: (url: string) => void
  copyImageAt: (x: number, y: number) => void
  searchFor: (text: string) => void
  edit: (command: EditCommand) => void
  replaceMisspelling: (word: string) => void
  back: () => void
  forward: () => void
  reload: () => void
  bookmarkPage: () => void
  inspect: (x: number, y: number) => void
}

const separator: MenuItemConstructorOptions = { type: 'separator' }

function joinSections(sections: MenuItemConstructorOptions[][]): MenuItemConstructorOptions[] {
  return sections
    .filter((section) => section.length > 0)
    .flatMap((section, index) => (index === 0 ? section : [separator, ...section]))
}

function truncate(text: string, length = 30): string {
  const single = text.replace(/\s+/g, ' ').trim()
  return single.length > length ? `${single.slice(0, length - 1)}…` : single
}

export function buildPageContextMenu(
  params: PageMenuParams,
  actions: PageMenuActions
): MenuItemConstructorOptions[] {
  const spelling: MenuItemConstructorOptions[] = params.misspelledWord
    ? params.dictionarySuggestions.slice(0, 5).map((word) => ({
        label: word,
        click: () => actions.replaceMisspelling(word)
      }))
    : []

  const link: MenuItemConstructorOptions[] =
    !actions.isOrbitUI && params.linkURL && isAllowedWebURL(params.linkURL)
      ? [
          { label: 'Open Link in New Tab', click: () => actions.openInNewTab(params.linkURL) },
          { label: 'Copy Link Address', click: () => actions.copyText(params.linkURL) },
          { label: 'Save Link As…', click: () => actions.download(params.linkURL) }
        ]
      : []

  const image: MenuItemConstructorOptions[] =
    !actions.isOrbitUI && params.mediaType === 'image' && params.srcURL
      ? [
          {
            label: 'Open Image in New Tab',
            enabled: isAllowedWebURL(params.srcURL),
            click: () => actions.openInNewTab(params.srcURL)
          },
          { label: 'Copy Image', click: () => actions.copyImageAt(params.x, params.y) },
          { label: 'Copy Image Address', click: () => actions.copyText(params.srcURL) },
          { label: 'Save Image As…', click: () => actions.download(params.srcURL) }
        ]
      : []

  const flags = params.editFlags
  const edit: MenuItemConstructorOptions[] = params.isEditable
    ? [
        { label: 'Undo', enabled: flags.canUndo, click: () => actions.edit('undo') },
        { label: 'Redo', enabled: flags.canRedo, click: () => actions.edit('redo') },
        separator,
        { label: 'Cut', enabled: flags.canCut, click: () => actions.edit('cut') },
        { label: 'Copy', enabled: flags.canCopy, click: () => actions.edit('copy') },
        { label: 'Paste', enabled: flags.canPaste, click: () => actions.edit('paste') },
        { label: 'Select All', enabled: flags.canSelectAll, click: () => actions.edit('selectAll') }
      ]
    : params.selectionText
      ? [{ label: 'Copy', click: () => actions.edit('copy') }]
      : []

  const search: MenuItemConstructorOptions[] =
    !actions.isOrbitUI && params.selectionText.trim()
      ? [
          {
            label: `Search for “${truncate(params.selectionText)}”`,
            click: () => actions.searchFor(params.selectionText.trim())
          }
        ]
      : []

  const showPageItems =
    !actions.isOrbitUI && !params.isEditable && !params.selectionText && !params.linkURL
  const page: MenuItemConstructorOptions[] = showPageItems
    ? [
        { label: 'Back', enabled: actions.canGoBack, click: () => actions.back() },
        { label: 'Forward', enabled: actions.canGoForward, click: () => actions.forward() },
        { label: 'Reload', click: () => actions.reload() },
        separator,
        { label: 'Bookmark This Page', click: () => actions.bookmarkPage() }
      ]
    : []

  const inspect: MenuItemConstructorOptions[] = actions.isOrbitUI
    ? []
    : [{ label: 'Inspect', click: () => actions.inspect(params.x, params.y) }]

  return joinSections([spelling, link, image, edit, search, page, inspect])
}

export type TabMenuState = {
  isPinned: boolean
  tabCount: number
  tabsToRight: number
  canReopen: boolean
}

export type TabMenuActions = {
  newTab: () => void
  duplicate: () => void
  togglePin: () => void
  close: () => void
  closeOthers: () => void
  closeToRight: () => void
  reopenClosed: () => void
}

export function buildTabContextMenu(
  state: TabMenuState,
  actions: TabMenuActions,
  platform: Platform
): MenuItemConstructorOptions[] {
  return [
    {
      label: 'New Tab',
      accelerator: primaryAccelerator('newTab', platform),
      registerAccelerator: false,
      click: actions.newTab
    },
    separator,
    { label: 'Duplicate', click: actions.duplicate },
    { label: state.isPinned ? 'Unpin Tab' : 'Pin Tab', click: actions.togglePin },
    separator,
    {
      label: 'Close Tab',
      accelerator: primaryAccelerator('closeTab', platform),
      registerAccelerator: false,
      click: actions.close
    },
    { label: 'Close Other Tabs', enabled: state.tabCount > 1, click: actions.closeOthers },
    {
      label: 'Close Tabs to the Right',
      enabled: state.tabsToRight > 0,
      click: actions.closeToRight
    },
    separator,
    {
      label: 'Reopen Closed Tab',
      enabled: state.canReopen,
      accelerator: primaryAccelerator('reopenClosedTab', platform),
      registerAccelerator: false,
      click: actions.reopenClosed
    }
  ]
}

export type AppMenuOptions = {
  platform: Platform
  appName: string
  isDev: boolean
  allowDevTools: boolean
  run: (action: ShortcutAction) => void
  inspectOrbitUI: () => void
}

function shortcutItem(
  label: string,
  action: ShortcutAction,
  options: AppMenuOptions
): MenuItemConstructorOptions {
  return {
    label,
    accelerator: primaryAccelerator(action, options.platform),
    // The before-input-event dispatcher handles the key press; the menu only
    // displays the accelerator and handles mouse clicks.
    registerAccelerator: false,
    click: () => options.run(action)
  }
}

/** Items shared by the macOS menu bar and the toolbar "⋮" menu. */
function browserSections(options: AppMenuOptions): Record<string, MenuItemConstructorOptions[]> {
  return {
    file: [
      shortcutItem('New Tab', 'newTab', options),
      shortcutItem('New Window', 'newWindow', options),
      shortcutItem('New Private Window', 'newPrivateWindow', options),
      shortcutItem('Reopen Closed Tab', 'reopenClosedTab', options)
    ],
    page: [
      shortcutItem('Find…', 'find', options),
      shortcutItem('Bookmark This Page', 'bookmarkPage', options)
    ],
    zoom: [
      shortcutItem('Zoom In', 'zoomIn', options),
      shortcutItem('Zoom Out', 'zoomOut', options),
      shortcutItem('Actual Size', 'zoomReset', options)
    ],
    panels: [
      shortcutItem('Bookmarks', 'toggleBookmarks', options),
      shortcutItem('History', 'toggleHistory', options),
      shortcutItem('Downloads', 'toggleDownloads', options)
    ],
    tools: [
      ...(options.allowDevTools ? [shortcutItem('Developer Tools', 'devTools', options)] : []),
      ...(options.isDev ? [{ label: 'Inspect Orbit UI', click: options.inspectOrbitUI }] : [])
    ],
    settings: [shortcutItem('Settings…', 'openSettings', options)]
  }
}

/** The toolbar "⋮" menu, used on every platform. */
export function buildToolbarMenu(options: AppMenuOptions): MenuItemConstructorOptions[] {
  const sections = browserSections(options)

  return joinSections([
    sections.file,
    sections.panels,
    sections.page,
    sections.zoom,
    sections.settings,
    sections.tools,
    options.platform === 'darwin' ? [] : [{ label: 'Exit', role: 'quit' }]
  ])
}

/** The macOS menu bar. Edit roles are required for copy/paste in text fields. */
export function buildApplicationMenu(options: AppMenuOptions): MenuItemConstructorOptions[] {
  const sections = browserSections(options)

  return [
    {
      label: options.appName,
      submenu: [
        { role: 'about' },
        separator,
        ...sections.settings,
        separator,
        { role: 'services' },
        separator,
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        separator,
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        ...sections.file,
        shortcutItem('Open Location…', 'focusAddress', options),
        separator,
        shortcutItem('Close Tab', 'closeTab', options),
        { role: 'close', label: 'Close Window', accelerator: 'Cmd+Shift+W' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        shortcutItem('Reload', 'reload', options),
        shortcutItem('Force Reload', 'hardReload', options),
        separator,
        ...sections.zoom,
        separator,
        ...sections.page,
        separator,
        ...sections.tools,
        separator,
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'History',
      submenu: [
        shortcutItem('Back', 'back', options),
        shortcutItem('Forward', 'forward', options),
        separator,
        shortcutItem('Show History', 'toggleHistory', options)
      ]
    },
    {
      label: 'Bookmarks',
      submenu: [
        shortcutItem('Bookmark This Page', 'bookmarkPage', options),
        shortcutItem('Show Bookmarks', 'toggleBookmarks', options)
      ]
    },
    {
      label: 'Tab',
      submenu: [
        shortcutItem('Select Next Tab', 'nextTab', options),
        shortcutItem('Select Previous Tab', 'previousTab', options)
      ]
    },
    { role: 'windowMenu' }
  ]
}
