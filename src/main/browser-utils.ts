/** Small pure helpers used by the main process. */

/**
 * Removes the Electron and app tokens from Chromium's user agent so sites see
 * an ordinary Chrome browser. Google sign-in and some other sites block or
 * degrade embedded-browser user agents.
 */
export function cleanUserAgent(userAgent: string, appName: string): string {
  const escaped = appName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  return userAgent
    .replace(/\s+Electron\/\S+/gi, '')
    .replace(new RegExp(`\\s+${escaped}\\/\\S+`, 'gi'), '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Chromium's standard zoom steps. */
export const ZOOM_FACTORS = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5
]

export function nextZoomFactor(current: number, direction: 1 | -1): number {
  if (direction > 0) {
    return ZOOM_FACTORS.find((factor) => factor > current + 0.001) ?? ZOOM_FACTORS.at(-1)!
  }

  return [...ZOOM_FACTORS].reverse().find((factor) => factor < current - 0.001) ?? ZOOM_FACTORS[0]
}

export function zoomPercent(factor: number): number {
  return Math.round(factor * 100)
}

/** Keeps a file name safe to save and avoids clobbering existing files. */
export function uniqueFileName(name: string, exists: (candidate: string) => boolean): string {
  const safe =
    name
      // eslint-disable-next-line no-control-regex -- stripping control characters is the point
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 200) || 'download'

  if (!exists(safe)) return safe

  const dot = safe.lastIndexOf('.')
  const base = dot > 0 ? safe.slice(0, dot) : safe
  const extension = dot > 0 ? safe.slice(dot) : ''

  for (let index = 1; index < 1000; index++) {
    const candidate = `${base} (${index})${extension}`
    if (!exists(candidate)) return candidate
  }

  return `${base} (${Date.now()})${extension}`
}
