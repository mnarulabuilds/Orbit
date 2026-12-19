import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({ path: '' }))

vi.mock('electron', () => ({ app: { getPath: () => storage.path } }))

import { JsonStore } from './json-store'
import {
  addBookmark,
  bookmarkStore,
  getBookmarks,
  onBookmarksChanged,
  removeBookmark
} from './bookmark-service'
import {
  MAX_HISTORY_ENTRIES,
  addHistoryEntry,
  clearHistory,
  getHistory,
  historyStore,
  onHistoryChanged,
  removeHistoryEntry,
  searchHistory,
  updateHistoryTitle
} from './history-service'
import {
  currentSettings,
  findSitePermission,
  getSitePermissions,
  loadSettings,
  onSettingsChanged,
  removeSitePermission,
  setSitePermission,
  settingsStore,
  sitePermissionStore,
  updateSettings
} from './settings-service'
import {
  loadSession,
  parseSession,
  resetSessionSaver,
  saveSessionNow,
  scheduleSessionSave,
  sessionStore
} from './session-service'

const file = (name: string): string => join(storage.path, name)
const readJSON = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(file(name), 'utf-8'))

beforeEach(async () => {
  storage.path = await mkdtemp(join(tmpdir(), 'orbit-services-'))

  for (const store of [
    bookmarkStore,
    historyStore,
    settingsStore,
    sitePermissionStore,
    sessionStore
  ]) {
    store.reset()
  }

  resetSessionSaver()
})

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await rm(storage.path, { recursive: true, force: true })
})

