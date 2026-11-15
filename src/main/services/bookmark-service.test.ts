import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({ path: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: () => storage.path
  }
}))

import { addBookmark, getBookmarks, removeBookmark } from './bookmark-service'

describe('bookmark service', () => {
  beforeEach(async () => {
    storage.path = await mkdtemp(join(tmpdir(), 'orbit-bookmarks-'))
  })

  afterEach(async () => {
    await rm(storage.path, { recursive: true, force: true })
    storage.path = ''
  })

  it('stores bookmarks and avoids duplicate canonical URLs', async () => {
    const first = await addBookmark({
      title: 'Example',
      url: 'https://example.com',
      favicon: null
    })
    const duplicate = await addBookmark({
      title: 'A different title',
      url: 'https://example.com/',
      favicon: null
    })

    expect(duplicate).toEqual(first)
    expect(await getBookmarks()).toEqual(first)
    expect(first[0]).toMatchObject({
      title: 'Example',
      url: 'https://example.com/',
      favicon: null
    })
  })

  it('rejects non-HTTP bookmark URLs', async () => {
    await expect(
      addBookmark({
        title: 'Local file',
        url: 'file:///private/secret',
        favicon: null
      })
    ).rejects.toThrow('Only HTTP and HTTPS URLs can be bookmarked.')
  })

  it('uses the hostname when the bookmark title is blank', async () => {
    const [bookmark] = await addBookmark({
      title: '  ',
      url: 'https://example.com/path',
      favicon: null
    })

    expect(bookmark.title).toBe('example.com')
  })

  it('removes a bookmark by ID', async () => {
    const [bookmark] = await addBookmark({
      title: 'Example',
      url: 'https://example.com',
      favicon: null
    })

    await expect(removeBookmark(bookmark.id)).resolves.toEqual([])
    await expect(getBookmarks()).resolves.toEqual([])
  })

  it('returns an empty list for non-list storage and surfaces malformed JSON', async () => {
    const bookmarksPath = join(storage.path, 'bookmarks.json')
    await writeFile(bookmarksPath, JSON.stringify({ invalid: true }))
    await expect(getBookmarks()).resolves.toEqual([])

    await writeFile(bookmarksPath, '{invalid')
    await expect(getBookmarks()).rejects.toThrow(SyntaxError)
  })

  it('keeps storage unchanged when asked to remove an unknown ID', async () => {
    const [bookmark] = await addBookmark({
      title: 'Example',
      url: 'https://example.com',
      favicon: null
    })

    await expect(removeBookmark('missing')).resolves.toEqual([bookmark])
    await expect(getBookmarks()).resolves.toEqual([bookmark])
  })
})
