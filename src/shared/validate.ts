import { DEFAULT_SEARCH_ENGINE, isAllowedWebURL, isSearchEngineId } from './address'
import type { Bookmark, HistoryEntry, Settings, SitePermission } from './types'

/**
 * Validators for data read from disk or received over IPC. Invalid records are
 * dropped instead of trusted, so a hand-edited or partially corrupted file
 * cannot crash the UI.
 */

type UnknownRecord = Record<string, unknown>

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function isBookmark(value: unknown): value is Bookmark {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    typeof value.title === 'string' &&
    typeof value.url === 'string' &&
    isAllowedWebURL(value.url) &&
    (value.favicon === null || typeof value.favicon === 'string') &&
    isTimestamp(value.createdAt)
  )
}

export function isHistoryEntry(value: unknown): value is HistoryEntry {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    typeof value.title === 'string' &&
    typeof value.url === 'string' &&
    isAllowedWebURL(value.url) &&
    isTimestamp(value.visitedAt)
  )
}

export function isSitePermission(value: unknown): value is SitePermission {
  return (
    isRecord(value) &&
    isNonEmptyString(value.origin) &&
    isNonEmptyString(value.permission) &&
    (value.decision === 'allow' || value.decision === 'deny')
  )
}

export function parseList<T>(raw: unknown, guard: (value: unknown) => value is T): T[] {
  return Array.isArray(raw) ? raw.filter(guard) : []
}

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: DEFAULT_SEARCH_ENGINE,
  restoreSession: true,
  allowDevTools: false
}

export function parseSettings(raw: unknown): Settings {
  const value = isRecord(raw) ? raw : {}

  return {
    searchEngine: isSearchEngineId(value.searchEngine)
      ? value.searchEngine
      : DEFAULT_SETTINGS.searchEngine,
    restoreSession:
      typeof value.restoreSession === 'boolean'
        ? value.restoreSession
        : DEFAULT_SETTINGS.restoreSession,
    allowDevTools:
      typeof value.allowDevTools === 'boolean'
        ? value.allowDevTools
        : DEFAULT_SETTINGS.allowDevTools
  }
}

/** Validates a partial settings update received over IPC. */
export function parseSettingsPatch(raw: unknown): Partial<Settings> {
  if (!isRecord(raw)) throw new Error('Invalid settings update.')

  const patch: Partial<Settings> = {}

  if ('searchEngine' in raw) {
    if (!isSearchEngineId(raw.searchEngine)) throw new Error('Unknown search engine.')
    patch.searchEngine = raw.searchEngine
  }

  if ('restoreSession' in raw) {
    if (typeof raw.restoreSession !== 'boolean') throw new Error('Invalid restore setting.')
    patch.restoreSession = raw.restoreSession
  }

  if ('allowDevTools' in raw) {
    if (typeof raw.allowDevTools !== 'boolean') throw new Error('Invalid developer tools setting.')
    patch.allowDevTools = raw.allowDevTools
  }

  return patch
}
