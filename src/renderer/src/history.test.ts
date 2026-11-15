// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { HistoryEntry } from '../../preload/types'

const history: HistoryEntry[] = [
  {
    id: 'one',
    title: 'Example page',
    url: 'https://example.com/page',
    visitedAt: 1
  },
  {
    id: 'two',
    title: 'Other page',
    url: 'https://other.example/path',
    visitedAt: 2
  }
]

const browser = {
  getHistory: vi.fn(async () => history),
  navigate: vi.fn(),
  removeHistoryEntry: vi.fn(async (id: string) => history.filter((entry) => entry.id !== id)),
  clearHistory: vi.fn(async () => undefined),
  toggleHistorySidebar: vi.fn()
}

beforeAll(async () => {
  document.body.innerHTML = `
    <div id="history-list"></div>
    <p id="history-empty" hidden></p>
    <input id="history-search">
    <span id="history-count"></span>
    <button id="clear-history"></button>
    <button id="close-history"></button>
  `
  Object.defineProperty(window, 'browser', { configurable: true, value: browser })
  window.confirm = vi.fn(() => true)
  await import('./history')
  window.dispatchEvent(new Event('DOMContentLoaded'))
  await Promise.resolve()
})

describe('history page', () => {
  it('does not clear history when the user cancels confirmation', async () => {
    window.confirm = vi.fn(() => false)
    document.querySelector<HTMLButtonElement>('#clear-history')!.click()
    await Promise.resolve()

    expect(browser.clearHistory).not.toHaveBeenCalled()
  })

  it('loads, filters, opens, removes, clears, and closes history', async () => {
    window.confirm = vi.fn(() => true)
    const list = document.querySelector<HTMLDivElement>('#history-list')!
    const search = document.querySelector<HTMLInputElement>('#history-search')!
    const count = document.querySelector<HTMLSpanElement>('#history-count')!
    const empty = document.querySelector<HTMLParagraphElement>('#history-empty')!

    expect(browser.getHistory).toHaveBeenCalledOnce()
    expect(list.querySelectorAll('.history-item')).toHaveLength(2)
    expect(count.textContent).toBe('2 visits')
    expect(empty.hidden).toBe(true)

    search.value = 'OTHER.EXAMPLE'
    search.dispatchEvent(new Event('input'))
    expect(list.querySelectorAll('.history-item')).toHaveLength(1)
    expect(count.textContent).toBe('1 visit')

    search.value = 'not found'
    search.dispatchEvent(new Event('input'))
    expect(empty.hidden).toBe(false)

    search.value = ''
    search.dispatchEvent(new Event('input'))
    list.querySelector<HTMLButtonElement>('.history-open')!.click()
    expect(browser.navigate).toHaveBeenCalledWith(history[0].url)

    list.querySelector<HTMLButtonElement>('.history-remove')!.click()
    await Promise.resolve()
    expect(browser.removeHistoryEntry).toHaveBeenCalledWith('one')

    document.querySelector<HTMLButtonElement>('#clear-history')!.click()
    await Promise.resolve()
    expect(window.confirm).toHaveBeenCalledOnce()
    expect(browser.clearHistory).toHaveBeenCalledOnce()

    document.querySelector<HTMLButtonElement>('#close-history')!.click()
    expect(browser.toggleHistorySidebar).toHaveBeenCalledOnce()
  })
})
