import './history.css'
import type { HistoryEntry } from '../../preload/types'

const historyList = document.querySelector<HTMLDivElement>('#history-list')!
const historyEmpty = document.querySelector<HTMLParagraphElement>('#history-empty')!
const historySearch = document.querySelector<HTMLInputElement>('#history-search')!
const historyCount = document.querySelector<HTMLSpanElement>('#history-count')!
const clearHistoryButton = document.querySelector<HTMLButtonElement>('#clear-history')!
const closeHistoryButton = document.querySelector<HTMLButtonElement>('#close-history')!

let allEntries: HistoryEntry[] = []

function formatVisitTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  })
}

async function loadHistory(): Promise<void> {
  allEntries = await window.browser.getHistory()
  renderHistory()
}

function renderHistory(): void {
  const query = historySearch.value.trim().toLowerCase()

  const filteredEntries = allEntries.filter((entry) =>
    `${entry.title} ${entry.url}`.toLowerCase().includes(query)
  )

  historyList.replaceChildren()
  historyEmpty.hidden = filteredEntries.length > 0

  historyCount.textContent =
    `${filteredEntries.length} ${filteredEntries.length === 1 ? 'visit' : 'visits'}`

  for (const entry of filteredEntries) {
    const item = document.createElement('article')
    item.className = 'history-item'

    const openButton = document.createElement('button')
    openButton.className = 'history-open'
    openButton.type = 'button'
    openButton.title = entry.url

    const details = document.createElement('div')
    details.className = 'history-details'

    const title = document.createElement('div')
    title.className = 'history-title'
    title.textContent = entry.title || entry.url

    const url = document.createElement('div')
    url.className = 'history-url'
    url.textContent = entry.url

    const time = document.createElement('div')
    time.className = 'history-time'
    time.textContent = formatVisitTime(entry.visitedAt)

    details.append(title, url, time)
    openButton.append(details)

    openButton.addEventListener('click', () => {
      window.browser.navigate(entry.url)
    })

    const removeButton = document.createElement('button')
    removeButton.className = 'history-remove'
    removeButton.type = 'button'
    removeButton.textContent = '×'
    removeButton.title = 'Remove this visit'
    removeButton.setAttribute(
      'aria-label',
      `Remove history entry for ${entry.title}`
    )

    removeButton.addEventListener('click', async () => {
      allEntries = await window.browser.removeHistoryEntry(entry.id)
      renderHistory()
    })

    item.append(openButton, removeButton)
    historyList.append(item)
  }
}

historySearch.addEventListener('input', renderHistory)

clearHistoryButton.addEventListener('click', async () => {
  if (allEntries.length === 0) return

  const confirmed = window.confirm(
    'Are you sure you want to clear your entire browsing history?'
  )

  if (!confirmed) return

  await window.browser.clearHistory()
  allEntries = []
  renderHistory()
})

closeHistoryButton.addEventListener('click', () => {
  window.browser.toggleHistorySidebar()
})

window.addEventListener('DOMContentLoaded', () => {
  void loadHistory()
})