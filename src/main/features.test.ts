import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  shell: {
    openPath: vi.fn(async () => ''),
    showItemInFolder: vi.fn()
  },
  dialog: {
    showMessageBox: vi.fn(async () => ({ response: 0 }))
  },
  dev: { value: false }
}))

vi.mock('electron', () => ({
  app: { getPath: () => tmpdir() },
  shell: electron.shell,
  dialog: electron.dialog
}))
vi.mock('@electron-toolkit/utils', () => ({
  is: {
    get dev() {
      return electron.dev.value
    }
  }
}))

import type { MenuItemConstructorOptions } from 'electron'
import { DownloadManager, isDangerousDownloadName } from './downloads'
import {
  buildApplicationMenu,
  buildPageContextMenu,
  buildTabContextMenu,
  buildToolbarMenu,
  type PageMenuActions,
  type PageMenuParams
} from './menus'
import { PermissionController } from './permissions'
import { isErrorPageURL, loadOrbitPage, orbitPageURL, parseErrorPageURL } from './renderer-pages'
import { buildSuggestions } from './suggestions'

describe('buildSuggestions', () => {
  const sources = {
    engine: 'google' as const,
    bookmarks: async () => [
      {
        id: '1',
        title: 'Orbit Docs',
        url: 'https://docs.orbit.test/',
        favicon: null,
        createdAt: 1
      },
      { id: '2', title: 'Other', url: 'https://other.test/', favicon: null, createdAt: 1 }
    ],
    searchHistory: async () => [
      { url: 'https://docs.orbit.test/', title: 'Orbit Docs', score: 3 },
      { url: 'https://orbit.test/blog', title: 'Blog', score: 2 }
    ]
  }

  it('starts with a search, then bookmarks, then history, without duplicates', async () => {
    const results = await buildSuggestions('orbit', sources)

    expect(results.map((item) => [item.kind, item.url])).toEqual([
      ['search', 'https://www.google.com/search?q=orbit'],
      ['bookmark', 'https://docs.orbit.test/'],
      ['history', 'https://orbit.test/blog']
    ])
  })

  it('offers the address first when the text looks like one', async () => {
    const results = await buildSuggestions('orbit.dev', sources)

    expect(results[0]).toEqual({
      kind: 'url',
      title: 'https://orbit.dev/',
      url: 'https://orbit.dev/'
    })
    expect(results[1].kind).toBe('search')
  })

  it('returns nothing for blank input and caps the list', async () => {
    expect(await buildSuggestions('  ', sources)).toEqual([])

    const many = await buildSuggestions('x', {
      ...sources,
      bookmarks: async () => [],
      searchHistory: async () =>
        Array.from({ length: 20 }, (_, index) => ({
          url: `https://x.test/${index}`,
          title: 'x',
          score: 1
        }))
    })
    expect(many).toHaveLength(8)
  })
})

