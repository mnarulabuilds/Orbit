import { contextBridge, ipcRenderer } from 'electron'
import {
  EVENT_CHANNELS,
  type EventChannel,
  type EventChannels,
  type InvokeChannel,
  type InvokeChannels,
  type SendChannel,
  type SendChannels
} from '../shared/ipc'
import type {
  AnchorRect,
  DownloadAction,
  FindRequest,
  NewBookmark,
  Settings,
  SidebarPanel
} from '../shared/types'

function send<K extends SendChannel>(channel: K, ...args: SendChannels[K]): void {
  ipcRenderer.send(channel, ...args)
}

function invoke<K extends InvokeChannel>(
  channel: K,
  ...args: InvokeChannels[K]['args']
): Promise<InvokeChannels[K]['result']> {
  return ipcRenderer.invoke(channel, ...args)
}

function subscribe<K extends EventChannel>(
  channel: K,
  callback: (...args: EventChannels[K]) => void
): () => void {
  if (!EVENT_CHANNELS.includes(channel)) {
    throw new Error(`Unknown event channel: ${channel}`)
  }

  const listener = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => {
    callback(...(args as EventChannels[K]))
  }

  ipcRenderer.on(channel, listener)

  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

/**
 * The API Orbit's own UI pages use. Web pages in tabs never get this preload.
 * The main process also checks which page each message comes from.
 */
export const orbitAPI = {
  // Navigation
  ready: (): void => send('browser:ready'),
  navigate: (input: string): void => send('browser:navigate', input),
  openURL: (url: string, disposition: 'current' | 'new-tab' = 'current'): void =>
    send('browser:open-url', url, disposition),
  back: (): void => send('browser:back'),
  forward: (): void => send('browser:forward'),
  reload: (): void => send('browser:reload'),
  stop: (): void => send('browser:stop'),

  // Tabs
  newTab: (): void => send('tabs:new'),
  closeTab: (id: string): void => send('tabs:close', id),
  switchTab: (id: string): void => send('tabs:switch', id),
  moveTab: (id: string, toIndex: number): void => send('tabs:move', id, toIndex),
  showTabMenu: (id: string): void => send('tabs:context-menu', id),

  // Toolbar
  setChromeHeight: (height: number): void => send('chrome:height', height),
  showAppMenu: (x: number, y: number): void => send('chrome:app-menu', x, y),
  resetZoom: (): void => send('zoom:reset'),

  // Find in page
  find: (request: FindRequest): void => send('find:query', request),
  stopFind: (): void => send('find:stop'),

  // Permission prompts
  respondToPermission: (id: string, allow: boolean, remember: boolean): void =>
    send('permission:respond', id, allow, remember),

  // Address bar suggestions
  querySuggestions: (text: string, anchor: AnchorRect): void =>
    send('suggestions:query', text, anchor),
  selectSuggestion: (index: number): void => send('suggestions:select', index),
  hideSuggestions: (): void => send('suggestions:hide'),

  // Sidebar
  toggleSidebar: (panel: SidebarPanel): void => send('sidebar:toggle', panel),
  closeSidebar: (): void => send('sidebar:close'),
  getSidebarPanel: () => invoke('sidebar:get-panel'),

  // Data
  getBookmarks: () => invoke('bookmarks:get'),
  addBookmark: (bookmark: NewBookmark) => invoke('bookmarks:add', bookmark),
  removeBookmark: (id: string) => invoke('bookmarks:remove', id),
  getHistory: () => invoke('history:get'),
  removeHistoryEntry: (id: string) => invoke('history:remove', id),
  clearHistory: () => invoke('history:clear'),
  getDownloads: () => invoke('downloads:get'),
  downloadAction: (id: string, action: DownloadAction) => invoke('downloads:action', id, action),
  clearFinishedDownloads: () => invoke('downloads:clear-finished'),
  getSettings: () => invoke('settings:get'),
  updateSettings: (patch: Partial<Settings>) => invoke('settings:update', patch),
  getSitePermissions: () => invoke('permissions:list'),
  removeSitePermission: (origin: string, permission: string) =>
    invoke('permissions:remove', origin, permission),

  // Events
  on: subscribe
}

export type OrbitAPI = typeof orbitAPI

if (!process.contextIsolated) {
  throw new Error('Orbit requires context isolation')
}

contextBridge.exposeInMainWorld('orbit', orbitAPI)
