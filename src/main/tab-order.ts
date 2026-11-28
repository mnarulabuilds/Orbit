/**
 * Ordering rules for the tab strip: pinned tabs always sit before unpinned
 * ones, and moves never cross that boundary.
 */

export type Orderable = { id: string; isPinned: boolean }

export function pinnedCount(tabs: readonly Orderable[]): number {
  return tabs.filter((tab) => tab.isPinned).length
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Where a new tab should go, given a preferred index. */
export function insertionIndex(
  tabs: readonly Orderable[],
  isPinned: boolean,
  preferred?: number
): number {
  const pinned = pinnedCount(tabs)

  if (isPinned) return clamp(preferred ?? pinned, 0, pinned)

  return clamp(preferred ?? tabs.length, pinned, tabs.length)
}

/** Moves a tab to `toIndex`, kept within its own pinned/unpinned group. */
export function moveTab<T extends Orderable>(tabs: readonly T[], id: string, toIndex: number): T[] {
  const from = tabs.findIndex((tab) => tab.id === id)

  if (from === -1 || !Number.isFinite(toIndex)) return [...tabs]

  const tab = tabs[from]
  const rest = tabs.filter((item) => item.id !== id)
  const pinned = pinnedCount(rest)
  const target = tab.isPinned
    ? clamp(Math.trunc(toIndex), 0, pinned)
    : clamp(Math.trunc(toIndex), pinned, rest.length)

  return [...rest.slice(0, target), tab, ...rest.slice(target)]
}

/** Pins or unpins a tab and moves it to the edge of its new group. */
export function setPinned<T extends Orderable>(
  tabs: readonly T[],
  id: string,
  pinned: boolean
): T[] {
  const tab = tabs.find((item) => item.id === id)

  if (!tab || tab.isPinned === pinned) return [...tabs]

  const rest = tabs.filter((item) => item.id !== id)
  const boundary = pinnedCount(rest)

  tab.isPinned = pinned

  return [...rest.slice(0, boundary), tab, ...rest.slice(boundary)]
}