describe('menus', () => {
  const params = (overrides: Partial<PageMenuParams> = {}): PageMenuParams => ({
    x: 1,
    y: 2,
    linkURL: '',
    srcURL: '',
    mediaType: 'none',
    selectionText: '',
    isEditable: false,
    misspelledWord: '',
    dictionarySuggestions: [],
    editFlags: {
      canUndo: true,
      canRedo: false,
      canCut: true,
      canCopy: true,
      canPaste: true,
      canSelectAll: true
    },
    ...overrides
  })

  const actions = (overrides: Partial<PageMenuActions> = {}): PageMenuActions => ({
    canGoBack: true,
    canGoForward: false,
    isOrbitUI: false,
    openInNewTab: vi.fn(),
    copyText: vi.fn(),
    download: vi.fn(),
    copyImageAt: vi.fn(),
    searchFor: vi.fn(),
    edit: vi.fn(),
    replaceMisspelling: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    reload: vi.fn(),
    bookmarkPage: vi.fn(),
    inspect: vi.fn(),
    ...overrides
  })

  const labels = (items: MenuItemConstructorOptions[]): string[] =>
    items.map((item) => item.label ?? item.type ?? item.role ?? '')

  const click = (items: MenuItemConstructorOptions[], label: string): void => {
    const item = items.find((candidate) => candidate.label === label)
    if (!item?.click) throw new Error(`No clickable item ${label}`)
    ;(item.click as () => void)()
  }

  it('shows page navigation items on a blank area', () => {
    const handlers = actions()
    const menu = buildPageContextMenu(params(), handlers)

    expect(labels(menu)).toEqual([
      'Back',
      'Forward',
      'Reload',
      'separator',
      'Bookmark This Page',
      'separator',
      'Inspect'
    ])
    expect(menu[1].enabled).toBe(false)

    for (const label of ['Back', 'Forward', 'Reload', 'Bookmark This Page', 'Inspect'])
      click(menu, label)

    expect(handlers.back).toHaveBeenCalled()
    expect(handlers.forward).toHaveBeenCalled()
    expect(handlers.reload).toHaveBeenCalled()
    expect(handlers.bookmarkPage).toHaveBeenCalled()
    expect(handlers.inspect).toHaveBeenCalledWith(1, 2)
  })

  it('offers link, image and selection actions', () => {
    const handlers = actions()
    const menu = buildPageContextMenu(
      params({
        linkURL: 'https://a.test/',
        srcURL: 'https://a.test/i.png',
        mediaType: 'image',
        selectionText: '  a very long selection that keeps going and going  '
      }),
      handlers
    )

    for (const label of [
      'Open Link in New Tab',
      'Copy Link Address',
      'Save Link As…',
      'Open Image in New Tab',
      'Copy Image',
      'Copy Image Address',
      'Save Image As…',
      'Copy'
    ]) {
      click(menu, label)
    }

    const search = menu.find((item) => item.label?.startsWith('Search for'))!
    expect(search.label).toBe('Search for “a very long selection that ke…”')
    ;(search.click as () => void)()

    expect(handlers.openInNewTab).toHaveBeenCalledWith('https://a.test/')
    expect(handlers.openInNewTab).toHaveBeenCalledWith('https://a.test/i.png')
    expect(handlers.copyText).toHaveBeenCalledWith('https://a.test/i.png')
    expect(handlers.download).toHaveBeenCalledTimes(2)
    expect(handlers.copyImageAt).toHaveBeenCalledWith(1, 2)
    expect(handlers.edit).toHaveBeenCalledWith('copy')
    expect(handlers.searchFor).toHaveBeenCalledWith(
      'a very long selection that keeps going and going'
    )
    expect(labels(menu)).not.toContain('Back')
  })

  it('ignores non-web links', () => {
    const menu = buildPageContextMenu(params({ linkURL: 'javascript:alert(1)' }), actions())
    expect(labels(menu)).not.toContain('Open Link in New Tab')
  })

  it('shows editing and spelling items in text fields', () => {
    const handlers = actions()
    const menu = buildPageContextMenu(
      params({ isEditable: true, misspelledWord: 'teh', dictionarySuggestions: ['the', 'ten'] }),
      handlers
    )

    click(menu, 'the')
    for (const label of ['Undo', 'Redo', 'Cut', 'Paste', 'Select All']) click(menu, label)

    expect(handlers.replaceMisspelling).toHaveBeenCalledWith('the')
    expect(handlers.edit).toHaveBeenCalledWith('selectAll')
    expect(menu.find((item) => item.label === 'Redo')?.enabled).toBe(false)
  })

  it('limits Orbit UI pages to editing commands', () => {
    const menu = buildPageContextMenu(
      params({ isEditable: true, linkURL: 'https://a.test/', selectionText: 'hi' }),
      actions({ isOrbitUI: true })
    )

    expect(labels(menu)).toEqual([
      'Undo',
      'Redo',
      'separator',
      'Cut',
      'Copy',
      'Paste',
      'Select All'
    ])
    expect(buildPageContextMenu(params(), actions({ isOrbitUI: true }))).toEqual([])
  })

  it('builds the tab menu', () => {
    const handlers = {
      newTab: vi.fn(),
      duplicate: vi.fn(),
      togglePin: vi.fn(),
      close: vi.fn(),
      closeOthers: vi.fn(),
      closeToRight: vi.fn(),
      reopenClosed: vi.fn()
    }
    const menu = buildTabContextMenu(
      { isPinned: true, tabCount: 1, tabsToRight: 0, canReopen: false },
      handlers,
      'darwin'
    )

    expect(menu.find((item) => item.label === 'Unpin Tab')).toBeDefined()
    expect(menu.find((item) => item.label === 'Close Other Tabs')?.enabled).toBe(false)
    expect(menu.find((item) => item.label === 'New Tab')?.accelerator).toBe('CmdOrCtrl+T')
  })

  it('builds the toolbar and application menus', () => {
    const run = vi.fn()
    const inspect = vi.fn()
    const options = {
      platform: 'linux' as const,
      appName: 'Orbit',
      isDev: true,
      allowDevTools: true,
      run,
      inspectOrbitUI: inspect
    }

    const toolbar = buildToolbarMenu(options)
    click(toolbar, 'New Private Window')
    click(toolbar, 'Inspect Orbit UI')

    expect(run).toHaveBeenCalledWith('newPrivateWindow')
    expect(inspect).toHaveBeenCalled()
    expect(toolbar.at(-1)?.role).toBe('quit')

    const mac = buildApplicationMenu({ ...options, platform: 'darwin', isDev: false })
    expect(mac.map((item) => item.label ?? item.role)).toEqual([
      'Orbit',
      'File',
      'editMenu',
      'View',
      'History',
      'Bookmarks',
      'Tab',
      'windowMenu'
    ])
    expect(
      buildToolbarMenu({ ...options, platform: 'darwin' }).some((item) => item.role === 'quit')
    ).toBe(false)

    const locked = buildToolbarMenu({ ...options, isDev: false, allowDevTools: false })
    expect(locked.some((item) => item.label === 'Developer Tools')).toBe(false)
    expect(locked.some((item) => item.label === 'Inspect Orbit UI')).toBe(false)
  })
})

