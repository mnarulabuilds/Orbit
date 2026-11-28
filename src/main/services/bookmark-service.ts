import { app } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { JsonStore } from './json-store'
import { isAllowedWebURL } from '../../shared/address'
import { isBookmark, parseList } from '../../shared/validate'
import type { Bookmark, NewBookmark } from '../../shared/types'

type Listener = (bookmarks: Bookmark[]) => void

const MAX_TITLE_LENGTH = 500
const MAX_URL_LENGTH = 8192

export const bookmarkStore = new JsonStore<Bookmark[]>({
  path: () => join(app.getPath('userData'), 'bookmarks.json'),
  parse: (raw) => parseList(raw, isBookmark),
  fallback: () => []
})

const listeners = new Set<Listener>()

export function onBookmarksChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notify(bookmarks: Bookmark[]): Bookmark[] {
  for (const listener of listeners) listener(bookmarks)
  return bookmarks
}

export async function getBookmarks(): Promise<Bookmark[]> {
  return [...(await bookmarkStore.read())]
}

export async function addBookmark(input: NewBookmark): Promise<Bookmark[]> {
  if (input.url.length > MAX_URL_LENGTH || !isAllowedWebURL(input.url)) {
    throw new Error('Only HTTP and HTTPS URLs can be bookmarked.')
  }

  const url = new URL(input.url)
  let changed = false

  const updated = await bookmarkStore.update((bookmarks) => {
    if (bookmarks.some((bookmark) => bookmark.url === url.href)) return bookmarks

    changed = true

    return [
      ...bookmarks,
      {
        id: randomUUID(),
        title: input.title.trim().slice(0, MAX_TITLE_LENGTH) || url.hostname,
        url: url.href,
        favicon: input.favicon && isAllowedWebURL(input.favicon) ? input.favicon : null,
        createdAt: Date.now()
      }
    ]
  })

  return changed ? notify([...updated]) : [...updated]
}

export async function removeBookmark(id: string): Promise<Bookmark[]> {
  let changed = false

  const updated = await bookmarkStore.update((bookmarks) => {
    const remaining = bookmarks.filter((bookmark) => bookmark.id !== id)
    changed = remaining.length !== bookmarks.length
    return changed ? remaining : bookmarks
  })

  return changed ? notify([...updated]) : [...updated]
}