describe('JsonStore', () => {
  const makeStore = (): JsonStore<number[]> =>
    new JsonStore<number[]>({
      path: () => file('numbers.json'),
      parse: (raw) => (Array.isArray(raw) ? raw.filter((n) => typeof n === 'number') : []),
      fallback: () => []
    })

  it('serializes concurrent updates so none are lost', async () => {
    const store = makeStore()

    await Promise.all(
      Array.from({ length: 20 }, (_, index) => store.update((list) => [...list, index]))
    )

    expect((await readJSON('numbers.json')) as number[]).toHaveLength(20)
  })

  it('writes atomically without leaving temporary files', async () => {
    const store = makeStore()
    await store.update(() => [1])

    expect(await readdir(storage.path)).toEqual(['numbers.json'])
  })

  it('moves a corrupt file aside and starts fresh', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await writeFile(file('numbers.json'), '{not json', 'utf-8')

    const store = makeStore()

    expect(await store.read()).toEqual([])
    expect(
      (await readdir(storage.path)).some((name) => name.startsWith('numbers.json.corrupt-'))
    ).toBe(true)
  })

  it('validates what it reads', async () => {
    await writeFile(file('numbers.json'), JSON.stringify([1, 'two', 3]), 'utf-8')
    expect(await makeStore().read()).toEqual([1, 3])
  })

  it('skips the write when nothing changed', async () => {
    const store = makeStore()
    await store.update((list) => list)

    expect(await readdir(storage.path)).toEqual([])
  })

  it('keeps working after a failed update', async () => {
    const store = makeStore()

    await expect(store.update(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    expect(await store.update((list) => [...list, 1])).toEqual([1])
  })

  it('can write synchronously', async () => {
    const store = makeStore()
    store.writeSync([7])

    expect(await readJSON('numbers.json')).toEqual([7])
    expect(await store.read()).toEqual([7])
  })
})

describe('bookmark service', () => {
  it('adds, deduplicates and removes bookmarks, notifying listeners', async () => {
    const listener = vi.fn()
    const stop = onBookmarksChanged(listener)

    const [added] = await addBookmark({
      title: '  Example ',
      url: 'https://example.com',
      favicon: null
    })
    expect(added).toMatchObject({ title: 'Example', url: 'https://example.com/' })

    await addBookmark({ title: 'Again', url: 'https://example.com/', favicon: null })
    expect(await getBookmarks()).toHaveLength(1)
    expect(listener).toHaveBeenCalledTimes(1)

    expect(await removeBookmark('missing')).toHaveLength(1)
    expect(await removeBookmark(added.id)).toEqual([])
    expect(listener).toHaveBeenCalledTimes(2)
    expect(await readJSON('bookmarks.json')).toEqual([])

    stop()
  })

  it('falls back to the hostname and drops unsafe favicons', async () => {
    const [bookmark] = await addBookmark({
      title: ' ',
      url: 'https://example.com/a',
      favicon: 'javascript:alert(1)'
    })

    expect(bookmark.title).toBe('example.com')
    expect(bookmark.favicon).toBeNull()
  })

  it('rejects non-web URLs', async () => {
    await expect(
      addBookmark({ title: 'x', url: 'file:///etc/passwd', favicon: null })
    ).rejects.toThrow('Only HTTP and HTTPS URLs can be bookmarked.')
  })

  it('ignores invalid records on disk', async () => {
    await writeFile(
      file('bookmarks.json'),
      JSON.stringify([
        { id: 'x', url: 'javascript:1' },
        { id: 'y', title: 'Y', url: 'https://y.test/', favicon: null, createdAt: 1 }
      ]),
      'utf-8'
    )

    expect((await getBookmarks()).map((bookmark) => bookmark.id)).toEqual(['y'])
  })
})

describe('history service', () => {
  it('records visits newest first and skips non-web URLs', async () => {
    vi.useFakeTimers({ now: 1_000_000 })

    await addHistoryEntry({ title: 'One', url: 'https://one.test/' })
    vi.setSystemTime(1_000_000 + 120_000)
    await addHistoryEntry({ title: '', url: 'https://two.test/' })

    expect(await addHistoryEntry({ title: 'x', url: 'file:///x' })).toBeNull()

    const history = await getHistory()
    expect(history.map((entry) => entry.title)).toEqual(['two.test', 'One'])
  })

  it('merges quick repeat visits to the same page', async () => {
    const first = await addHistoryEntry({ title: 'Page', url: 'https://a.test/' })
    const second = await addHistoryEntry({ title: '', url: 'https://a.test/' })

    expect(second?.id).toBe(first?.id)
    expect(second?.title).toBe('Page')
    expect(await getHistory()).toHaveLength(1)

    const renamed = await addHistoryEntry({ title: 'New title', url: 'https://a.test/' })
    expect(renamed?.title).toBe('New title')
  })

  it('updates titles that arrive after the visit', async () => {
    const listener = vi.fn()
    onHistoryChanged(listener)

    const entry = await addHistoryEntry({ title: '', url: 'https://a.test/' })
    listener.mockClear()

    await updateHistoryTitle(entry!.id, '  Real Title ')
    await updateHistoryTitle(entry!.id, 'Real Title')
    await updateHistoryTitle(entry!.id, '   ')
    await updateHistoryTitle('missing', 'x')

    expect((await getHistory())[0].title).toBe('Real Title')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('caps the number of stored visits', async () => {
    await historyStore.update(() =>
      Array.from({ length: MAX_HISTORY_ENTRIES }, (_, index) => ({
        id: `id-${index}`,
        title: `Page ${index}`,
        url: `https://site.test/${index}`,
        visitedAt: index
      }))
    )

    await addHistoryEntry({ title: 'Newest', url: 'https://new.test/' })
    const history = await getHistory()

    expect(history).toHaveLength(MAX_HISTORY_ENTRIES)
    expect(history[0].title).toBe('Newest')
    expect(history.at(-1)?.id).toBe('id-1')
  })

  it('removes single entries and clears everything', async () => {
    const entry = await addHistoryEntry({ title: 'A', url: 'https://a.test/' })
    await addHistoryEntry({ title: 'B', url: 'https://b.test/' })

    expect(await removeHistoryEntry('missing')).toHaveLength(2)
    expect((await removeHistoryEntry(entry!.id)).map((item) => item.title)).toEqual(['B'])

    await clearHistory()
    expect(await getHistory()).toEqual([])
  })

  it('ranks search matches by frequency, recency and host prefix', async () => {
    vi.useFakeTimers({ now: 10 * 86_400_000 })

    const visit = async (url: string, title: string, daysAgo: number): Promise<void> => {
      vi.setSystemTime(10 * 86_400_000 - daysAgo * 86_400_000)
      await addHistoryEntry({ url, title })
    }

    await visit('https://docs.test/orbit', 'Orbit docs', 5)
    await visit('https://blog.test/orbit', 'Orbit blog', 1)
    await visit('https://blog.test/other', 'Other', 1.5)
    await visit('https://blog.test/orbit', 'Orbit blog', 0.5)
    await visit('https://www.orbit.test/', 'Home', 3)

    vi.setSystemTime(10 * 86_400_000)

    const matches = await searchHistory('orbit')
    expect(matches.map((match) => match.url)).toEqual([
      'https://www.orbit.test/',
      'https://blog.test/orbit',
      'https://docs.test/orbit'
    ])
    expect(await searchHistory('   ')).toEqual([])
    expect(await searchHistory('orbit', 1)).toHaveLength(1)
  })
})

describe('settings service', () => {
  it('loads defaults, saves updates and notifies listeners', async () => {
    const listener = vi.fn()
    onSettingsChanged(listener)

    expect(await loadSettings()).toEqual({
      searchEngine: 'google',
      restoreSession: true,
      allowDevTools: false
    })

    await updateSettings({ searchEngine: 'duckduckgo' })

    expect(currentSettings().searchEngine).toBe('duckduckgo')
    expect(listener).toHaveBeenCalledWith({
      searchEngine: 'duckduckgo',
      restoreSession: true,
      allowDevTools: false
    })
    expect(await readJSON('settings.json')).toEqual({
      searchEngine: 'duckduckgo',
      restoreSession: true,
      allowDevTools: false
    })
  })

  it('stores one decision per site and permission', async () => {
    await setSitePermission('https://a.test', 'geolocation', 'allow')
    await setSitePermission('https://a.test', 'geolocation', 'deny')
    await setSitePermission('https://b.test', 'notifications', 'allow')

    expect(await findSitePermission('https://a.test', 'geolocation')).toBe('deny')
    expect(await findSitePermission('https://c.test', 'geolocation')).toBeNull()
    expect(await getSitePermissions()).toHaveLength(2)

    expect(await removeSitePermission('https://a.test', 'geolocation')).toEqual([
      { origin: 'https://b.test', permission: 'notifications', decision: 'allow' }
    ])
    expect(await removeSitePermission('https://a.test', 'geolocation')).toHaveLength(1)
  })
})

describe('session service', () => {
  it('validates saved sessions', () => {
    expect(parseSession(null)).toEqual({ windows: [] })
    expect(
      parseSession({
        windows: [
          { tabs: [{ url: 'file:///x' }] },
          {
            tabs: [{ url: 'https://a.test/', isPinned: true }, { url: 'https://b.test/' }],
            activeIndex: 9
          },
          { tabs: 'nope' }
        ]
      })
    ).toEqual({
      windows: [
        {
          tabs: [
            { url: 'https://a.test/', isPinned: true },
            { url: 'https://b.test/', isPinned: false }
          ],
          activeIndex: 1
        }
      ]
    })
  })

  it('batches scheduled saves', async () => {
    vi.useFakeTimers()

    scheduleSessionSave({
      windows: [{ tabs: [{ url: 'https://a.test/', isPinned: false }], activeIndex: 0 }]
    })
    scheduleSessionSave({
      windows: [{ tabs: [{ url: 'https://b.test/', isPinned: false }], activeIndex: 0 }]
    })

    await vi.runAllTimersAsync()
    vi.useRealTimers()
    await sessionStore.read()

    expect(await readJSON('session.json')).toEqual({
      windows: [{ tabs: [{ url: 'https://b.test/', isPinned: false }], activeIndex: 0 }]
    })
  })

  it('saves synchronously on quit and ignores late async saves', async () => {
    vi.useFakeTimers()

    scheduleSessionSave({
      windows: [{ tabs: [{ url: 'https://old.test/', isPinned: false }], activeIndex: 0 }]
    })
    saveSessionNow({
      windows: [{ tabs: [{ url: 'https://final.test/', isPinned: false }], activeIndex: 0 }]
    })
    scheduleSessionSave({ windows: [] })

    await vi.runAllTimersAsync()
    vi.useRealTimers()

    expect(await loadSession()).toEqual({
      windows: [{ tabs: [{ url: 'https://final.test/', isPinned: false }], activeIndex: 0 }]
    })
  })

  it('logs instead of throwing when the final save fails', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const original = storage.path
    storage.path = '/dev/null/not-a-directory'

    try {
      expect(() => saveSessionNow({ windows: [] })).not.toThrow()
      expect(error).toHaveBeenCalled()
    } finally {
      storage.path = original
    }
  })
})