describe('renderer pages', () => {
  const contents = (): Electron.WebContents =>
    ({ loadURL: vi.fn(async () => undefined), loadFile: vi.fn(async () => undefined) }) as never

  afterEach(() => {
    electron.dev.value = false
    delete (process.env as Record<string, string | undefined>).ELECTRON_RENDERER_URL
  })

  it('loads bundled files in production', async () => {
    const target = contents()
    await loadOrbitPage(target, 'error', { url: 'https://a.test/' })

    expect(target.loadFile).toHaveBeenCalledWith(
      expect.stringMatching(/renderer[\\/]error\.html$/),
      {
        query: { url: 'https://a.test/' }
      }
    )
    expect(orbitPageURL('index')).toMatch(/^file:.*index\.html$/)
  })

  it('loads from the dev server in development', async () => {
    electron.dev.value = true
    ;(process.env as Record<string, string | undefined>).ELECTRON_RENDERER_URL =
      'http://localhost:5173'

    const target = contents()
    await loadOrbitPage(target, 'error', { url: 'https://a.test/', code: '-105' })

    expect(target.loadURL).toHaveBeenCalledWith(
      'http://localhost:5173/error.html?url=https%3A%2F%2Fa.test%2F&code=-105'
    )
  })

  it('recognizes and parses error page addresses', () => {
    const base = orbitPageURL('error')
    const url = `${base}?url=${encodeURIComponent('https://a.test/')}&code=-105&description=ERR_NAME_NOT_RESOLVED`

    expect(isErrorPageURL(url)).toBe(true)
    expect(isErrorPageURL('https://a.test/')).toBe(false)
    expect(parseErrorPageURL(url)).toEqual({
      url: 'https://a.test/',
      code: -105,
      description: 'ERR_NAME_NOT_RESOLVED'
    })
    expect(parseErrorPageURL(base)).toBeNull()
    expect(parseErrorPageURL('https://a.test/')).toBeNull()
  })
})

