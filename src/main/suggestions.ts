import { SEARCH_ENGINES, normalizeAddress } from '../shared/address'
import type { Bookmark, SearchEngineId, Suggestion } from '../shared/types'
import type { HistoryMatch } from './services/history-service'

export const MAX_SUGGESTIONS = 8

type Sources = {
  engine: SearchEngineId
  bookmarks: () => Promise<Bookmark[]>
  searchHistory: (query: string, limit: number) => Promise<HistoryMatch[]>
}

/**
 * Address bar suggestions: what Enter would do first (open the address or
 * search for the text), then matching bookmarks, then frequently and
 * recently visited pages.
 */
export async function buildSuggestions(text: string, sources: Sources): Promise<Suggestion[]> {
  const query = text.trim()

  if (!query) return []

  const engine = SEARCH_ENGINES[sources.engine]
  const searchURL = engine.searchURL(query)
  const target = normalizeAddress(query, sources.engine)
  const needle = query.toLowerCase()

  const primary: Suggestion[] =
    target === searchURL
      ? [{ kind: 'search', title: query, url: searchURL }]
      : [
          { kind: 'url', title: target, url: target },
          { kind: 'search', title: query, url: searchURL }
        ]

  const [bookmarks, history] = await Promise.all([
    sources.bookmarks(),
    sources.searchHistory(query, MAX_SUGGESTIONS)
  ])

  const bookmarkMatches: Suggestion[] = bookmarks
    .filter((bookmark) => `${bookmark.title} ${bookmark.url}`.toLowerCase().includes(needle))
    .slice(0, 3)
    .map((bookmark) => ({ kind: 'bookmark', title: bookmark.title, url: bookmark.url }))

  const historyMatches: Suggestion[] = history.map((match) => ({
    kind: 'history',
    title: match.title,
    url: match.url
  }))

  const seen = new Set<string>()
  const results: Suggestion[] = []

  for (const suggestion of [...primary, ...bookmarkMatches, ...historyMatches]) {
    if (seen.has(suggestion.url)) continue

    seen.add(suggestion.url)
    results.push(suggestion)

    if (results.length === MAX_SUGGESTIONS) break
  }

  return results
}
