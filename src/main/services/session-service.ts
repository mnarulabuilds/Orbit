import { app } from 'electron'
import { join } from 'node:path'
import { JsonStore } from './json-store'
import { isAllowedWebURL } from '../../shared/address'
import { isRecord } from '../../shared/validate'

export type SavedTab = { url: string; isPinned: boolean }
export type SavedWindow = { tabs: SavedTab[]; activeIndex: number }
export type SavedSession = { windows: SavedWindow[] }

const MAX_WINDOWS = 20
const MAX_TABS_PER_WINDOW = 200
const SAVE_DELAY_MS = 1000

function parseTab(raw: unknown): SavedTab | null {
  if (!isRecord(raw) || typeof raw.url !== 'string' || !isAllowedWebURL(raw.url)) return null
  return { url: raw.url, isPinned: raw.isPinned === true }
}

function parseWindow(raw: unknown): SavedWindow | null {
  if (!isRecord(raw) || !Array.isArray(raw.tabs)) return null

  const tabs = raw.tabs
    .map(parseTab)
    .filter((tab): tab is SavedTab => tab !== null)
    .slice(0, MAX_TABS_PER_WINDOW)

  if (tabs.length === 0) return null

  const activeIndex =
    typeof raw.activeIndex === 'number' && Number.isInteger(raw.activeIndex)
      ? Math.min(Math.max(raw.activeIndex, 0), tabs.length - 1)
      : 0

  return { tabs, activeIndex }
}

export function parseSession(raw: unknown): SavedSession {
  if (!isRecord(raw) || !Array.isArray(raw.windows)) return { windows: [] }

  return {
    windows: raw.windows
      .map(parseWindow)
      .filter((window): window is SavedWindow => window !== null)
      .slice(0, MAX_WINDOWS)
  }
}

export const sessionStore = new JsonStore<SavedSession>({
  path: () => join(app.getPath('userData'), 'session.json'),
  parse: parseSession,
  fallback: () => ({ windows: [] })
})

let pending: SavedSession | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let finalSaveDone = false

/** Clears module state between tests. */
export function resetSessionSaver(): void {
  if (timer) clearTimeout(timer)
  timer = null
  pending = null
  finalSaveDone = false
}

export function loadSession(): Promise<SavedSession> {
  return sessionStore.read()
}

/** Saves the open windows shortly after they change, batching rapid updates. */
export function scheduleSessionSave(session: SavedSession): void {
  pending = parseSession(session)

  if (timer) return

  timer = setTimeout(() => {
    timer = null
    const next = pending

    pending = null

    if (next) {
      // Once the final synchronous save has run, a late async save must not
      // replace it with an older snapshot.
      void sessionStore
        .update((current) => (finalSaveDone ? current : next))
        .catch((error: unknown) => {
          console.error('Failed to save session:', error)
        })
    }
  }, SAVE_DELAY_MS)
}

/** Saves immediately and synchronously; used while quitting. */
export function saveSessionNow(session: SavedSession): void {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }

  pending = null
  finalSaveDone = true

  try {
    sessionStore.writeSync(parseSession(session))
  } catch (error) {
    console.error('Failed to save session:', error)
  }
}