class FakeDownloadItem extends EventEmitter {
  savePath = ''
  received = 0
  paused = false
  cancel = vi.fn(() => this.emit('done', {}, 'cancelled'))
  pause = vi.fn(() => (this.paused = true))
  resume = vi.fn(() => (this.paused = false))
  canResume = vi.fn(() => true)

  constructor(private readonly name: string) {
    super()
  }

  getFilename(): string {
    return this.name
  }
  setSavePath(path: string): void {
    this.savePath = path
  }
  getURL(): string {
    return `https://files.test/${this.name}`
  }
  getTotalBytes(): number {
    return 100
  }
  getReceivedBytes(): number {
    return this.received
  }
  isPaused(): boolean {
    return this.paused
  }
}

describe('DownloadManager', () => {
  let folder = ''

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'orbit-downloads-'))
    electron.shell.openPath.mockClear()
  })

  afterEach(async () => {
    vi.useRealTimers()
    await rm(folder, { recursive: true, force: true })
  })

  it('saves to a unique path and tracks progress', async () => {
    vi.useFakeTimers()
    await writeFile(join(folder, 'report.pdf'), 'existing')

    const manager = new DownloadManager(() => folder)
    const listener = vi.fn()
    manager.onChange(listener)

    const session = new EventEmitter() as unknown as Electron.Session
    manager.attach(session)
    manager.attach(session)

    const item = new FakeDownloadItem('report.pdf')
    session.emit('will-download', {}, item)

    const second = new FakeDownloadItem('report.pdf')
    manager.track(second as never)

    expect(item.savePath).toBe(join(folder, 'report (1).pdf'))
    expect(second.savePath).toBe(join(folder, 'report (2).pdf'))
    expect(manager.activeCount()).toBe(2)

    item.received = 50
    item.emit('updated', {}, 'progressing')
    item.emit('updated', {}, 'progressing')
    await vi.advanceTimersByTimeAsync(300)

    const [latest] = listener.mock.calls.at(-1)!
    expect(
      latest.find((download: { filename: string }) => download.filename === 'report (1).pdf')
    ).toMatchObject({
      receivedBytes: 50,
      status: 'progressing'
    })

    item.paused = true
    item.emit('updated', {}, 'progressing')
    item.emit('updated', {}, 'interrupted')
    await vi.advanceTimersByTimeAsync(300)

    item.received = 100
    item.emit('done', {}, 'completed')
    expect(manager.list().find((download) => download.savePath === item.savePath)?.status).toBe(
      'completed'
    )
    expect(manager.activeCount()).toBe(1)
  })

  it('performs actions that fit the download state', async () => {
    const manager = new DownloadManager(() => folder)
    const item = new FakeDownloadItem('a.zip')
    const info = manager.track(item as never)

    await expect(manager.perform(info.id, 'open')).rejects.toThrow('The download has not finished.')
    await expect(manager.perform(info.id, 'remove')).rejects.toThrow(
      'Cancel the download before removing it.'
    )
    await expect(manager.perform('missing', 'open')).rejects.toThrow('Unknown download.')

    await manager.perform(info.id, 'pause')
    expect(item.pause).toHaveBeenCalled()
    await manager.perform(info.id, 'resume')
    expect(item.resume).toHaveBeenCalled()
    await manager.perform(info.id, 'show')
    expect(electron.shell.showItemInFolder).toHaveBeenCalledWith(item.savePath)

    await manager.perform(info.id, 'cancel')
    expect(manager.list()[0].status).toBe('cancelled')

    await manager.perform(info.id, 'cancel')
    expect(item.cancel).toHaveBeenCalledTimes(1)

    await manager.perform(info.id, 'remove')
    expect(manager.list()).toEqual([])
  })

  it('opens finished files and reports failures', async () => {
    const manager = new DownloadManager(() => folder)
    const item = new FakeDownloadItem('done.txt')
    const info = manager.track(item as never)
    item.emit('done', {}, 'completed')

    await manager.perform(info.id, 'open')
    expect(electron.shell.openPath).toHaveBeenCalledWith(item.savePath)

    electron.shell.openPath.mockResolvedValueOnce('No application')
    await expect(manager.perform(info.id, 'open')).rejects.toThrow('No application')
  })

  it('asks before opening executable or script downloads', async () => {
    expect(isDangerousDownloadName('setup.exe')).toBe(true)
    expect(isDangerousDownloadName('notes.txt')).toBe(false)

    const denied = vi.fn(async () => false)
    const manager = new DownloadManager(() => folder, denied)
    const item = new FakeDownloadItem('setup.exe')
    const info = manager.track(item as never)
    item.emit('done', {}, 'completed')

    await manager.perform(info.id, 'open')
    expect(denied).toHaveBeenCalledWith('setup.exe')
    expect(electron.shell.openPath).not.toHaveBeenCalled()

    const allowed = new DownloadManager(
      () => folder,
      async () => true
    )
    const exe = new FakeDownloadItem('tool.dmg')
    const exeInfo = allowed.track(exe as never)
    exe.emit('done', {}, 'completed')
    await allowed.perform(exeInfo.id, 'open')
    expect(electron.shell.openPath).toHaveBeenCalledWith(exe.savePath)
  })

  it('uses the native dialog when opening a dangerous download', async () => {
    electron.dialog.showMessageBox.mockResolvedValueOnce({ response: 0 })
    const manager = new DownloadManager(() => folder)
    const item = new FakeDownloadItem('run.sh')
    const info = manager.track(item as never)
    item.emit('done', {}, 'completed')

    await manager.perform(info.id, 'open')
    expect(electron.dialog.showMessageBox).toHaveBeenCalled()
    expect(electron.shell.openPath).not.toHaveBeenCalled()

    electron.dialog.showMessageBox.mockResolvedValueOnce({ response: 1 })
    await manager.perform(info.id, 'open')
    expect(electron.shell.openPath).toHaveBeenCalledWith(item.savePath)
  })

  it('clears finished downloads only', () => {
    const manager = new DownloadManager(() => folder)
    const running = new FakeDownloadItem('running.bin')
    const finished = new FakeDownloadItem('finished.bin')

    manager.track(running as never)
    manager.track(finished as never)
    finished.emit('done', {}, 'completed')
    manager.clearFinished()

    expect(manager.list().map((download) => download.filename)).toEqual(['running.bin'])
  })
})

