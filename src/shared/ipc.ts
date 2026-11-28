import type {
  AnchorRect,
  Bookmark,
  BrowserState,
  DownloadAction,
  DownloadInfo,
  FindRequest,
  FindResult,
  HistoryEntry,
  NewBookmark,
  PermissionPrompt,
  Settings,
  SidebarPanel,
  SitePermission,
  SuggestionsState
} from './types'

/**
 * Every IPC channel Orbit uses, in one place. The maps below give each channel
 * its payload and result types so the preload, the main process and the
 * renderers cannot drift apart.
 */

/** Fire-and-forget messages from an Orbit UI page to the main process. */
export type SendChannels = {
  'browser:ready': []
  'browser:navigate': [input: string]
  'browser:open-url': [url: string, disposition: 'current' | 'new-tab']
  'browser:back': []
  'browser:forward': []
  'browser:reload': []
  'browser:stop': []
  'tabs:new': []
  'tabs:close': [id: string]
  'tabs:switch': [id: string]
  'tabs:move': [id: string, toIndex: number]
  'tabs:context-menu': [id: string]
  'chrome:height': [height: number]
  'chrome:app-menu': [x: number, y: number]
  'sidebar:toggle': [panel: SidebarPanel]
  'sidebar:close': []
  'find:query': [request: FindRequest]
  'find:stop': []
  'zoom:reset': []
  'permission:respond': [id: string, allow: boolean, remember: boolean]
  'suggestions:query': [text: string, anchor: AnchorRect]
  'suggestions:select': [index: number]
  'suggestions:hide': []
}

/** Request/response calls from an Orbit UI page to the main process. */
export type InvokeChannels = {
  'bookmarks:get': { args: []; result: Bookmark[] }
  'bookmarks:add': { args: [bookmark: NewBookmark]; result: Bookmark[] }
  'bookmarks:remove': { args: [id: string]; result: Bookmark[] }
  'history:get': { args: []; result: HistoryEntry[] }
  'history:remove': { args: [id: string]; result: HistoryEntry[] }
  'history:clear': { args: []; result: void }
  'downloads:get': { args: []; result: DownloadInfo[] }
  'downloads:action': { args: [id: string, action: DownloadAction]; result: void }
  'downloads:clear-finished': { args: []; result: void }
  'settings:get': { args: []; result: Settings }
  'settings:update': { args: [patch: Partial<Settings>]; result: Settings }
  'permissions:list': { args: []; result: SitePermission[] }
  'permissions:remove': {
    args: [origin: string, permission: string]
    result: SitePermission[]
  }
  'sidebar:get-panel': { args: []; result: SidebarPanel | null }
}

/** Events the main process pushes to Orbit UI pages. */
export type EventChannels = {
  'browser:state': [state: BrowserState]
  'browser:focus-address': []
  'find:show': []
  'find:hide': []
  'find:result': [result: FindResult]
  'permission:prompts': [prompts: PermissionPrompt[]]
  'bookmarks:changed': [bookmarks: Bookmark[]]
  'history:changed': []
  'downloads:changed': [downloads: DownloadInfo[]]
  'settings:changed': [settings: Settings]
  'sidebar:panel': [panel: SidebarPanel | null]
  'suggestions:state': [state: SuggestionsState]
}

export type SendChannel = keyof SendChannels
export type InvokeChannel = keyof InvokeChannels
export type EventChannel = keyof EventChannels

/** Runtime list of event channels, so the preload only subscribes to these. */
export const EVENT_CHANNELS: readonly EventChannel[] = [
  'browser:state',
  'browser:focus-address',
  'find:show',
  'find:hide',
  'find:result',
  'permission:prompts',
  'bookmarks:changed',
  'history:changed',
  'downloads:changed',
  'settings:changed',
  'sidebar:panel',
  'suggestions:state'
]
