// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Bookmark, BrowserState, TabInfo } from '../../preload/types'

let stateListener: ((state: BrowserState) => void) | undefined
let focusAddressListener: (() => void) | undefined

const savedBookmark: Bookmark = {
  id: 'bookmark-1',
  title: 'Example',
  url: 'https://example.com/',
  favicon: 'https://example.com/favicon.ico',
  createdAt: 1
}

const addBookmark = vi.fn(async () => [savedBookmark])
const removeBookmark = vi.fn(async () => [])
const browser: Window['browser'] = {
  navigate: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  reload: vi.fn(),
  newTab: vi.fn(),
  closeTab: vi.fn(),
  switchTab: vi.fn(),
  requestState: vi.fn(),
  onState: (callback) => {
    stateListener = callback
    return () => undefined
  },
  onFocusAddress: (callback) => {
    focusAddressListener = callback
    return () => undefined
  },
  getBookmarks: vi.fn(async () => []),
  addBookmark,
  removeBookmark,
  toggleBookmarksSidebar: vi.fn(),
  onBookmarksSidebarState: vi.fn(() => () => undefined),
  getHistory: vi.fn(async () => []),
  removeHistoryEntry: vi.fn(async () => []),
  clearHistory: vi.fn(async () => undefined),
  toggleHistorySidebar: vi.fn()
}

beforeAll(async () => {
  document.body.innerHTML = `
    <div id="tabs"></div>
    <button id="new-tab"></button>
    <form id="address-form"><input id="address"></form>
    <button id="back"></button>
    <button id="forward"></button>
    <button id="reload"></button>
    <span id="loading"></span>
    <button id="bookmark-toggle"></button>
    <button id="bookmarks-toggle"></button>
    <section id="bookmarks-panel" hidden>
      <div id="bookmarks-list"></div>
      <span id="bookmarks-count"></span>
      <p id="bookmarks-empty"></p>
    </section>
    <button id="history-button"></button>
  `
  Object.defineProperty(window, 'browser', { configurable: true, value: browser })
  Object.defineProperty(navigator, 'platform', {
    configurable: true,
    value: 'Win32'
  })
  await import('./renderer')
  window.dispatchEvent(new Event('DOMContentLoaded'))
  await Promise.resolve()
})

describe('browser toolbar', () => {
  it('updates browser state and handles navigation, tabs, bookmarks, and shortcuts', async () => {
    const address = document.querySelector<HTMLInputElement>('#address')!
    const bookmarkPanel = document.querySelector<HTMLElement>('#bookmarks-panel')!
    const bookmarkToggle = document.querySelector<HTMLButtonElement>('#bookmark-toggle')!

    expect(browser.requestState).toHaveBeenCalledOnce()

    const activeTab: TabInfo = {
      id: 'tab-1',
      title: 'Example',
      url: 'https://example.com/',
      favicon: 'https://example.com/favicon.ico',
      isLoading: true,
      isActive: true
    }

    stateListener?.({
      activeTabId: activeTab.id,
      url: activeTab.url,
      title: activeTab.title,
      canGoBack: true,
      canGoForward: true,
      isLoading: true,
      tabs: [activeTab]
    })

    expect(address.value).toBe(activeTab.url)
    expect(document.title).toBe('Example — Orbit')
    expect(document.querySelector<HTMLSpanElement>('#loading')?.hidden).toBe(false)
    expect(document.querySelector<HTMLButtonElement>('#back')?.disabled).toBe(false)
    expect(document.querySelector<HTMLButtonElement>('#forward')?.disabled).toBe(false)
    expect(document.querySelector('.tab-loading')).not.toBeNull()

    document.querySelector<HTMLButtonElement>('#back')!.click()
    document.querySelector<HTMLButtonElement>('#forward')!.click()
    document.querySelector<HTMLButtonElement>('#reload')!.click()
    document.querySelector<HTMLButtonElement>('#new-tab')!.click()
    expect(browser.back).toHaveBeenCalledOnce()
    expect(browser.forward).toHaveBeenCalledOnce()
    expect(browser.reload).toHaveBeenCalledOnce()
    expect(browser.newTab).toHaveBeenCalledOnce()

    address.value = 'search terms'
    document
      .querySelector<HTMLFormElement>('#address-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(browser.navigate).toHaveBeenCalledWith('search terms')

    bookmarkToggle.click()
    await Promise.resolve()
    expect(addBookmark).toHaveBeenCalledWith({
      title: 'Example',
      url: activeTab.url,
      favicon: activeTab.favicon
    })
    expect(bookmarkToggle.getAttribute('aria-pressed')).toBe('true')

    bookmarkToggle.click()
    await Promise.resolve()
    expect(removeBookmark).toHaveBeenCalledWith(savedBookmark.id)

    bookmarkToggle.click()
    await Promise.resolve()
    bookmarkPanel.hidden = false
    document.querySelector<HTMLButtonElement>('.bookmark-open')!.click()
    expect(browser.navigate).toHaveBeenLastCalledWith(savedBookmark.url)
    expect(bookmarkPanel.hidden).toBe(true)

    document.querySelector<HTMLImageElement>('.bookmark-favicon')!.dispatchEvent(new Event('error'))
    expect(document.querySelector('.bookmark-favicon')).toBeNull()

    document.querySelector<HTMLButtonElement>('#bookmarks-toggle')!.click()
    document.querySelector<HTMLButtonElement>('#history-button')!.click()
    expect(browser.toggleBookmarksSidebar).toHaveBeenCalledOnce()
    expect(browser.toggleHistorySidebar).toHaveBeenCalledOnce()

    const inactiveTab: TabInfo = {
      id: 'tab-2',
      title: 'Second',
      url: 'https://second.example/',
      favicon: null,
      isLoading: false,
      isActive: false
    }
    stateListener?.({
      activeTabId: activeTab.id,
      url: activeTab.url,
      title: activeTab.title,
      canGoBack: false,
      canGoForward: true,
      isLoading: false,
      tabs: [activeTab, inactiveTab]
    })

    const tabButtons = document.querySelectorAll<HTMLButtonElement>('.tab-title')
    tabButtons[1].click()
    expect(browser.switchTab).toHaveBeenCalledWith(inactiveTab.id)
    document
      .querySelectorAll('.tab')[1]
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(browser.switchTab).toHaveBeenCalledTimes(2)
    document.querySelectorAll<HTMLButtonElement>('.tab-close')[1].click()
    expect(browser.closeTab).toHaveBeenCalledWith(inactiveTab.id)

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, cancelable: true })
    )
    expect(document.activeElement).toBe(address)
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 't', ctrlKey: true, cancelable: true })
    )
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, cancelable: true })
    )
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, cancelable: true })
    )
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, cancelable: true })
    )
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, cancelable: true })
    )
    expect(browser.newTab).toHaveBeenCalledTimes(2)
    expect(browser.closeTab).toHaveBeenCalledWith(activeTab.id)
    expect(browser.reload).toHaveBeenCalledTimes(2)
    expect(browser.back).toHaveBeenCalledTimes(2)
    expect(browser.forward).toHaveBeenCalledTimes(2)

    focusAddressListener?.()
    expect(document.activeElement).toBe(address)
    address.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.activeElement).not.toBe(address)

    document.body.click()
    expect(bookmarkPanel.hidden).toBe(true)
  })
})
