import type { ElectronAPI } from '@electron-toolkit/preload'
import type { Bookmark, BrowserState, HistoryEntry } from './types'

declare global {
  interface Window {
    electron: ElectronAPI

    browser: {
      navigate: (url: string) => void
      back: () => void
      forward: () => void
      reload: () => void
      newTab: () => void
      closeTab: (id: string) => void
      switchTab: (id: string) => void
      requestState: () => void
      onState: (callback: (state: BrowserState) => void) => () => void
      onFocusAddress: (callback: () => void) => () => void
      getBookmarks: () => Promise<Bookmark[]>

      addBookmark: (
        bookmark: Omit<Bookmark, 'id' | 'createdAt'>
      ) => Promise<Bookmark[]>

      removeBookmark: (id: string) => Promise<Bookmark[]>
      toggleBookmarksSidebar: () => void

      onBookmarksSidebarState: (
        callback: (isOpen: boolean) => void
      ) => () => void

      getHistory: () => Promise<HistoryEntry[]>
      removeHistoryEntry: (id: string) => Promise<HistoryEntry[]>
      clearHistory: () => Promise<void>
      toggleHistorySidebar: () => void
    }
  }
}

export { }