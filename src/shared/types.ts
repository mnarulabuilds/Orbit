export type SidebarPanel = 'bookmarks' | 'history' | 'downloads' | 'settings'

export const SIDEBAR_PANELS: readonly SidebarPanel[] = [
  'bookmarks',
  'history',
  'downloads',
  'settings'
]

export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'brave'

export type TabInfo = {
  id: string
  title: string
  url: string
  favicon: string | null
  isLoading: boolean
  isActive: boolean
  isPinned: boolean
}

export type BrowserState = {
  isPrivate: boolean
  activeTabId: string
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  isLoading: boolean
  zoomPercent: number
  sidebar: SidebarPanel | null
  activeDownloads: number
  tabs: TabInfo[]
}

export type Bookmark = {
  id: string
  title: string
  url: string
  favicon: string | null
  createdAt: number
}

export type NewBookmark = Omit<Bookmark, 'id' | 'createdAt'>

export type HistoryEntry = {
  id: string
  title: string
  url: string
  visitedAt: number
}

export type DownloadStatus = 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted'

export type DownloadInfo = {
  id: string
  filename: string
  url: string
  savePath: string
  receivedBytes: number
  totalBytes: number
  status: DownloadStatus
  startedAt: number
}

export type DownloadAction = 'open' | 'show' | 'cancel' | 'pause' | 'resume' | 'remove'

export type Settings = {
  searchEngine: SearchEngineId
  restoreSession: boolean
  allowDevTools: boolean
}

export type PermissionDecision = 'allow' | 'deny'

export type SitePermission = {
  origin: string
  permission: string
  decision: PermissionDecision
}

export type PermissionPrompt = {
  id: string
  origin: string
  permission: string
  description: string
}

export type SuggestionKind = 'search' | 'url' | 'history' | 'bookmark'

export type Suggestion = {
  kind: SuggestionKind
  title: string
  url: string
}

export type SuggestionsState = {
  items: Suggestion[]
  selectedIndex: number
}

export type FindResult = {
  activeMatchOrdinal: number
  matches: number
}

export type FindRequest = {
  text: string
  forward: boolean
  /** True to move to the next match of the current search, false to start a new one. */
  findNext: boolean
}

export type AnchorRect = {
  x: number
  y: number
  width: number
  height: number
}
