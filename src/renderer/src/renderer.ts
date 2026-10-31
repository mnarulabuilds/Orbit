import '../assets/main.css'

import type { Bookmark, BrowserState, TabInfo } from '../../preload/types'

function init(): void {
  const tabsElement = document.querySelector<HTMLElement>('#tabs')
  const newTabButton = document.querySelector<HTMLButtonElement>('#new-tab')
  const addressForm = document.querySelector<HTMLFormElement>('#address-form')
  const addressInput = document.querySelector<HTMLInputElement>('#address')
  const backButton = document.querySelector<HTMLButtonElement>('#back')
  const forwardButton = document.querySelector<HTMLButtonElement>('#forward')
  const reloadButton = document.querySelector<HTMLButtonElement>('#reload')
  const loadingIndicator = document.querySelector<HTMLSpanElement>('#loading')
  const bookmarkToggle = document.getElementById(
    'bookmark-toggle'
  ) as HTMLButtonElement

  const bookmarksToggle = document.getElementById(
    'bookmarks-toggle'
  ) as HTMLButtonElement

  const bookmarksPanel = document.getElementById(
    'bookmarks-panel'
  ) as HTMLElement

  const bookmarksList = document.getElementById(
    'bookmarks-list'
  ) as HTMLDivElement

  const bookmarksCount = document.getElementById(
    'bookmarks-count'
  ) as HTMLSpanElement

  const bookmarksEmpty = document.getElementById(
    'bookmarks-empty'
  ) as HTMLParagraphElement

  const historyButton = document.querySelector<HTMLButtonElement>('#history-button')

  if (
    !tabsElement ||
    !newTabButton ||
    !addressForm ||
    !addressInput ||
    !backButton ||
    !forwardButton ||
    !reloadButton ||
    !loadingIndicator
  ) {
    throw new Error('Orbit UI elements are missing')
  }

  let currentState: BrowserState | null = null
  let bookmarks: Bookmark[] = []

  function renderTabs(tabs: TabInfo[]): void {
    if (!tabsElement) {
      throw new Error('Could not find the tabs element')
    }

    tabsElement.replaceChildren()

    for (const tab of tabs) {
      const tabElement = document.createElement('div')
      tabElement.className = tab.isActive ? 'tab active' : 'tab'
      tabElement.setAttribute('role', 'presentation')

      const selectButton = document.createElement('button')
      selectButton.className = 'tab-title'
      selectButton.type = 'button'
      const favicon = document.createElement('img')
      favicon.className = 'tab-favicon'
      favicon.alt = ''
      favicon.setAttribute('aria-hidden', 'true')

      if (tab.favicon) {
        favicon.src = tab.favicon

        favicon.addEventListener('error', () => {
          favicon.hidden = true
        })
      } else {
        favicon.hidden = true
      }

      const title = document.createElement('span')
      title.className = 'tab-title-text'
      title.textContent = tab.title || 'New Tab'

      selectButton.append(favicon, title)
      selectButton.setAttribute('role', 'tab')
      selectButton.setAttribute('aria-selected', String(tab.isActive))

      selectButton.addEventListener('click', () => {
        window.browser.switchTab(tab.id)
      })

      if (tab.isLoading) {
        const spinner = document.createElement('span')
        spinner.className = 'tab-loading'
        spinner.setAttribute('aria-label', 'Loading')
        tabElement.append(spinner)
      }

      const closeButton = document.createElement('button')
      closeButton.className = 'tab-close'
      closeButton.type = 'button'
      closeButton.textContent = '×'
      closeButton.title = 'Close tab'
      closeButton.setAttribute('aria-label', `Close ${tab.title || 'New Tab'}`)

      closeButton.addEventListener('click', (event) => {
        event.stopPropagation()
        window.browser.closeTab(tab.id)
      })

      tabElement.append(selectButton, closeButton)

      tabElement.addEventListener('dblclick', () => {
        window.browser.switchTab(tab.id)
      })

      tabsElement.append(tabElement)
    }
  }

  function getCurrentTab(): TabInfo | undefined {
    if (!currentState) return undefined

    return currentState.tabs.find(
      (tab) => tab.id === currentState?.activeTabId
    )
  }

  function isCurrentPageBookmarked(): boolean {
    const tab = getCurrentTab()

    if (!tab?.url) return false

    return bookmarks.some((bookmark) => bookmark.url === tab.url)
  }

  function updateBookmarkButton(): void {
    const bookmarked = isCurrentPageBookmarked()

    bookmarkToggle.textContent = bookmarked ? '★' : '☆'
    bookmarkToggle.setAttribute('aria-pressed', String(bookmarked))
    bookmarkToggle.setAttribute(
      'aria-label',
      bookmarked ? 'Remove bookmark' : 'Bookmark this page'
    )
    bookmarkToggle.title = bookmarked
      ? 'Remove bookmark'
      : 'Bookmark this page'
  }

  async function loadBookmarks(): Promise<void> {
    try {
      bookmarks = await window.browser.getBookmarks()
      renderBookmarks()
      updateBookmarkButton()
    } catch (error) {
      console.error('Failed to load bookmarks:', error)
    }
  }

  function renderBookmarks(): void {
    bookmarksList.replaceChildren()
    bookmarksCount.textContent = String(bookmarks.length)
    bookmarksEmpty.hidden = bookmarks.length > 0

    for (const bookmark of bookmarks) {
      const item = document.createElement('div')
      item.className = 'bookmark-item'

      const openButton = document.createElement('button')
      openButton.type = 'button'
      openButton.className = 'bookmark-open'
      openButton.title = bookmark.url
      openButton.setAttribute('aria-label', `Open ${bookmark.title}`)

      if (bookmark.favicon) {
        const favicon = document.createElement('img')
        favicon.className = 'bookmark-favicon'
        favicon.src = bookmark.favicon
        favicon.alt = ''
        favicon.addEventListener('error', () => {
          const fallback = document.createElement('span')
          fallback.className = 'bookmark-favicon-fallback'
          fallback.textContent = '◉'
          favicon.replaceWith(fallback)
        })
        openButton.append(favicon)
      } else {
        const fallback = document.createElement('span')
        fallback.className = 'bookmark-favicon-fallback'
        fallback.textContent = '◉'
        openButton.append(fallback)
      }

      const details = document.createElement('span')
      details.className = 'bookmark-details'

      const title = document.createElement('span')
      title.className = 'bookmark-title'
      title.textContent = bookmark.title

      const url = document.createElement('span')
      url.className = 'bookmark-url'
      url.textContent = bookmark.url

      details.append(title, url)
      openButton.append(details)

      openButton.addEventListener('click', () => {
        void window.browser.navigate(bookmark.url)
        bookmarksPanel.hidden = true
        bookmarksToggle.setAttribute('aria-expanded', 'false')
      })

      const removeButton = document.createElement('button')
      removeButton.type = 'button'
      removeButton.className = 'bookmark-remove'
      removeButton.textContent = '×'
      removeButton.title = `Remove ${bookmark.title}`
      removeButton.setAttribute(
        'aria-label',
        `Remove bookmark ${bookmark.title}`
      )

      removeButton.addEventListener('click', async () => {
        try {
          bookmarks = await window.browser.removeBookmark(bookmark.id)
          renderBookmarks()
          updateBookmarkButton()
        } catch (error) {
          console.error('Failed to remove bookmark:', error)
        }
      })

      item.append(openButton, removeButton)
      bookmarksList.append(item)
    }
  }

  window.browser.onState((state) => {
    currentState = state

    renderTabs(state.tabs)
    updateBookmarkButton()

    if (document.activeElement !== addressInput) {
      addressInput.value = state.url
    }

    backButton.disabled = !state.canGoBack
    forwardButton.disabled = !state.canGoForward
    loadingIndicator.hidden = !state.isLoading

    document.title = state.title ? `${state.title} — Orbit` : 'Orbit'
  })

  historyButton?.addEventListener('click', () => {
    window.browser.toggleHistorySidebar()
  })

  addressForm.addEventListener('submit', (event) => {
    event.preventDefault()
    window.browser.navigate(addressInput.value)
    addressInput.blur()
  })

  newTabButton.addEventListener('click', () => {
    window.browser.newTab()
  })

  backButton.addEventListener('click', () => {
    window.browser.back()
  })

  forwardButton.addEventListener('click', () => {
    window.browser.forward()
  })

  reloadButton.addEventListener('click', () => {
    window.browser.reload()
  })

  bookmarkToggle.addEventListener('click', async () => {
    const tab = getCurrentTab()

    if (!tab?.url || !/^https?:\/\//i.test(tab.url)) {
      return
    }

    try {
      const existing = bookmarks.find(
        (bookmark) => bookmark.url === tab.url
      )

      if (existing) {
        bookmarks = await window.browser.removeBookmark(existing.id)
      } else {
        bookmarks = await window.browser.addBookmark({
          title: tab.title || new URL(tab.url).hostname,
          url: tab.url,
          favicon: tab.favicon
        })
      }

      renderBookmarks()
      updateBookmarkButton()
    } catch (error) {
      console.error('Failed to update bookmark:', error)
    }
  })

  bookmarksToggle.addEventListener('click', () => {
    window.browser.toggleBookmarksSidebar()
  })

  document.addEventListener('click', (event) => {
    const target = event.target

    if (!(target instanceof Node)) return

    if (
      !bookmarksPanel.contains(target) &&
      !bookmarksToggle.contains(target)
    ) {
      bookmarksPanel.hidden = true
      bookmarksToggle.setAttribute('aria-expanded', 'false')
    }
  })

  window.browser.onFocusAddress(() => {
    addressInput.focus()
    addressInput.select()
  })

  document.addEventListener('keydown', (event) => {
    const command =
      navigator.platform.includes('Mac') ? event.metaKey : event.ctrlKey

    if (command && event.key.toLowerCase() === 'l') {
      event.preventDefault()
      addressInput.focus()
      addressInput.select()
      return
    }

    if (command && event.key.toLowerCase() === 't') {
      event.preventDefault()
      window.browser.newTab()
      return
    }

    if (command && event.key.toLowerCase() === 'w') {
      event.preventDefault()

      if (currentState) {
        window.browser.closeTab(currentState.activeTabId)
      }

      return
    }

    if (command && event.key.toLowerCase() === 'r') {
      event.preventDefault()
      window.browser.reload()
      return
    }

    if (event.altKey && event.key === 'ArrowLeft') {
      event.preventDefault()
      window.browser.back()
      return
    }

    if (event.altKey && event.key === 'ArrowRight') {
      event.preventDefault()
      window.browser.forward()
    }
  })

  addressInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      addressInput.blur()
    }
  })

  addressInput.addEventListener('focus', () => {
    addressInput.select()
  })

  void loadBookmarks()
  window.browser.requestState()
}

window.addEventListener('DOMContentLoaded', init)