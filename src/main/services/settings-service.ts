import { app } from 'electron'
import { join } from 'node:path'
import { JsonStore } from './json-store'
import { DEFAULT_SETTINGS, isSitePermission, parseList, parseSettings } from '../../shared/validate'
import type { PermissionDecision, Settings, SitePermission } from '../../shared/types'

type Listener = (settings: Settings) => void

export const settingsStore = new JsonStore<Settings>({
  path: () => join(app.getPath('userData'), 'settings.json'),
  parse: parseSettings,
  fallback: () => ({ ...DEFAULT_SETTINGS })
})

export const sitePermissionStore = new JsonStore<SitePermission[]>({
  path: () => join(app.getPath('userData'), 'site-permissions.json'),
  parse: (raw) => parseList(raw, isSitePermission),
  fallback: () => []
})

const listeners = new Set<Listener>()

/** Last value read, so hot paths (new tabs, navigation) don't need to await. */
let current: Settings = { ...DEFAULT_SETTINGS }

export function onSettingsChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function currentSettings(): Settings {
  return current
}

export async function loadSettings(): Promise<Settings> {
  current = { ...(await settingsStore.read()) }
  return current
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = await settingsStore.update((existing) => ({ ...existing, ...patch }))

  current = { ...next }

  for (const listener of listeners) listener(current)

  return current
}

export async function getSitePermissions(): Promise<SitePermission[]> {
  return [...(await sitePermissionStore.read())]
}

export async function findSitePermission(
  origin: string,
  permission: string
): Promise<PermissionDecision | null> {
  const entries = await sitePermissionStore.read()
  return (
    entries.find((entry) => entry.origin === origin && entry.permission === permission)?.decision ??
    null
  )
}

export async function setSitePermission(
  origin: string,
  permission: string,
  decision: PermissionDecision
): Promise<void> {
  await sitePermissionStore.update((entries) => [
    ...entries.filter((entry) => !(entry.origin === origin && entry.permission === permission)),
    { origin, permission, decision }
  ])
}

export async function removeSitePermission(
  origin: string,
  permission: string
): Promise<SitePermission[]> {
  return [
    ...(await sitePermissionStore.update((entries) => {
      const remaining = entries.filter(
        (entry) => !(entry.origin === origin && entry.permission === permission)
      )
      return remaining.length === entries.length ? entries : remaining
    }))
  ]
}
