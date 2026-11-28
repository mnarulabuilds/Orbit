import type { Bookmark } from '../../../shared/types'
import { button, el, siteIcon } from '../lib/dom'
import { pluralize } from '../lib/format'
import { openFromSidebar, type Panel, type PanelContext } from './panel'

export function createBookmarksPanel({ api, setSubtitle }: PanelContext): Panel {
  let bookmarks: Bookmark[] = []
  let visible = false

  const search = el('input', {
    className: 'panel-search',
    attrs: { type: 'search', placeholder: 'Search bookmarks…', 'aria-label': 'Search bookmarks' }
  })
  const list = el('div', { className: 'item-list', attrs: { role: 'list' } })
  const empty = el('p', { className: 'empty' })
  const element = el('section', { className: 'panel-section' }, [search, list, empty])

  function render(): void {
    const query = search.value.trim().toLowerCase()
    const matches = bookmarks.filter((bookmark) =>
      `${bookmark.title} ${bookmark.url}`.toLowerCase().includes(query)
    )

    setSubtitle(pluralize(bookmarks.length, 'saved page'))
    empty.hidden = matches.length > 0
    empty.textContent = bookmarks.length
      ? 'No bookmarks match your search.'
      : 'No bookmarks yet. Use the star in the address bar to save a page.'

    list.replaceChildren(
      ...matches.map((bookmark) => {
        const open = el(
          'button',
          {
            className: 'item-open',
            title: bookmark.url,
            attrs: { type: 'button', 'aria-label': `Open ${bookmark.title}` }
          },
          [
            siteIcon(bookmark.favicon, 'item-icon'),
            el('span', { className: 'item-details' }, [
              el('span', { className: 'item-title', text: bookmark.title || bookmark.url }),
              el('span', { className: 'item-url', text: bookmark.url })
            ])
          ]
        )

        open.addEventListener('click', (event) => openFromSidebar(api, bookmark.url, event))
        open.addEventListener('auxclick', (event) => {
          if (event.button === 1) openFromSidebar(api, bookmark.url, event)
        })

        const remove = button(
          '×',
          () => {
            void api
              .removeBookmark(bookmark.id)
              .then((next) => {
                bookmarks = next
                render()
              })
              .catch((error: unknown) => console.error('Failed to remove bookmark:', error))
          },
          {
            className: 'item-remove',
            title: 'Remove bookmark',
            attrs: { 'aria-label': `Remove bookmark ${bookmark.title}` }
          }
        )

        return el('div', { className: 'item', attrs: { role: 'listitem' } }, [open, remove])
      })
    )
  }

  async function load(): Promise<void> {
    try {
      bookmarks = await api.getBookmarks()
      render()
    } catch (error) {
      console.error('Failed to load bookmarks:', error)
    }
  }

  search.addEventListener('input', render)

  api.on('bookmarks:changed', (next) => {
    bookmarks = next
    if (visible) render()
  })

  return {
    title: 'Bookmarks',
    element,
    show: () => {
      visible = true
      void load()
    },
    hide: () => {
      visible = false
    }
  }
}
