import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { BrowserState, Bookmark, HistoryEntry } from './types'

const browserAPI = {
  navigate: (url: string): void => {
    ipcRenderer.send('browser:navigate', url)
  },

  back: (): void => {
    ipcRenderer.send('browser:back')
  },

  forward: (): void => {
    ipcRenderer.send('browser:forward')
  },

  reload: (): void => {
    ipcRenderer.send('browser:reload')
  },

  newTab: (): void => {
    ipcRenderer.send('browser:new-tab')
  },

  closeTab: (id: string): void => {
    ipcRenderer.send('browser:close-tab', id)
  },

  switchTab: (id: string): void => {
    ipcRenderer.send('browser:switch-tab', id)
  },

  requestState: (): void => {
    ipcRenderer.send('browser:ready')
  },

  onState: (callback: (state: BrowserState) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      state: BrowserState
    ): void => {
      callback(state)
    }

    ipcRenderer.on('browser:state', listener)

    return () => {
      ipcRenderer.removeListener('browser:state', listener)
    }
  },

  onFocusAddress: (callback: () => void): (() => void) => {
    const listener = (): void => callback()

    ipcRenderer.on('browser:focus-address', listener)

    return () => {
      ipcRenderer.removeListener('browser:focus-address', listener)
    }
  },

  getBookmarks: () => ipcRenderer.invoke('bookmarks:get'),

  addBookmark: (bookmark: Omit<Bookmark, 'id' | 'createdAt'>) =>
    ipcRenderer.invoke('bookmarks:add', bookmark),

  removeBookmark: (id: string) =>
    ipcRenderer.invoke('bookmarks:remove', id),

  toggleBookmarksSidebar: (): void => {
    ipcRenderer.send('bookmarks:sidebar-toggle')
  },

  onBookmarksSidebarState: (
    callback: (isOpen: boolean) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      isOpen: boolean
    ): void => {
      callback(isOpen)
    }

    ipcRenderer.on('bookmarks:sidebar-state', listener)

    return () => {
      ipcRenderer.removeListener('bookmarks:sidebar-state', listener)
    }
  },

  getHistory: (): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke('history:get'),

  removeHistoryEntry: (id: string): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke('history:remove', id),

  clearHistory: (): Promise<void> =>
    ipcRenderer.invoke('history:clear'),
  toggleHistorySidebar: (): void => {
    ipcRenderer.send('history:sidebar-toggle')
  },
}

if (!process.contextIsolated) {
  throw new Error('Orbit requires context isolation')
}

contextBridge.exposeInMainWorld('electron', electronAPI)
contextBridge.exposeInMainWorld('browser', browserAPI)