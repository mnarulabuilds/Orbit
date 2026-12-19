// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DownloadInfo, HistoryEntry } from '../../../shared/types'
import { createTestAPI, loadPage, settle } from '../test-api'
import { initSidebar } from './main'

const $ = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
const $$ = (selector: string): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(selector)
]

const bookmark = (id: string, title: string, url: string) => ({
  id,
  title,
  url,
  favicon: id === 'b1' ? 'https://a.test/icon.png' : null,
  createdAt: 1
})

const now = Date.now()
const entry = (id: string, title: string, url: string, visitedAt = now): HistoryEntry => ({
  id,
  title,
  url,
  visitedAt
})

const download = (overrides: Partial<DownloadInfo> = {}): DownloadInfo => ({
  id: 'd1',
  filename: 'file.zip',
  url: 'https://files.test/file.zip',
  savePath: '/home/me/Downloads/file.zip',
  receivedBytes: 512,
  totalBytes: 2048,
  status: 'progressing',
  startedAt: 1,
  ...overrides
})

async function setup(api = createTestAPI(), initialPanel: string | null = null) {
  api.mocked.getSidebarPanel.mockResolvedValue(initialPanel)
  window.orbit = api.api
  initSidebar()
  await settle()
  return api
}

async function show(
  emit: ReturnType<typeof createTestAPI>['emit'],
  panel: 'bookmarks' | 'history' | 'downloads' | 'settings'
) {
  emit('sidebar:panel', panel)
  await settle()
}

