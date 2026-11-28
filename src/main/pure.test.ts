import { describe, expect, it } from 'vitest'
import { cleanUserAgent, nextZoomFactor, uniqueFileName, zoomPercent } from './browser-utils'
import {
  classifyPermission,
  describePermission,
  permissionKey,
  webOrigin
} from './permission-policy'
import { insertionIndex, moveTab, pinnedCount, setPinned } from './tab-order'

describe('cleanUserAgent', () => {
  it('removes Electron and app tokens', () => {
    const ua =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) orbit/1.0.0 Chrome/140.0.0.0 Electron/44.10.0 Safari/537.36'

    expect(cleanUserAgent(ua, 'orbit')).toBe(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
    )
  })

  it('escapes regex characters in the app name', () => {
    expect(cleanUserAgent('A Or.bit/1 B', 'Or.bit')).toBe('A B')
    expect(cleanUserAgent('A Orxbit/1 B', 'Or.bit')).toBe('A Orxbit/1 B')
  })
})

describe('zoom', () => {
  it('steps through Chromium zoom levels', () => {
    expect(nextZoomFactor(1, 1)).toBe(1.1)
    expect(nextZoomFactor(1, -1)).toBe(0.9)
    expect(nextZoomFactor(1.05, 1)).toBe(1.1)
    expect(nextZoomFactor(5, 1)).toBe(5)
    expect(nextZoomFactor(0.25, -1)).toBe(0.25)
  })

  it('reports whole percentages', () => {
    expect(zoomPercent(0.67)).toBe(67)
  })
})

describe('uniqueFileName', () => {
  it('strips unsafe characters and leading dots', () => {
    expect(uniqueFileName('../a:b*c?.txt', () => false)).toBe('_a_b_c_.txt')
    expect(uniqueFileName('...', () => false)).toBe('download')
    expect(uniqueFileName('bad\u0001name', () => false)).toBe('bad_name')
  })

  it('adds a counter when the name is taken', () => {
    const taken = new Set(['report.pdf', 'report (1).pdf'])
    expect(uniqueFileName('report.pdf', (name) => taken.has(name))).toBe('report (2).pdf')
    expect(uniqueFileName('README', (name) => name === 'README')).toBe('README (1)')
  })

  it('falls back to a timestamp after many collisions', () => {
    expect(uniqueFileName('a.txt', () => true)).toMatch(/^a \(\d+\)\.txt$/)
  })
})

describe('permission policy', () => {
  it('classifies permissions', () => {
    expect(classifyPermission('fullscreen')).toBe('allow')
    expect(classifyPermission('clipboard-sanitized-write')).toBe('allow')
    expect(classifyPermission('media')).toBe('prompt')
    expect(classifyPermission('notifications')).toBe('prompt')
    expect(classifyPermission('openExternal')).toBe('deny')
    expect(classifyPermission('toString')).toBe('deny')
  })

  it('keys media permissions by device type', () => {
    expect(permissionKey('media', ['video'])).toBe('media:video')
    expect(permissionKey('media', ['video', 'audio', 'audio'])).toBe('media:audio+video')
    expect(permissionKey('media', ['other'])).toBe('media')
    expect(permissionKey('geolocation', ['video'])).toBe('geolocation')
  })

  it('describes permissions for the prompt', () => {
    expect(describePermission('media:video')).toBe('use your camera')
    expect(describePermission('media:audio')).toBe('use your microphone')
    expect(describePermission('media:audio+video')).toBe('use your camera and microphone')
    expect(describePermission('media')).toBe('use your camera and microphone')
    expect(describePermission('geolocation')).toBe('know your location')
    expect(describePermission('weird')).toBe('use "weird"')
  })

  it('extracts web origins only', () => {
    expect(webOrigin('https://a.test/path')).toBe('https://a.test')
    expect(webOrigin('file:///x')).toBeNull()
    expect(webOrigin('nonsense')).toBeNull()
    expect(webOrigin(undefined)).toBeNull()
  })
})

describe('tab order', () => {
  const tabs = (): { id: string; isPinned: boolean }[] => [
    { id: 'p1', isPinned: true },
    { id: 'p2', isPinned: true },
    { id: 'a', isPinned: false },
    { id: 'b', isPinned: false },
    { id: 'c', isPinned: false }
  ]
  const ids = (list: { id: string }[]): string[] => list.map((tab) => tab.id)

  it('counts pinned tabs', () => {
    expect(pinnedCount(tabs())).toBe(2)
  })

  it('keeps new tabs within their group', () => {
    expect(insertionIndex(tabs(), false)).toBe(5)
    expect(insertionIndex(tabs(), false, 0)).toBe(2)
    expect(insertionIndex(tabs(), false, 3)).toBe(3)
    expect(insertionIndex(tabs(), true)).toBe(2)
    expect(insertionIndex(tabs(), true, 9)).toBe(2)
  })

  it('moves tabs without crossing the pinned boundary', () => {
    expect(ids(moveTab(tabs(), 'c', 2))).toEqual(['p1', 'p2', 'c', 'a', 'b'])
    expect(ids(moveTab(tabs(), 'c', 0))).toEqual(['p1', 'p2', 'c', 'a', 'b'])
    expect(ids(moveTab(tabs(), 'a', 99))).toEqual(['p1', 'p2', 'b', 'c', 'a'])
    expect(ids(moveTab(tabs(), 'p1', 4))).toEqual(['p2', 'p1', 'a', 'b', 'c'])
    expect(ids(moveTab(tabs(), 'missing', 0))).toEqual(ids(tabs()))
    expect(ids(moveTab(tabs(), 'a', Number.NaN))).toEqual(ids(tabs()))
  })

  it('pins and unpins at the group edge', () => {
    const list = tabs()
    const pinned = setPinned(list, 'c', true)

    expect(ids(pinned)).toEqual(['p1', 'p2', 'c', 'a', 'b'])
    expect(pinned[2].isPinned).toBe(true)
    expect(ids(setPinned(tabs(), 'p1', false))).toEqual(['p2', 'p1', 'a', 'b', 'c'])
    expect(ids(setPinned(tabs(), 'a', false))).toEqual(ids(tabs()))
  })
})
