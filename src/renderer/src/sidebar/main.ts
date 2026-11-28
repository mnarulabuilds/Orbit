import './sidebar.css'

import { SIDEBAR_PANELS, type SidebarPanel } from '../../../shared/types'
import { required } from '../lib/dom'
import { createBookmarksPanel } from './bookmarks-panel'
import { createDownloadsPanel } from './downloads-panel'
import { createHistoryPanel } from './history-panel'
import type { Panel, PanelContext } from './panel'
import { createSettingsPanel } from './settings-panel'

const FACTORIES: Record<SidebarPanel, (context: PanelContext) => Panel> = {
  bookmarks: createBookmarksPanel,
  history: createHistoryPanel,
  downloads: createDownloadsPanel,
  settings: createSettingsPanel
}

export function initSidebar(): void {
  const api = window.orbit
  const container = required<HTMLElement>('#panel')
  const title = required<HTMLElement>('#sidebar-title')
  const subtitle = required<HTMLElement>('#sidebar-subtitle')
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('.sidebar-tabs [data-panel]')]

  const context: PanelContext = { api, setSubtitle: (text) => (subtitle.textContent = text) }
  const panels = new Map<SidebarPanel, Panel>()
  let current: SidebarPanel | null = null

  function panelFor(name: SidebarPanel): Panel {
    let panel = panels.get(name)

    if (!panel) {
      panel = FACTORIES[name](context)
      panels.set(name, panel)
    }

    return panel
  }

  function show(name: SidebarPanel | null): void {
    if (name === current) return

    if (current) panelFor(current).hide()

    current = name

    for (const tab of tabs) {
      tab.setAttribute('aria-pressed', String(tab.dataset.panel === name))
    }

    if (!name) {
      container.replaceChildren()
      return
    }

    const panel = panelFor(name)
    title.textContent = panel.title
    subtitle.textContent = ''
    container.replaceChildren(panel.element)
    panel.show()
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      const name = tab.dataset.panel as SidebarPanel
      if (SIDEBAR_PANELS.includes(name) && name !== current) api.toggleSidebar(name)
    })
  }

  required('#close-sidebar').addEventListener('click', () => api.closeSidebar())

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) {
      api.closeSidebar()
    }
  })

  api.on('sidebar:panel', show)

  void api
    .getSidebarPanel()
    .then((panel) => show(panel))
    .catch((error: unknown) => console.error('Failed to read sidebar panel:', error))
}

window.addEventListener('DOMContentLoaded', initSidebar)
