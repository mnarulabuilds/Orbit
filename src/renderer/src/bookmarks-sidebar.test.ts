// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Bookmark } from '../../preload/types'

const bookmarks: Bookmark[] = [
  {
    id: 'one',
    title: 'Example',
    url: 'https://example.com',
    favicon: 'https://example.com/favicon.ico',
    createdAt: 1
  },
  {
    id: 'two',
    title: 'Other',
    url: 'https://other.example',
    favicon: null,
    createdAt: 2
  }
]

const browser = {
  getBookmarks: vi.fn(async () => bookmarks),
  navigate: vi.fn(),
  removeBookmark: vi.fn(async (id: string) => bookmarks.filter((bookmark) => bookmark.id !== id)),
  toggleBookmarksSidebar: vi.fn()
}

beforeAll(async () => {
  document.body.innerHTML = `
    <div id="bookmarks-list"></div>
    <p id="bookmarks-empty" hidden></p>
    <button id="close-sidebar"></button>
  `
  Object.defineProperty(window, 'browser', { configurable: true, value: browser })
  await import('./bookmarks-sidebar')
  window.dispatchEvent(new Event('DOMContentLoaded'))
  await Promise.resolve()
})

describe('bookmarks sidebar', () => {
  it('renders bookmarks and supports navigation, removal, and close', async () => {
    const list = document.querySelector<HTMLDivElement>('#bookmarks-list')!

    expect(browser.getBookmarks).toHaveBeenCalledOnce()
    expect(list.querySelectorAll('.bookmark-item')).toHaveLength(2)

    list.querySelector<HTMLButtonElement>('.bookmark-open')!.click()
    expect(browser.navigate).toHaveBeenCalledWith(bookmarks[0].url)

    list.querySelector<HTMLImageElement>('img')!.dispatchEvent(new Event('error'))
    expect(list.querySelector('img')).toBeNull()

    list.querySelector<HTMLButtonElement>('.bookmark-remove')!.click()
    await Promise.resolve()
    expect(browser.removeBookmark).toHaveBeenCalledWith('one')

    document.querySelector<HTMLButtonElement>('#close-sidebar')!.click()
    expect(browser.toggleBookmarksSidebar).toHaveBeenCalledOnce()
  })
})
