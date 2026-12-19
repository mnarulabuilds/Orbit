import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  isBookmark,
  isHistoryEntry,
  isRecord,
  isSitePermission,
  parseList,
  parseSettings,
  parseSettingsPatch
} from './validate'

describe('record guards', () => {
  it('accepts valid bookmarks and rejects bad ones', () => {
    const bookmark = { id: 'a', title: 'A', url: 'https://a.test/', favicon: null, createdAt: 1 }

    expect(isBookmark(bookmark)).toBe(true)
    expect(isBookmark({ ...bookmark, url: 'file:///etc/passwd' })).toBe(false)
    expect(isBookmark({ ...bookmark, id: '' })).toBe(false)
    expect(isBookmark({ ...bookmark, favicon: 3 })).toBe(false)
    expect(isBookmark({ ...bookmark, createdAt: -1 })).toBe(false)
    expect(isBookmark(null)).toBe(false)
  })

  it('accepts valid history entries only', () => {
    const entry = { id: 'h', title: '', url: 'http://a.test/', visitedAt: 5 }

    expect(isHistoryEntry(entry)).toBe(true)
    expect(isHistoryEntry({ ...entry, visitedAt: Number.NaN })).toBe(false)
    expect(isHistoryEntry({ ...entry, title: 1 })).toBe(false)
  })

  it('checks site permission decisions', () => {
    expect(
      isSitePermission({ origin: 'https://a.test', permission: 'geolocation', decision: 'allow' })
    ).toBe(true)
    expect(
      isSitePermission({ origin: 'https://a.test', permission: 'geolocation', decision: 'maybe' })
    ).toBe(false)
  })

  it('distinguishes records from arrays', () => {
    expect(isRecord({})).toBe(true)
    expect(isRecord([])).toBe(false)
  })

  it('drops invalid list items and non-arrays', () => {
    expect(parseList([1, 'x', { id: 'a' }], isRecord)).toEqual([{ id: 'a' }])
    expect(parseList({}, isRecord)).toEqual([])
  })
})

describe('settings', () => {
  it('fills in defaults for missing or invalid values', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ searchEngine: 'nope', restoreSession: 'yes' })).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ searchEngine: 'bing', restoreSession: false })).toEqual({
      searchEngine: 'bing',
      restoreSession: false,
      allowDevTools: false
    })
    expect(parseSettings({ allowDevTools: true })).toMatchObject({ allowDevTools: true })
  })

  it('validates patches strictly', () => {
    expect(parseSettingsPatch({ searchEngine: 'brave' })).toEqual({ searchEngine: 'brave' })
    expect(parseSettingsPatch({ restoreSession: false, extra: 1 })).toEqual({
      restoreSession: false
    })
    expect(parseSettingsPatch({ allowDevTools: true })).toEqual({ allowDevTools: true })
    expect(() => parseSettingsPatch('x')).toThrow()
    expect(() => parseSettingsPatch({ searchEngine: 'evil' })).toThrow('Unknown search engine.')
    expect(() => parseSettingsPatch({ restoreSession: 1 })).toThrow('Invalid restore setting.')
    expect(() => parseSettingsPatch({ allowDevTools: 'yes' })).toThrow(
      'Invalid developer tools setting.'
    )
  })
})
