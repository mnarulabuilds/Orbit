import { app } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { JsonStore } from './json-store'
import { isAllowedWebURL } from '../../shared/address'
import { isHistoryEntry, parseList } from '../../shared/validate'
import type { HistoryEntry } from '../../shared/types'

/** Oldest visits are dropped beyond this many entries. */
export const MAX_HISTORY_ENTRIES = 5000

/** A repeat visit to the same page within this window updates the last entry. */
export const REVISIT_WINDOW_MS = 60_000

const MAX_TITLE_LENGTH = 500

type Listener = () => void

// Entries are kept in visit order (oldest first) on disk.
export const historyStore = new JsonStore<HistoryEntry[]>({
  path: () => join(app.getPath('userData'), 'history.json'),
  parse: (raw) => parseList(raw, isHistoryEntry).sort((a, b) => a.visitedAt - b.visitedAt),
  fallback: () => []
})

const listeners = new Set<Listener>()

export function onHistoryChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notify(): void {
  for (const listener of listeners) listener()
}

function newestFirst(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].reverse()
}

function cleanTitle(title: string, url: URL): string {
  return title.trim().slice(0, MAX_TITLE_LENGTH) || url.hostname
}

export async function getHistory(): Promise<HistoryEntry[]> {
  return newestFirst(await historyStore.read())
}

/**
 * Records a visit. Reloads and quick repeat visits of the page visited last
 * update that entry rather than adding duplicates.
 */
export async function addHistoryEntry(input: {
  title: string
  url: string
}): Promise<HistoryEntry | null> {
  if (!isAllowedWebURL(input.url)) return null

  const url = new URL(input.url)
  const now = Date.now()
  let saved: HistoryEntry | null = null

  await historyStore.update((entries) => {
    const last = entries.at(-1)

    if (last && last.url === url.href && now - last.visitedAt < REVISIT_WINDOW_MS) {
      saved = {
        ...last,
        title: input.title.trim() ? cleanTitle(input.title, url) : last.title,
        visitedAt: now
      }
      return [...entries.slice(0, -1), saved]
    }

    saved = { id: randomUUID(), title: cleanTitle(input.title, url), url: url.href, visitedAt: now }

    const next = [...entries, saved]
    return next.length > MAX_HISTORY_ENTRIES ? next.slice(-MAX_HISTORY_ENTRIES) : next
  })

  notify()
  return saved
}

/** Fills in a page title that arrived after the visit was recorded. */
export async function updateHistoryTitle(id: string, title: string): Promise<void> {
  const trimmed = title.trim()

  if (!trimmed) return

  let changed = false

  await historyStore.update((entries) => {
    const index = entries.findIndex((entry) => entry.id === id)

    if (index === -1 || entries[index].title === trimmed) return entries

    changed = true
    const next = [...entries]
    next[index] = { ...entries[index], title: trimmed.slice(0, MAX_TITLE_LENGTH) }
    return next
  })

  if (changed) notify()
}

export async function removeHistoryEntry(id: string): Promise<HistoryEntry[]> {
  let changed = false

  const updated = await historyStore.update((entries) => {
    const remaining = entries.filter((entry) => entry.id !== id)
    changed = remaining.length !== entries.length
    return changed ? remaining : entries
  })

  if (changed) notify()

  return newestFirst(updated)
}

export async function clearHistory(): Promise<void> {
  await historyStore.update(() => [])
  notify()
}

export type HistoryMatch = { url: string; title: string; score: number }

/**
 * Pages matching the query, grouped by URL and ranked by how often and how
 * recently they were visited. Used for address bar suggestions.
 */
export async function searchHistory(query: string, limit = 5): Promise<HistoryMatch[]> {
  const needle = query.trim().toLowerCase()

  if (!needle) return []

  const now = Date.now()
  const byURL = new Map<string, HistoryMatch>()

  for (const entry of await historyStore.read()) {
    const haystack = `${entry.title} ${entry.url}`.toLowerCase()

    if (!haystack.includes(needle)) continue

    const ageDays = (now - entry.visitedAt) / 86_400_000
    const recency = 1 / (1 + Math.max(0, ageDays))
    const host = new URL(entry.url).host.toLowerCase().replace(/^www\./, '')
    const urlBonus = host.startsWith(needle) ? 2 : 0
    const existing = byURL.get(entry.url)

    if (existing) {
      existing.score += recency
      existing.title = entry.title
    } else {
      byURL.set(entry.url, { url: entry.url, title: entry.title, score: recency + urlBonus })
    }
  }

  return [...byURL.values()].sort((a, b) => b.score - a.score).slice(0, limit)
}