describe('PermissionController', () => {
  type Window = { name: string }

  const makeSession = (): Electron.Session & {
    request?: (...args: unknown[]) => void
    check?: (...args: unknown[]) => boolean
  } => {
    const session = {
      setPermissionRequestHandler: vi.fn((handler) => (session.request = handler)),
      setPermissionCheckHandler: vi.fn((handler) => (session.check = handler))
    } as unknown as Electron.Session & {
      request?: (...args: unknown[]) => void
      check?: (...args: unknown[]) => boolean
    }
    return session
  }

  const tab = (session: Electron.Session, url = 'https://a.test/page'): Electron.WebContents =>
    ({ getURL: () => url, session, isDestroyed: () => false }) as never

  function setup(isPrivate = false) {
    const window: Window = { name: 'w' }
    const session = makeSession()
    const contents = tab(session)
    const save = vi.fn(async () => undefined)
    const publish = vi.fn()
    const controller = new PermissionController<Window>(
      (target) => (target === contents ? { window, isPrivate } : null),
      {
        load: async () => [
          { origin: 'https://saved.test', permission: 'geolocation', decision: 'allow' }
        ],
        save
      },
      publish
    )

    controller.attach(session, isPrivate)
    controller.attach(session, isPrivate)

    return { window, session, contents, save, publish, controller }
  }

  it('allows harmless permissions and denies unknown or untrusted requests', () => {
    const { session, contents } = setup()
    const callback = vi.fn()

    session.request!(contents, 'fullscreen', callback, {})
    session.request!(contents, 'openExternal', callback, {})
    session.request!({ getURL: () => 'https://a.test/' }, 'geolocation', callback, {})
    session.request!(contents, 'geolocation', callback, { requestingUrl: 'file:///x' })

    expect(callback.mock.calls.map(([granted]) => granted)).toEqual([true, false, false, false])
    expect(session.setPermissionRequestHandler).toHaveBeenCalledTimes(1)
  })

  it('asks, then remembers decisions when requested', async () => {
    const { window, session, contents, save, publish, controller } = setup()
    const first = vi.fn()

    session.request!(contents, 'media', first, { mediaTypes: ['video'] })

    const [prompt] = controller.prompts(window)
    expect(prompt).toMatchObject({
      origin: 'https://a.test',
      permission: 'media:video',
      description: 'use your camera'
    })
    expect(publish).toHaveBeenCalledWith(window)

    await controller.respond({ name: 'other' }, prompt.id, true, true)
    expect(first).not.toHaveBeenCalled()

    await controller.respond(window, prompt.id, true, true)
    expect(first).toHaveBeenCalledWith(true)
    expect(save).toHaveBeenCalledWith('https://a.test', 'media:video', 'allow')

    const second = vi.fn()
    session.request!(contents, 'media', second, { mediaTypes: ['video'] })
    expect(second).toHaveBeenCalledWith(true)

    expect(session.check!(contents, 'media', 'https://a.test', { mediaType: 'video' })).toBe(true)
    expect(session.check!(contents, 'media', 'https://a.test', { mediaType: 'audio' })).toBe(false)
    expect(session.check!(contents, 'fullscreen', 'https://a.test', {})).toBe(true)
    expect(session.check!(contents, 'openExternal', 'https://a.test', {})).toBe(false)
    expect(session.check!(null, 'geolocation', 'https://a.test', {})).toBe(false)
  })

  it('loads saved decisions and forgets removed ones', async () => {
    const { session, controller } = setup()
    const contents = tab(session, 'https://saved.test/')
    const lookupController = new PermissionController<Window>(
      () => ({ window: { name: 'w' }, isPrivate: false }),
      {
        load: async () => [
          { origin: 'https://saved.test', permission: 'geolocation', decision: 'allow' }
        ],
        save: vi.fn()
      },
      vi.fn()
    )

    await lookupController.load()
    expect(lookupController.check(contents, 'geolocation', 'https://saved.test')).toBe(true)

    lookupController.forget('https://saved.test', 'geolocation')
    expect(lookupController.check(contents, 'geolocation', 'https://saved.test')).toBe(false)

    await controller.load()
  })

  it('keeps private-window decisions in memory only', async () => {
    const { window, session, contents, save, controller } = setup(true)
    const callback = vi.fn()

    session.request!(contents, 'notifications', callback, {})
    const [prompt] = controller.prompts(window)
    await controller.respond(window, prompt.id, false, true)

    expect(callback).toHaveBeenCalledWith(false)
    expect(save).not.toHaveBeenCalled()

    const again = vi.fn()
    session.request!(contents, 'notifications', again, {})
    expect(again).toHaveBeenCalledWith(false)
  })

  it('does not remember one-off answers', async () => {
    const { window, session, contents, save, controller } = setup()

    session.request!(contents, 'geolocation', vi.fn(), {})
    await controller.respond(window, controller.prompts(window)[0].id, true, false)

    expect(save).not.toHaveBeenCalled()
    expect(controller.check(contents, 'geolocation', 'https://a.test')).toBe(false)
  })

  it('denies pending prompts when the tab navigates or closes', () => {
    const { window, session, contents, publish, controller } = setup()
    const callback = vi.fn()

    session.request!(contents, 'geolocation', callback, {})
    publish.mockClear()

    controller.cancelFor({} as never)
    expect(publish).not.toHaveBeenCalled()

    controller.cancelFor(contents)
    expect(callback).toHaveBeenCalledWith(false)
    expect(controller.prompts(window)).toEqual([])
    expect(publish).toHaveBeenCalledWith(window)
  })
})
