import type { OrbitAPI } from '../../../preload'

export type Panel = {
  title: string
  element: HTMLElement
  /** Called when the panel becomes visible; refreshes its data. */
  show: () => void
  /** Called when another panel replaces it or the sidebar closes. */
  hide: () => void
}

export type PanelContext = {
  api: OrbitAPI
  setSubtitle: (text: string) => void
}

/** Opens a link from the sidebar; Ctrl/Cmd or middle click opens a new tab. */
export function openFromSidebar(api: OrbitAPI, url: string, event: MouseEvent): void {
  const newTab = event.button === 1 || event.metaKey || event.ctrlKey
  api.openURL(url, newTab ? 'new-tab' : 'current')
}
