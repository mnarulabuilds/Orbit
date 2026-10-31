import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

export type HistoryEntry = {
  id: string
  title: string
  url: string
  visitedAt: number
}

const HISTORY_FILE = () =>
  join(app.getPath('userData'), 'history.json')

async function readHistory(): Promise<HistoryEntry[]> {
  try {
    const contents = await readFile(HISTORY_FILE(), 'utf-8')
    const parsed: unknown = JSON.parse(contents)

    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed as HistoryEntry[]
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }

    throw error
  }
}

async function writeHistory(
  entries: HistoryEntry[]
): Promise<void> {
  const directory = app.getPath('userData')

  await mkdir(directory, { recursive: true })

  await writeFile(
    HISTORY_FILE(),
    JSON.stringify(entries, null, 2),
    'utf-8'
  )
}

export async function getHistory(): Promise<HistoryEntry[]> {
  const entries = await readHistory()

  return entries.sort((a, b) => b.visitedAt - a.visitedAt)
}

export async function addHistoryEntry(input: {
  title: string
  url: string
}): Promise<HistoryEntry | null> {
  let parsedUrl: URL

  try {
    parsedUrl = new URL(input.url)
  } catch {
    return null
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    return null
  }

  const entry: HistoryEntry = {
    id: randomUUID(),
    title: input.title.trim() || parsedUrl.hostname,
    url: parsedUrl.href,
    visitedAt: Date.now()
  }

  const entries = await readHistory()

  entries.push(entry)

  await writeHistory(entries)

  return entry
}

export async function removeHistoryEntry(
  id: string
): Promise<HistoryEntry[]> {
  const entries = await readHistory()
  const updated = entries.filter((entry) => entry.id !== id)

  await writeHistory(updated)

  return updated.sort((a, b) => b.visitedAt - a.visitedAt)
}

export async function clearHistory(): Promise<void> {
  await writeHistory([])
}