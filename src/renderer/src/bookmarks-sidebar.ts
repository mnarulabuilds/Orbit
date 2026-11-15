import './bookmarks-sidebar.css'
import type { Bookmark } from '../../preload/types'

const bookmarksList = document.querySelector<HTMLDivElement>('#bookmarks-list')!
const bookmarksEmpty = document.querySelector<HTMLParagraphElement>('#bookmarks-empty')!
const closeSidebarButton = document.querySelector<HTMLButtonElement>('#close-sidebar')!

async function loadBookmarks(): Promise<void> {
  const bookmarks = await window.browser.getBookmarks()
  renderBookmarks(bookmarks)
}

function renderBookmarks(bookmarks: Bookmark[]): void {
  bookmarksList.replaceChildren()
  bookmarksEmpty.hidden = bookmarks.length > 0

  for (const bookmark of bookmarks) {
    const item = document.createElement('article')
    item.className = 'bookmark-item'

    const openButton = document.createElement('button')
    openButton.className = 'bookmark-open'
    openButton.type = 'button'
    openButton.title = bookmark.url

    if (bookmark.favicon) {
      const favicon = document.createElement('img')
      favicon.src = bookmark.favicon
      favicon.alt = ''
      favicon.onerror = () => favicon.remove()
      openButton.append(favicon)
    }

    const details = document.createElement('div')
    details.className = 'bookmark-details'

    const title = document.createElement('div')
    title.className = 'bookmark-title'
    title.textContent = bookmark.title || bookmark.url

    const url = document.createElement('div')
    url.className = 'bookmark-url'
    url.textContent = bookmark.url

    details.append(title, url)
    openButton.append(details)

    openButton.addEventListener('click', () => {
      window.browser.navigate(bookmark.url)
    })

    const removeButton = document.createElement('button')
    removeButton.className = 'bookmark-remove'
    removeButton.type = 'button'
    removeButton.textContent = 'Remove'
    removeButton.setAttribute('aria-label', `Remove ${bookmark.title}`)

    removeButton.addEventListener('click', async () => {
      const updatedBookmarks = await window.browser.removeBookmark(bookmark.id)
      renderBookmarks(updatedBookmarks)
    })

    item.append(openButton, removeButton)
    bookmarksList.append(item)
  }
}

closeSidebarButton.addEventListener('click', () => {
  window.browser.toggleBookmarksSidebar()
})

window.addEventListener('DOMContentLoaded', () => {
  void loadBookmarks()
})
