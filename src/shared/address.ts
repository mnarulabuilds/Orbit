import type { SearchEngineId } from './types'

export type SearchEngine = {
  id: SearchEngineId
  name: string
  home: string
  searchURL: (query: string) => string
}

export const SEARCH_ENGINES: Record<SearchEngineId, SearchEngine> = {
  google: {
    id: 'google',
    name: 'Google',
    home: 'https://www.google.com/',
    searchURL: (query) => `https://www.google.com/search?q=${encodeURIComponent(query)}`
  },
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    home: 'https://duckduckgo.com/',
    searchURL: (query) => `https://duckduckgo.com/?q=${encodeURIComponent(query)}`
  },
  bing: {
    id: 'bing',
    name: 'Bing',
    home: 'https://www.bing.com/',
    searchURL: (query) => `https://www.bing.com/search?q=${encodeURIComponent(query)}`
  },
  brave: {
    id: 'brave',
    name: 'Brave Search',
    home: 'https://search.brave.com/',
    searchURL: (query) => `https://search.brave.com/search?q=${encodeURIComponent(query)}`
  }
}

export const DEFAULT_SEARCH_ENGINE: SearchEngineId = 'google'

export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return typeof value === 'string' && Object.hasOwn(SEARCH_ENGINES, value)
}

export function isAllowedWebURL(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

const HOST_PATTERN = /^(\[[0-9a-f:.]+\]|[^\s/:?#[\]@]+)(:\d{1,5})?([/?#].*)?$/i
const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const DOMAIN_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/i
const LOCAL_SUFFIXES = ['.localhost', '.local', '.test', '.internal', '.home.arpa', '.lan']

function isIPv4(host: string): boolean {
  const match = IPV4_PATTERN.exec(host)
  return !!match && match.slice(1).every((part) => Number(part) <= 255)
}

function isDomain(host: string): boolean {
  const labels = host.split('.')

  if (labels.length < 2 || !labels.every((label) => DOMAIN_LABEL.test(label))) {
    return false
  }

  const tld = labels.at(-1)!
  return /^[a-z]{2,63}$/i.test(tld) || /^xn--[a-z0-9-]+$/i.test(tld)
}

function isLocalHost(host: string): boolean {
  const lower = host.toLowerCase()
  return lower === 'localhost' || LOCAL_SUFFIXES.some((suffix) => lower.endsWith(suffix))
}

/**
 * Turns whatever was typed into the address bar into a URL to load:
 * a full http(s) URL, a bare host (with optional port and path), or a search.
 */
export function normalizeAddress(
  input: string,
  engineId: SearchEngineId = DEFAULT_SEARCH_ENGINE
): string {
  const engine = SEARCH_ENGINES[engineId] ?? SEARCH_ENGINES[DEFAULT_SEARCH_ENGINE]
  const value = input.trim()

  if (!value) return engine.home

  if (/^https?:\/\//i.test(value)) {
    return isAllowedWebURL(value) ? new URL(value).href : engine.searchURL(value)
  }

  if (/\s/.test(value)) return engine.searchURL(value)

  const match = HOST_PATTERN.exec(value)

  if (match) {
    const [, host, port = '', rest = ''] = match
    const isIPv6 = host.startsWith('[')
    const isIP = isIPv6 || isIPv4(host)
    const local = isLocalHost(host)

    let scheme: 'http' | 'https' | null = null

    if (isIP || local) {
      scheme = 'http'
    } else if (isDomain(host)) {
      scheme = 'https'
    } else if (port && /^[a-z0-9-]+$/i.test(host)) {
      // Single-label host with an explicit port, e.g. "devbox:8080".
      scheme = 'http'
    }

    if (scheme) {
      const candidate = `${scheme}://${host}${port}${rest}`

      if (isAllowedWebURL(candidate)) {
        return new URL(candidate).href
      }
    }
  }

  return engine.searchURL(value)
}
