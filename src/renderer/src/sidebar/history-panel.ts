import type { HistoryEntry } from '../../../shared/types'
import { button, el, siteIcon } from '../lib/dom'
import { dayLabel, formatTime, pluralize } from '../lib/format'
import { openFromSidebar, type Panel, type PanelContext } from './panel'

const RELOAD_DELAY_MS = 300
const CONFIRM_TIMEOUT_MS = 4000
/** Rendering is capped so a long history stays responsive; search finds the rest. */
const MAX_RENDERED = 500

export function createHistoryPanel({ api, setSubtitle }: PanelContext): Panel {
  let entries: HistoryEntry[] = []
  let visible = false
  let reloadTimer: ReturnType<typeof setTimeout> | null = null
  let confirmTimer: ReturnType<typeof setTimeout> | null = null

  const search = el('input', {
    className: 'panel-search',
    attrs: {
      type: 'search',
      placeholder: 'Search history…',
      'aria-label': 'Search browsing history'
    }
  })
  const count = el('span', { className: 'panel-count' })
  const clear = button('Clear history', () => void clearHistory(), {
    className: 'text-button danger'
  })
  const actions = el('div', { className: 'panel-actions' }, [count, clear])
  const list = el('div', { className: 'item-list' })
  const empty = el('p', { className: 'empty' })
  const element = el('section', { className: 'panel-section' }, [search, actions, list, empty])

  function resetClearButton(): void {
    if (confirmTimer) clearTimeout(confirmTimer)
    confirmTimer = null
    clear.textContent = 'Clear history'
    clear.classList.remove('confirming')
  }

  async function clearHistory(): Promise<void> {
    if (entries.length === 0) return

    // Two-step confirmation instead of a blocking dialog.
    if (!confirmTimer) {
      clear.textContent = 'Click again to clear all'
      clear.classList.add('confirming')
      confirmTimer = setTimeout(resetClearButton, CONFIRM_TIMEOUT_MS)
      return
    }

    resetClearButton()

    try {
      await api.clearHistory()
      entries = []
      render()
    } catch (error) {
      console.error('Failed to clear history:', error)
    }
  }

  function renderEntry(entry: HistoryEntry): HTMLElement {
    const open = el(
      'button',
      { className: 'item-open', title: entry.url, attrs: { type: 'button' } },
      [
        siteIcon(null, 'item-icon'),
        el('span', { className: 'item-details' }, [
          el('span', { className: 'item-title', text: entry.title || entry.url }),
          el('span', { className: 'item-url', text: entry.url })
        ]),
        el('time', { className: 'item-time', text: formatTime(entry.visitedAt) })
      ]
    )

    open.addEventListener('click', (event) => openFromSidebar(api, entry.url, event))
    open.addEventListener('auxclick', (event) => {
      if (event.button === 1) openFromSidebar(api, entry.url, event)
    })

    const remove = button(
      '×',
      () => {
        void api
          .removeHistoryEntry(entry.id)
          .then((next) => {
            entries = next
            render()
          })
          .catch((error: unknown) => console.error('Failed to remove history entry:', error))
      },
      {
        className: 'item-remove',
        title: 'Remove from history',
        attrs: { 'aria-label': `Remove history entry for ${entry.title || entry.url}` }
      }
    )

    return el('div', { className: 'item' }, [open, remove])
  }

  function render(): void {
    const query = search.value.trim().toLowerCase()
    const matches = entries.filter((entry) =>
      `${entry.title} ${entry.url}`.toLowerCase().includes(query)
    )

    setSubtitle('Pages you visited')
    count.textContent = pluralize(matches.length, 'visit')
    clear.disabled = entries.length === 0
    empty.hidden = matches.length > 0
    empty.textContent = entries.length
      ? 'No matching history.'
      : 'Pages you visit will appear here.'

    const children: HTMLElement[] = []
    let currentDay = ''

    for (const entry of matches.slice(0, MAX_RENDERED)) {
      const label = dayLabel(entry.visitedAt)

      if (label !== currentDay) {
        currentDay = label
        children.push(el('h2', { className: 'group-heading', text: label }))
      }

      children.push(renderEntry(entry))
    }

    list.replaceChildren(...children)
  }

  async function load(): Promise<void> {
    try {
      entries = await api.getHistory()
      render()
    } catch (error) {
      console.error('Failed to load history:', error)
    }
  }

  search.addEventListener('input', render)

  api.on('history:changed', () => {
    if (!visible || reloadTimer) return

    reloadTimer = setTimeout(() => {
      reloadTimer = null
      if (visible) void load()
    }, RELOAD_DELAY_MS)
  })

  return {
    title: 'History',
    element,
    show: () => {
      visible = true
      void load()
    },
    hide: () => {
      visible = false
      resetClearButton()
    }
  }
}
