// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserState, TabInfo } from '../../../shared/types'
import { createTestAPI, loadPage, settle } from '../test-api'
import { AddressBar, BLUR_HIDE_DELAY_MS } from './address-bar'
import { initChrome } from './main'
import { TabStrip } from './tab-strip'

const tab = (overrides: Partial<TabInfo> = {}): TabInfo => ({
  id: 't1',
  title: 'Example',
  url: 'https://example.com/',
  favicon: null,
  isLoading: false,
  isActive: true,
  isPinned: false,
  ...overrides
})

const state = (overrides: Partial<BrowserState> = {}): BrowserState => ({
  isPrivate: false,
  activeTabId: 't1',
  url: 'https://example.com/',
  title: 'Example',
  canGoBack: true,
  canGoForward: false,
  isLoading: false,
  zoomPercent: 100,
  sidebar: null,
  activeDownloads: 0,
  tabs: [tab()],
  ...overrides
})

const $ = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!

beforeEach(async () => {
  await loadPage('index')
})

afterEach(() => {
  vi.useRealTimers()
})

describe('TabStrip', () => {
  function setup() {
    const container = $('#tabs')
    const actions = {
      switchTab: vi.fn(),
      closeTab: vi.fn(),
      moveTab: vi.fn(),
      showTabMenu: vi.fn(),
      newTab: vi.fn()
    }
    return { container, actions, strip: new TabStrip(container, actions) }
  }

  it('updates tabs in place instead of recreating them', () => {
    const { container, strip } = setup()

    strip.render([tab(), tab({ id: 't2', title: 'Two', isActive: false, isLoading: true })])
    const [first, second] = [...container.children]

    expect(second.querySelector<HTMLElement>('.tab-loading')!.hidden).toBe(false)

    strip.render([
      tab({ title: 'Renamed', favicon: 'https://example.com/icon.png' }),
      tab({ id: 't2', title: 'Two', isActive: false })
    ])

    expect(container.children[0]).toBe(first)
    expect(first.querySelector('.tab-title-text')!.textContent).toBe('Renamed')
    expect(first.querySelector('img.tab-favicon')).not.toBeNull()
    expect(second.querySelector<HTMLElement>('.tab-loading')!.hidden).toBe(true)

    strip.render([tab({ id: 't2', title: 'Two', isPinned: true }), tab({ isActive: false })])
    expect([...container.children]).toEqual([second, first])
    expect(second.classList.contains('pinned')).toBe(true)
    expect(second.classList.contains('active')).toBe(true)
    expect(second.querySelector('button')!.title).toBe('Two')

    strip.render([tab({ id: 't2' })])
    expect(container.children).toHaveLength(1)
  })

  it('switches, closes and opens menus for tabs', () => {
    const { container, strip, actions } = setup()
    strip.render([tab()])
    const root = container.querySelector<HTMLElement>('.tab')!

    root.querySelector<HTMLButtonElement>('.tab-title')!.click()
    root.querySelector<HTMLButtonElement>('.tab-close')!.click()
    root.dispatchEvent(new MouseEvent('auxclick', { button: 1 }))
    root.dispatchEvent(new MouseEvent('auxclick', { button: 2 }))
    root.dispatchEvent(new MouseEvent('mousedown', { button: 1 }))
    root.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true }))
    container.dispatchEvent(new MouseEvent('dblclick'))
    root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))

    expect(actions.switchTab).toHaveBeenCalledWith('t1')
    expect(actions.closeTab).toHaveBeenCalledTimes(2)
    expect(actions.showTabMenu).toHaveBeenCalledWith('t1')
    expect(actions.newTab).toHaveBeenCalledTimes(1)
  })

  it('reorders tabs by drag and drop', () => {
    const { container, strip, actions } = setup()
    strip.render([
      tab({ id: 'a' }),
      tab({ id: 'b', isActive: false }),
      tab({ id: 'c', isActive: false })
    ])

    const tabs = [...container.querySelectorAll<HTMLElement>('.tab')]
    tabs.forEach((element, index) => {
      element.getBoundingClientRect = () => ({ left: index * 100, width: 100 }) as DOMRect
    })

    const data = new Map<string, string>()
    const dataTransfer = {
      types: ['application/x-orbit-tab'],
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      dropEffect: '',
      effectAllowed: ''
    }
    const dragEvent = (type: string, clientX = 0): Event =>
      Object.assign(new Event(type, { cancelable: true, bubbles: true }), { dataTransfer, clientX })

    tabs[0].dispatchEvent(dragEvent('dragstart'))
    expect(tabs[0].classList.contains('dragging')).toBe(true)

    container.dispatchEvent(dragEvent('dragover', 260))
    expect(tabs[2].classList.contains('drop-after')).toBe(true)

    container.dispatchEvent(dragEvent('dragover', 120))
    expect(tabs[1].classList.contains('drop-before')).toBe(true)
    expect(tabs[2].classList.contains('drop-after')).toBe(false)

    container.dispatchEvent(dragEvent('drop', 260))
    expect(actions.moveTab).toHaveBeenCalledWith('a', 2)

    container.dispatchEvent(dragEvent('drop', 10))
    expect(actions.moveTab).toHaveBeenCalledTimes(1)

    container.dispatchEvent(dragEvent('dragleave'))
    tabs[0].dispatchEvent(dragEvent('dragend'))
    expect(tabs[0].classList.contains('dragging')).toBe(false)

    const foreign = Object.assign(new Event('dragover', { cancelable: true }), {
      dataTransfer: { types: ['text/plain'] }
    })
    container.dispatchEvent(foreign)
    expect(foreign.defaultPrevented).toBe(false)

    data.clear()
    container.dispatchEvent(dragEvent('drop', 10))
    expect(actions.moveTab).toHaveBeenCalledTimes(1)
  })
})