beforeEach(async () => {
  await loadPage('sidebar')
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('sidebar shell', () => {
  it('opens the requested panel and switches between panels', async () => {
    const { emit, mocked } = await setup(undefined, 'history')

    expect($('#sidebar-title').textContent).toBe('History')
    expect($('[data-panel="history"]').getAttribute('aria-pressed')).toBe('true')

    $('.sidebar-tabs [data-panel="downloads"]').click()
    expect(mocked.toggleSidebar).toHaveBeenCalledWith('downloads')
    $('.sidebar-tabs [data-panel="history"]').click()
    expect(mocked.toggleSidebar).toHaveBeenCalledTimes(1)

    await show(emit, 'downloads')
    expect($('#sidebar-title').textContent).toBe('Downloads')

    emit('sidebar:panel', 'downloads')
    emit('sidebar:panel', null)
    expect($('#panel').children).toHaveLength(0)

    $('#close-sidebar').click()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(mocked.closeSidebar).toHaveBeenCalledTimes(2)
  })

  it('logs when it cannot read the initial panel', async () => {
    const api = createTestAPI()
    api.mocked.getSidebarPanel.mockRejectedValue(new Error('nope'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    window.orbit = api.api
    initSidebar()
    await settle()

    expect(error).toHaveBeenCalled()
  })
})

describe('bookmarks panel', () => {
  it('lists, filters, opens and removes bookmarks', async () => {
    const api = createTestAPI()
    const list = [bookmark('b1', 'Alpha', 'https://a.test/'), bookmark('b2', '', 'https://b.test/')]
    api.mocked.getBookmarks.mockResolvedValue(list)
    api.mocked.removeBookmark.mockResolvedValue([list[1]])
    const { emit, mocked } = await setup(api, 'bookmarks')

    expect($('#sidebar-subtitle').textContent).toBe('2 saved pages')
    expect($$('.item-title').map((item) => item.textContent)).toEqual(['Alpha', 'https://b.test/'])

    $$('.item-open')[0].dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(mocked.openURL).toHaveBeenCalledWith('https://a.test/', 'current')
    $$('.item-open')[0].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    expect(mocked.openURL).toHaveBeenLastCalledWith('https://a.test/', 'new-tab')
    $$('.item-open')[1].dispatchEvent(new MouseEvent('auxclick', { button: 1 }))
    $$('.item-open')[1].dispatchEvent(new MouseEvent('auxclick', { button: 2 }))
    expect(mocked.openURL).toHaveBeenCalledTimes(3)

    const search = $<HTMLInputElement>('.panel-search')
    search.value = 'zzz'
    search.dispatchEvent(new Event('input'))
    expect($('.empty').textContent).toBe('No bookmarks match your search.')
    search.value = ''
    search.dispatchEvent(new Event('input'))

    $$('.item-remove')[0].click()
    await settle()
    expect(mocked.removeBookmark).toHaveBeenCalledWith('b1')
    expect($$('.item')).toHaveLength(1)

    emit('bookmarks:changed', [])
    expect($('.empty').textContent).toContain('No bookmarks yet')

    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    emit('bookmarks:changed', [list[0]])
    mocked.removeBookmark.mockRejectedValueOnce(new Error('x'))
    $$('.item-remove')[0].click()
    await settle()
    expect(error).toHaveBeenCalledWith('Failed to remove bookmark:', expect.any(Error))

    mocked.getBookmarks.mockRejectedValueOnce(new Error('y'))
    await show(emit, 'history')
    await show(emit, 'bookmarks')
    expect(error).toHaveBeenCalledWith('Failed to load bookmarks:', expect.any(Error))

    // Hidden panels do not re-render on changes.
    await show(emit, 'history')
    emit('bookmarks:changed', [])
  })
})

describe('history panel', () => {
  it('groups visits by day, searches, opens and removes entries', async () => {
    const api = createTestAPI()
    const entries = [
      entry('h1', 'Today Page', 'https://today.test/'),
      entry('h2', '', 'https://yesterday.test/', now - 86_400_000),
      entry('h3', 'Old', 'https://old.test/', now - 10 * 86_400_000)
    ]
    api.mocked.getHistory.mockResolvedValue(entries)
    api.mocked.removeHistoryEntry.mockResolvedValue(entries.slice(1))
    const { mocked } = await setup(api, 'history')

    expect(
      $$('.group-heading')
        .map((heading) => heading.textContent)
        .slice(0, 2)
    ).toEqual(['Today', 'Yesterday'])
    expect($('.panel-count').textContent).toBe('3 visits')
    expect($$('.item-title')[1].textContent).toBe('https://yesterday.test/')

    $$('.item-open')[0].dispatchEvent(new MouseEvent('click', { bubbles: true }))
    $$('.item-open')[0].dispatchEvent(new MouseEvent('auxclick', { button: 1 }))
    $$('.item-open')[0].dispatchEvent(new MouseEvent('auxclick', { button: 0 }))
    expect(mocked.openURL).toHaveBeenCalledTimes(2)

    const search = $<HTMLInputElement>('.panel-search')
    search.value = 'old'
    search.dispatchEvent(new Event('input'))
    expect($('.panel-count').textContent).toBe('1 visit')
    search.value = 'nothing'
    search.dispatchEvent(new Event('input'))
    expect($('.empty').textContent).toBe('No matching history.')
    search.value = ''
    search.dispatchEvent(new Event('input'))

    $$('.item-remove')[0].click()
    await settle()
    expect(mocked.removeHistoryEntry).toHaveBeenCalledWith('h1')
    expect($$('.item')).toHaveLength(2)
  })

  it('needs a second click to clear everything', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const api = createTestAPI()
    api.mocked.getHistory.mockResolvedValue([entry('h1', 'A', 'https://a.test/')])
    const { mocked, emit } = await setup(api, 'history')
    const clear = $$('.text-button').find((button) => button.textContent === 'Clear history')!

    clear.click()
    expect(mocked.clearHistory).not.toHaveBeenCalled()
    expect(clear.textContent).toBe('Click again to clear all')

    await vi.advanceTimersByTimeAsync(5000)
    expect(clear.textContent).toBe('Clear history')

    clear.click()
    clear.click()
    await settle()
    expect(mocked.clearHistory).toHaveBeenCalled()
    expect($('.empty').textContent).toBe('Pages you visit will appear here.')

    clear.click()
    expect(clear.textContent).toBe('Clear history')

    mocked.getHistory.mockResolvedValue([entry('h1', 'A', 'https://a.test/')])
    await show(emit, 'downloads')
    await show(emit, 'history')
    mocked.clearHistory.mockRejectedValueOnce(new Error('x'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    clear.click()
    clear.click()
    await settle()
    expect(error).toHaveBeenCalledWith('Failed to clear history:', expect.any(Error))
  })

  it('reloads after history changes while visible', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { emit, mocked } = await setup(undefined, 'history')
    mocked.getHistory.mockClear()

    emit('history:changed')
    emit('history:changed')
    await vi.advanceTimersByTimeAsync(400)
    expect(mocked.getHistory).toHaveBeenCalledTimes(1)

    await show(emit, 'settings')
    emit('history:changed')
    await vi.advanceTimersByTimeAsync(400)
    expect(mocked.getHistory).toHaveBeenCalledTimes(1)

    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocked.getHistory.mockRejectedValueOnce(new Error('x'))
    await show(emit, 'history')
    expect(error).toHaveBeenCalled()

    mocked.removeHistoryEntry.mockRejectedValueOnce(new Error('y'))
  })

  it('logs failed removals', async () => {
    const api = createTestAPI()
    api.mocked.getHistory.mockResolvedValue([entry('h1', 'A', 'https://a.test/')])
    api.mocked.removeHistoryEntry.mockRejectedValue(new Error('x'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await setup(api, 'history')

    $$('.item-remove')[0].click()
    await settle()
    expect(error).toHaveBeenCalledWith('Failed to remove history entry:', expect.any(Error))
  })
})

describe('downloads panel', () => {
  it('shows progress and offers actions for each state', async () => {
    const api = createTestAPI()
    api.mocked.getDownloads.mockResolvedValue([
      download(),
      download({ id: 'd2', status: 'paused', totalBytes: 0 }),
      download({ id: 'd3', status: 'completed', receivedBytes: 2048 }),
      download({ id: 'd4', status: 'cancelled' }),
      download({ id: 'd5', status: 'interrupted' }),
      download({ id: 'd6', status: 'progressing', totalBytes: 0, receivedBytes: 20 * 1024 * 1024 })
    ])
    const { mocked, emit } = await setup(api, 'downloads')

    expect($('#sidebar-subtitle').textContent).toBe('3 downloads in progress')
    expect($$('.download .item-url').map((item) => item.textContent)).toEqual([
      '512 B of 2.0 KB',
      'Paused — 512 B',
      '2.0 KB',
      'Cancelled',
      'Failed',
      '20 MB'
    ])
    expect($$('.download')[0].querySelector('progress')!.value).toBe(25)
    expect($$('.download')[2].querySelector('progress')!.hidden).toBe(true)

    const labels = (index: number): string[] =>
      [...$$('.download')[index].querySelectorAll('.link-button')].map(
        (button) => button.textContent!
      )

    expect(labels(0)).toEqual(['Pause', 'Cancel'])
    expect(labels(1)).toEqual(['Resume', 'Cancel'])
    expect(labels(2)).toEqual(['Open', 'Show in folder', 'Remove'])
    expect(labels(3)).toEqual(['Remove'])

    $$('.download')[2].querySelector<HTMLButtonElement>('.link-button')!.click()
    expect(mocked.downloadAction).toHaveBeenCalledWith('d3', 'open')

    mocked.downloadAction.mockRejectedValueOnce(new Error('No application to open this file'))
    $$('.download')[2].querySelector<HTMLButtonElement>('.link-button')!.click()
    await settle()
    expect($('.panel-error').textContent).toBe('No application to open this file')
    expect($('.panel-error').hidden).toBe(false)

    mocked.downloadAction.mockRejectedValueOnce('weird')
    $$('.download')[2].querySelector<HTMLButtonElement>('.link-button')!.click()
    await settle()
    expect($('.panel-error').textContent).toBe('That didn’t work.')

    $$('.text-button')
      .find((button) => button.textContent === 'Clear finished')!
      .click()
    expect(mocked.clearFinishedDownloads).toHaveBeenCalled()

    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocked.clearFinishedDownloads.mockRejectedValueOnce(new Error('x'))
    $$('.text-button')
      .find((button) => button.textContent === 'Clear finished')!
      .click()
    await settle()

    emit('downloads:changed', [])
    expect($('#sidebar-subtitle').textContent).toBe('Saved to your Downloads folder')
    expect($('.empty').hidden).toBe(false)

    mocked.getDownloads.mockRejectedValueOnce(new Error('y'))
    await show(emit, 'bookmarks')
    emit('downloads:changed', [])
    await show(emit, 'downloads')
    expect(error).toHaveBeenCalledTimes(2)
  })
})

describe('settings panel', () => {
  it('loads and saves settings and resets site permissions', async () => {
    const api = createTestAPI()
    const permissions = [
      { origin: 'https://b.test', permission: 'geolocation', decision: 'deny' as const },
      { origin: 'https://a.test', permission: 'media:video', decision: 'allow' as const },
      { origin: 'https://c.test', permission: 'custom', decision: 'allow' as const }
    ]
    api.mocked.getSitePermissions.mockResolvedValue(permissions)
    api.mocked.removeSitePermission.mockResolvedValue(permissions.slice(1))
    const { mocked, emit } = await setup(api, 'settings')

    const engine = $<HTMLSelectElement>('#search-engine')
    const restore = $<HTMLInputElement>('#restore-session')

    expect(engine.value).toBe('google')
    expect(restore.checked).toBe(true)
    expect($$('.item-title').map((item) => item.textContent)).toEqual([
      'https://a.test',
      'https://b.test',
      'https://c.test'
    ])
    expect($$('.item-url').map((item) => item.textContent)).toEqual([
      'Camera: Allowed',
      'Location: Blocked',
      'custom: Allowed'
    ])

    engine.value = 'duckduckgo'
    engine.dispatchEvent(new Event('change'))
    await settle()
    expect(mocked.updateSettings).toHaveBeenCalledWith({ searchEngine: 'duckduckgo' })
    expect($('.panel-status').textContent).toBe('Saved.')

    restore.checked = false
    restore.dispatchEvent(new Event('change'))
    await settle()
    expect(mocked.updateSettings).toHaveBeenLastCalledWith({ restoreSession: false })

    $$('.link-button')[0].click()
    await settle()
    expect(mocked.removeSitePermission).toHaveBeenCalledWith('https://a.test', 'media:video')
    expect($$('.item')).toHaveLength(2)

    const devTools = $<HTMLInputElement>('#allow-devtools')
    expect(devTools.checked).toBe(false)
    devTools.checked = true
    devTools.dispatchEvent(new Event('change'))
    await settle()
    expect(mocked.updateSettings).toHaveBeenLastCalledWith({ allowDevTools: true })

    emit('settings:changed', { searchEngine: 'bing', restoreSession: true, allowDevTools: true })
    expect(engine.value).toBe('bing')
    expect(devTools.checked).toBe(true)

    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocked.updateSettings.mockRejectedValueOnce(new Error('x'))
    engine.dispatchEvent(new Event('change'))
    await settle()
    expect($('.panel-status').textContent).toBe('Could not save that setting.')

    mocked.removeSitePermission.mockRejectedValueOnce(new Error('y'))
    $$('.link-button')[0].click()
    await settle()

    mocked.getSettings.mockRejectedValueOnce(new Error('z'))
    await show(emit, 'bookmarks')
    emit('settings:changed', { searchEngine: 'google', restoreSession: true, allowDevTools: false })
    expect(engine.value).toBe('bing')
    await show(emit, 'settings')
    expect(error).toHaveBeenCalledTimes(3)
  })
})
