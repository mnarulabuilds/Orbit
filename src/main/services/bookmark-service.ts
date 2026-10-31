import { app } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Bookmark } from '../../preload/types'

const getBookmarksPath = (): string =>
  path.join(app.getPath('userData'), 'bookmarks.json')

async function ensureStorageDirectory(): Promise<void> {
  await mkdir(app.getPath('userData'), { recursive: true })
}

export async function getBookmarks(): Promise<Bookmark[]> {
  await ensureStorageDirectory()

  try {
    const contents = await readFile(getBookmarksPath(), 'utf-8')
    const parsed: unknown = JSON.parse(contents)

    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed as Bookmark[]
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ENOENT'
    ) {
      return []
    }

    throw error
  }
}

export async function addBookmark(
  input: Omit<Bookmark, 'id' | 'createdAt'>
): Promise<Bookmark[]> {
  const url = new URL(input.url)

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs can be bookmarked.')
  }

  const bookmarks = await getBookmarks()
  const existing = bookmarks.find((bookmark) => bookmark.url === url.href)

  if (existing) {
    return bookmarks
  }

  const bookmark: Bookmark = {
    id: randomUUID(),
    title: input.title.trim() || url.hostname,
    url: url.href,
    favicon: input.favicon,
    createdAt: Date.now()
  }

  const updated = [...bookmarks, bookmark]
  await saveBookmarks(updated)

  return updated
}

export async function removeBookmark(id: string): Promise<Bookmark[]> {
  const bookmarks = await getBookmarks()
  const updated = bookmarks.filter((bookmark) => bookmark.id !== id)

  if (updated.length !== bookmarks.length) {
    await saveBookmarks(updated)
  }

  return updated
}

async function saveBookmarks(bookmarks: Bookmark[]): Promise<void> {
  await ensureStorageDirectory()

  await writeFile(
    getBookmarksPath(),
    JSON.stringify(bookmarks, null, 2),
    'utf-8'
  )
}