describe('AddressBar', () => {
  function setup() {
    const form = $<HTMLFormElement>('#address-form')
    const input = $<HTMLInputElement>('#address')
    const actions = {
      navigate: vi.fn(),
      openURL: vi.fn(),
      querySuggestions: vi.fn(),
      selectSuggestion: vi.fn(),
      hideSuggestions: vi.fn()
    }
    const bar = new AddressBar(form, input, actions)
    return { form, input, actions, bar }
  }

  const suggestions = {
    items: [
      { kind: 'search' as const, title: 'cats', url: 'https://www.google.com/search?q=cats' },
      { kind: 'history' as const, title: 'Cats', url: 'https://cats.test/' }
    ],
    selectedIndex: -1
  }

  it('shows the page address unless the user is typing', () => {
    const { input, bar } = setup()

    bar.setURL('https://a.test/')
    expect(input.value).toBe('https://a.test/')

    input.focus()
    input.value = 'typing'
    bar.setURL('https://b.test/')
    expect(input.value).toBe('typing')
  })

  it('asks for suggestions while typing and navigates on Enter', () => {
    const { input, form, actions } = setup()

    input.focus()
    input.value = 'cats'
    input.dispatchEvent(new Event('input'))
    expect(actions.querySuggestions).toHaveBeenCalledWith(
      'cats',
      expect.objectContaining({ width: expect.any(Number) })
    )

    form.dispatchEvent(new Event('submit', { cancelable: true }))
    expect(actions.navigate).toHaveBeenCalledWith('cats')
    expect(actions.hideSuggestions).toHaveBeenCalled()
  })

  it('moves through suggestions with the arrow keys', () => {
    const { input, form, actions, bar } = setup()
    const key = (name: string): void => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: name, cancelable: true }))
    }

    input.focus()
    input.value = 'cat'
    input.dispatchEvent(new Event('input'))
    bar.setSuggestions(suggestions)

    key('ArrowDown')
    expect(actions.selectSuggestion).toHaveBeenLastCalledWith(0)
    key('ArrowUp')
    expect(actions.selectSuggestion).toHaveBeenLastCalledWith(1)

    bar.setSuggestions({ ...suggestions, selectedIndex: 1 })
    expect(input.value).toBe('https://cats.test/')
    key('ArrowDown')
    expect(actions.selectSuggestion).toHaveBeenLastCalledWith(-1)

    bar.setSuggestions({ ...suggestions, selectedIndex: 0 })
    expect(input.value).toBe('cats')

    bar.setSuggestions({ ...suggestions, selectedIndex: -1 })
    expect(input.value).toBe('cat')
    expect(input.getAttribute('aria-expanded')).toBe('true')

    bar.setSuggestions({ ...suggestions, selectedIndex: 1 })
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    expect(actions.openURL).toHaveBeenCalledWith('https://cats.test/')
  })

  it('handles Escape and blur', () => {
    vi.useFakeTimers()
    const { input, actions, bar } = setup()
    bar.setURL('https://page.test/')

    input.focus()
    input.value = 'ca'
    input.dispatchEvent(new Event('input'))
    bar.setSuggestions(suggestions)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(actions.hideSuggestions).toHaveBeenCalled()
    expect(input.value).toBe('ca')

    bar.setSuggestions({ items: [], selectedIndex: -1 })
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(input.value).toBe('https://page.test/')

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(actions.selectSuggestion).not.toHaveBeenCalled()

    // Refocusing before the delay cancels the pending hide.
    actions.hideSuggestions.mockClear()
    input.focus()
    input.value = 'draft'
    input.blur()
    input.focus()
    vi.advanceTimersByTime(BLUR_HIDE_DELAY_MS)
    expect(actions.hideSuggestions).not.toHaveBeenCalled()

    input.blur()
    vi.advanceTimersByTime(BLUR_HIDE_DELAY_MS)
    expect(actions.hideSuggestions).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('https://page.test/')
  })
})

