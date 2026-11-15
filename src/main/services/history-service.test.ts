import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({ path: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: () => storage.path
  }
}))

import { addHistoryEntry, clearHistory, getHistory, removeHistoryEntry } from './history-service'

const historyFile = (): string => join(storage.path, 'history.json')

describe('history service', () => {
  beforeEach(async () => {
    storage.path = await mkdtemp(join(tmpdir(), 'orbit-history-'))
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(storage.path, { recursive: true, force: true })
    storage.path = ''
  })

  it('stores valid visits with a hostname fallback title', async () => {
    const entry = await addHistoryEntry({
      title: '  ',
      url: 'https://example.com/page'
    })

    expect(entry).toMatchObject({
      title: 'example.com',
      url: 'https://example.com/page'
    })
    expect(entry?.id).toBeTruthy()
    expect(entry?.visitedAt).toEqual(expect.any(Number))
    await expect(getHistory()).resolves.toEqual([entry])
  })

  it('rejects malformed and non-HTTP URLs', async () => {
    await expect(addHistoryEntry({ title: 'Bad', url: 'not a URL' })).resolves.toBeNull()
    await expect(
      addHistoryEntry({ title: 'File', url: 'file:///private/secret' })
    ).resolves.toBeNull()
    await expect(getHistory()).resolves.toEqual([])
  })

  it('returns visits newest first and supports remove and clear', async () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(100).mockReturnValueOnce(200)
    const older = await addHistoryEntry({
      title: 'Older',
      url: 'https://example.com/older'
    })
    const newer = await addHistoryEntry({
      title: 'Newer',
      url: 'https://example.com/newer'
    })

    await expect(getHistory()).resolves.toEqual([newer, older])
    await expect(removeHistoryEntry(newer!.id)).resolves.toEqual([older])
    await clearHistory()
    await expect(getHistory()).resolves.toEqual([])
  })

  it('returns an empty list for non-list storage and surfaces malformed JSON', async () => {
    await writeFile(historyFile(), JSON.stringify({ invalid: true }))
    await expect(getHistory()).resolves.toEqual([])

    await writeFile(historyFile(), '{invalid')
    await expect(getHistory()).rejects.toThrow(SyntaxError)
  })
})
