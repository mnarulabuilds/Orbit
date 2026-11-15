export type TabInfo = {
  id: string
  title: string
  url: string
  favicon: string | null
  isLoading: boolean
  isActive: boolean
}

export type BrowserState = {
  activeTabId: string
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  isLoading: boolean
  tabs: TabInfo[]
}

export type Bookmark = {
  id: string
  title: string
  url: string
  favicon: string | null
  createdAt: number
}

export type HistoryEntry = {
  id: string
  title: string
  url: string
  visitedAt: number
}