describe('chrome page', () => {
  async function setup(api = createTestAPI()) {
    window.orbit = api.api
    initChrome()
    await settle()
    return api
  }

  it('renders browser state', async () => {
    const { emit, mocked } = await setup()

    expect(mocked.ready).toHaveBeenCalled()

    emit(
      'browser:state',
      state({
        isLoading: true,
        zoomPercent: 125,
        sidebar: 'history',
        activeDownloads: 2,
        isPrivate: true
      })
    )

    expect($('#address')).toBe(document.activeElement)
    expect(($('#back') as HTMLButtonElement).disabled).toBe(false)
    expect(($('#forward') as HTMLButtonElement).disabled).toBe(true)
    expect($('#reload').textContent).toBe('×')
    expect($('#loading').hidden).toBe(false)
    expect($('#zoom').hidden).toBe(false)
    expect($('#zoom').textContent).toBe('125%')
    expect($('[data-panel="history"]').getAttribute('aria-pressed')).toBe('true')
    expect($('#downloads-badge').textContent).toBe('2')
    expect(document.body.classList.contains('private')).toBe(true)
    expect(document.title).toBe('Example — Orbit (Private)')

    $('#reload').click()
    expect(mocked.stop).toHaveBeenCalled()

    emit(
      'browser:state',
      state({ title: '', url: 'about:blank', tabs: [tab(), tab({ id: 't2' })] })
    )
    expect(document.title).toBe('Orbit')
    expect(($('#bookmark-toggle') as HTMLButtonElement).disabled).toBe(true)

    $('#reload').click()
    expect(mocked.reload).toHaveBeenCalled()
  })

  it('wires toolbar buttons', async () => {
    const { mocked } = await setup()

    $('#back').click()
    $('#forward').click()
    $('#zoom').click()
    $('#new-tab').click()
    $('[data-panel="bookmarks"]').click()
    $('#app-menu').click()

    expect(mocked.back).toHaveBeenCalled()
    expect(mocked.forward).toHaveBeenCalled()
    expect(mocked.resetZoom).toHaveBeenCalled()
    expect(mocked.newTab).toHaveBeenCalled()
    expect(mocked.toggleSidebar).toHaveBeenCalledWith('bookmarks')
    expect(mocked.showAppMenu).toHaveBeenCalledWith(expect.any(Number), expect.any(Number))
  })

  it('toggles the bookmark for the current page and follows changes', async () => {
    const saved = {
      id: 'b1',
      title: 'Example',
      url: 'https://example.com/',
      favicon: null,
      createdAt: 1
    }
    const api = createTestAPI()
    api.mocked.addBookmark.mockResolvedValue([saved])
    api.mocked.removeBookmark.mockResolvedValue([])
    const { emit, mocked } = await setup(api)

    emit('browser:state', state())
    const star = $('#bookmark-toggle')

    star.click()
    await settle()
    expect(mocked.addBookmark).toHaveBeenCalledWith({
      url: 'https://example.com/',
      title: 'Example',
      favicon: null
    })
    expect(star.getAttribute('aria-pressed')).toBe('true')

    star.click()
    await settle()
    expect(mocked.removeBookmark).toHaveBeenCalledWith('b1')
    expect(star.getAttribute('aria-pressed')).toBe('false')

    emit('bookmarks:changed', [saved])
    expect(star.textContent).toBe('★')

    mocked.removeBookmark.mockRejectedValueOnce(new Error('disk full'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    star.click()
    await settle()
    expect(error).toHaveBeenCalled()

    emit('browser:state', state({ url: 'about:blank' }))
    star.click()
    expect(mocked.addBookmark).toHaveBeenCalledTimes(1)
  })

  it('logs bookmark loading failures', async () => {
    const api = createTestAPI()
    api.mocked.getBookmarks.mockRejectedValue(new Error('nope'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await setup(api)

    expect(error).toHaveBeenCalledWith('Failed to load bookmarks:', expect.any(Error))
  })

  it('drives the find bar', async () => {
    const { emit, mocked } = await setup()
    const bar = $('#find-bar')
    const input = $<HTMLInputElement>('#find-input')
    const count = $('#find-count')

    emit('find:show')
    expect(bar.hidden).toBe(false)

    input.value = 'orbit'
    input.dispatchEvent(new Event('input'))
    expect(mocked.find).toHaveBeenLastCalledWith({ text: 'orbit', forward: true, findNext: false })

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }))
    expect(mocked.find).toHaveBeenLastCalledWith({ text: 'orbit', forward: false, findNext: true })
    $('#find-next').click()
    $('#find-previous').click()
    expect(mocked.find).toHaveBeenCalledTimes(4)

    emit('find:result', { activeMatchOrdinal: 2, matches: 3 })
    expect(count.textContent).toBe('2/3')
    emit('find:result', { activeMatchOrdinal: 0, matches: 0 })
    expect(count.textContent).toBe('No results')

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(bar.hidden).toBe(true)
    expect(mocked.stopFind).toHaveBeenCalledTimes(1)

    emit('find:show')
    expect(mocked.find).toHaveBeenCalledTimes(5)
    $('#find-close').click()
    $('#find-close').click()
    expect(mocked.stopFind).toHaveBeenCalledTimes(2)

    emit('find:show')
    emit('find:hide')
    expect(bar.hidden).toBe(true)

    input.value = ''
    emit('find:result', { activeMatchOrdinal: 0, matches: 0 })
    expect(count.textContent).toBe('')
  })

  it('asks about permissions one at a time', async () => {
    const { emit, mocked } = await setup()
    const bar = $('#permission-bar')

    const prompts = [
      {
        id: 'p1',
        origin: 'https://cam.test',
        permission: 'media:video',
        description: 'use your camera'
      },
      {
        id: 'p2',
        origin: 'https://map.test',
        permission: 'geolocation',
        description: 'know your location'
      }
    ]

    emit('permission:prompts', prompts)
    expect(bar.hidden).toBe(false)
    expect($('#permission-text').textContent).toBe(
      'https://cam.test wants to use your camera (+1 more)'
    )

    $<HTMLInputElement>('#permission-remember').checked = false
    $('#permission-allow').click()
    expect(mocked.respondToPermission).toHaveBeenCalledWith('p1', true, false)

    emit('permission:prompts', prompts)
    expect($<HTMLInputElement>('#permission-remember').checked).toBe(false)

    emit('permission:prompts', [prompts[1]])
    expect($<HTMLInputElement>('#permission-remember').checked).toBe(true)
    $('#permission-block').click()
    expect(mocked.respondToPermission).toHaveBeenLastCalledWith('p2', false, true)

    emit('permission:prompts', [])
    expect(bar.hidden).toBe(true)
    $('#permission-allow').click()
    expect(mocked.respondToPermission).toHaveBeenCalledTimes(2)
  })

  it('follows main-process focus and suggestion events', async () => {
    const { emit } = await setup()
    const input = $<HTMLInputElement>('#address')

    input.blur()
    emit('browser:focus-address')
    expect(document.activeElement).toBe(input)

    emit('suggestions:state', {
      items: [{ kind: 'url', title: 'https://a.test/', url: 'https://a.test/' }],
      selectedIndex: 0
    })
    expect(input.value).toBe('https://a.test/')
  })

  it('reports its height when the toolbar resizes', async () => {
    let observed: (() => void) | undefined
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          observed = callback
        }
        observe(): void {
          // Not needed: the test calls the observer directly.
        }
      }
    )

    const { mocked } = await setup()
    $('.browser-shell').getBoundingClientRect = () => ({ height: 120.2 }) as DOMRect
    observed!()

    expect(mocked.setChromeHeight).toHaveBeenCalledWith(121)
    vi.unstubAllGlobals()
  })
})
