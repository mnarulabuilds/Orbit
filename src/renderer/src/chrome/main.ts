import '../../assets/main.css'

import type { Bookmark, BrowserState, SidebarPanel } from '../../../shared/types'
import { required } from '../lib/dom'
import { AddressBar } from './address-bar'
import { FindBar } from './find-bar'
import { PermissionBar } from './permission-bar'
import { TabStrip } from './tab-strip'

export function initChrome(): void {
  const api = window.orbit

  const shell = required<HTMLElement>('.browser-shell')
  const backButton = required<HTMLButtonElement>('#back')
  const forwardButton = required<HTMLButtonElement>('#forward')
  const reloadButton = required<HTMLButtonElement>('#reload')
  const loading = required<HTMLElement>('#loading')
  const zoomButton = required<HTMLButtonElement>('#zoom')
  const bookmarkToggle = required<HTMLButtonElement>('#bookmark-toggle')
  const downloadsBadge = required<HTMLElement>('#downloads-badge')
  const privateBadge = required<HTMLElement>('#private-badge')
  const menuButton = required<HTMLButtonElement>('#app-menu')
  const panelButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-panel]')]

  let state: BrowserState | null = null
  let bookmarks: Bookmark[] = []

  const tabStrip = new TabStrip(required('#tabs'), {
    switchTab: api.switchTab,
    closeTab: api.closeTab,
    moveTab: api.moveTab,
    showTabMenu: api.showTabMenu,
    newTab: api.newTab
  })

  const addressBar = new AddressBar(
    required<HTMLFormElement>('#address-form'),
    required<HTMLInputElement>('#address'),
    {
      navigate: api.navigate,
      openURL: (url) => api.openURL(url),
      querySuggestions: api.querySuggestions,
      selectSuggestion: api.selectSuggestion,
      hideSuggestions: api.hideSuggestions
    }
  )

  const findBar = new FindBar(required('#find-bar'), { find: api.find, stopFind: api.stopFind })
  const permissionBar = new PermissionBar(required('#permission-bar'), api.respondToPermission)

  function activeURL(): string {
    return state?.url ?? ''
  }

  function updateBookmarkButton(): void {
    const url = activeURL()
    const canBookmark = /^https?:\/\//i.test(url)
    const bookmarked = canBookmark && bookmarks.some((bookmark) => bookmark.url === url)

    bookmarkToggle.disabled = !canBookmark
    bookmarkToggle.textContent = bookmarked ? '★' : '☆'
    bookmarkToggle.setAttribute('aria-pressed', String(bookmarked))
    bookmarkToggle.title = bookmarked ? 'Remove bookmark' : 'Bookmark this page'
    bookmarkToggle.setAttribute('aria-label', bookmarkToggle.title)
  }

  function renderState(next: BrowserState): void {
    const isFirstState = state === null
    state = next

    tabStrip.render(next.tabs)
    addressBar.setURL(next.url)

    backButton.disabled = !next.canGoBack
    forwardButton.disabled = !next.canGoForward

    reloadButton.textContent = next.isLoading ? '×' : '↻'
    reloadButton.title = next.isLoading ? 'Stop loading' : 'Reload'
    reloadButton.setAttribute('aria-label', reloadButton.title)

    loading.hidden = !next.isLoading
    loading.textContent = next.isLoading ? 'Loading…' : ''

    zoomButton.hidden = next.zoomPercent === 100
    zoomButton.textContent = `${next.zoomPercent}%`

    for (const buttonElement of panelButtons) {
      const panel = buttonElement.dataset.panel as SidebarPanel
      buttonElement.setAttribute('aria-pressed', String(next.sidebar === panel))
    }

    downloadsBadge.hidden = next.activeDownloads === 0
    downloadsBadge.textContent = String(next.activeDownloads)

    document.body.classList.toggle('private', next.isPrivate)
    privateBadge.hidden = !next.isPrivate
    document.title = next.title
      ? `${next.title} — Orbit${next.isPrivate ? ' (Private)' : ''}`
      : 'Orbit'

    updateBookmarkButton()

    // A fresh window starts with the address field ready for typing.
    if (isFirstState && next.tabs.length === 1) addressBar.focus()
  }

  async function toggleBookmark(): Promise<void> {
    const active = state?.tabs.find((tab) => tab.id === state?.activeTabId)
    const url = activeURL()

    if (!active || !/^https?:\/\//i.test(url)) return

    const existing = bookmarks.find((bookmark) => bookmark.url === url)

    try {
      bookmarks = existing
        ? await api.removeBookmark(existing.id)
        : await api.addBookmark({ url, title: active.title, favicon: active.favicon })
      updateBookmarkButton()
    } catch (error) {
      console.error('Failed to update bookmark:', error)
    }
  }

  backButton.addEventListener('click', () => api.back())
  forwardButton.addEventListener('click', () => api.forward())
  reloadButton.addEventListener('click', () => (state?.isLoading ? api.stop() : api.reload()))
  zoomButton.addEventListener('click', () => api.resetZoom())
  bookmarkToggle.addEventListener('click', () => void toggleBookmark())
  required('#new-tab').addEventListener('click', () => api.newTab())

  for (const buttonElement of panelButtons) {
    buttonElement.addEventListener('click', () => {
      api.toggleSidebar(buttonElement.dataset.panel as SidebarPanel)
    })
  }

  menuButton.addEventListener('click', () => {
    const rect = menuButton.getBoundingClientRect()
    api.showAppMenu(rect.left, rect.bottom)
  })

  // The main process positions web pages below the toolbar, so tell it the
  // toolbar's real height whenever it changes (find bar, permission prompts).
  const reportHeight = (): void => {
    const height = Math.ceil(shell.getBoundingClientRect().height)
    if (height > 0) api.setChromeHeight(height)
  }

  if ('ResizeObserver' in window) {
    new ResizeObserver(reportHeight).observe(shell)
  }

  api.on('browser:state', renderState)
  api.on('browser:focus-address', () => addressBar.focus())
  api.on('suggestions:state', (suggestions) => addressBar.setSuggestions(suggestions))
  api.on('find:show', () => findBar.show())
  api.on('find:hide', () => findBar.close())
  api.on('find:result', (result) => findBar.setResult(result))
  api.on('permission:prompts', (prompts) => permissionBar.render(prompts))
  api.on('bookmarks:changed', (next) => {
    bookmarks = next
    updateBookmarkButton()
  })

  void api
    .getBookmarks()
    .then((list) => {
      bookmarks = list
      updateBookmarkButton()
    })
    .catch((error: unknown) => console.error('Failed to load bookmarks:', error))

  reportHeight()
  api.ready()
}

window.addEventListener('DOMContentLoaded', initChrome)
