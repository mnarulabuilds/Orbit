import { describe, expect, it } from 'vitest'
import { SEARCH_ENGINES, isAllowedWebURL, isSearchEngineId, normalizeAddress } from './address'

const google = (query: string): string => SEARCH_ENGINES.google.searchURL(query)

describe('normalizeAddress', () => {
  it.each([
    ['https://example.com', 'https://example.com/'],
    ['HTTP://Example.com/path?q=1', 'http://example.com/path?q=1'],
    ['example.com', 'https://example.com/'],
    ['example.com/docs#top', 'https://example.com/docs#top'],
    ['sub.example.co.uk', 'https://sub.example.co.uk/'],
    ['example.com:8443/app', 'https://example.com:8443/app'],
    ['xn--bcher-kva.example', 'https://xn--bcher-kva.example/'],
    ['localhost', 'http://localhost/'],
    ['localhost:3000/admin', 'http://localhost:3000/admin'],
    ['myapp.test:5173', 'http://myapp.test:5173/'],
    ['printer.local', 'http://printer.local/'],
    ['192.168.1.1', 'http://192.168.1.1/'],
    ['10.0.0.5:8080/status', 'http://10.0.0.5:8080/status'],
    ['[::1]:3000', 'http://[::1]:3000/'],
    ['devbox:8080', 'http://devbox:8080/']
  ])('treats %s as an address', (input, expected) => {
    expect(normalizeAddress(input)).toBe(expected)
  })

  it.each([
    'what is orbit',
    'orbit',
    '3.14',
    '999.1.1.1',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'user@example.com',
    'about:blank'
  ])('searches for %s', (input) => {
    expect(normalizeAddress(input)).toBe(google(input))
  })

  it('opens the search engine home page for empty input', () => {
    expect(normalizeAddress('   ')).toBe(SEARCH_ENGINES.google.home)
    expect(normalizeAddress('', 'duckduckgo')).toBe(SEARCH_ENGINES.duckduckgo.home)
  })

  it('uses the chosen search engine', () => {
    expect(normalizeAddress('cats', 'duckduckgo')).toBe('https://duckduckgo.com/?q=cats')
    expect(normalizeAddress('cats', 'bing')).toBe('https://www.bing.com/search?q=cats')
    expect(normalizeAddress('cats', 'brave')).toBe('https://search.brave.com/search?q=cats')
  })

  it('falls back to Google for an unknown engine', () => {
    expect(normalizeAddress('cats', 'nope' as never)).toBe(google('cats'))
  })

  it('searches for a malformed http URL instead of loading it', () => {
    expect(normalizeAddress('http://')).toBe(google('http://'))
  })

  it('trims surrounding whitespace', () => {
    expect(normalizeAddress('  example.com  ')).toBe('https://example.com/')
  })
})

describe('isAllowedWebURL', () => {
  it('allows only http and https', () => {
    expect(isAllowedWebURL('https://example.com')).toBe(true)
    expect(isAllowedWebURL('http://example.com')).toBe(true)
    expect(isAllowedWebURL('file:///tmp/a')).toBe(false)
    expect(isAllowedWebURL('javascript:alert(1)')).toBe(false)
    expect(isAllowedWebURL('not a url')).toBe(false)
  })
})

describe('isSearchEngineId', () => {
  it('recognizes known engines only', () => {
    expect(isSearchEngineId('google')).toBe(true)
    expect(isSearchEngineId('toString')).toBe(false)
    expect(isSearchEngineId(42)).toBe(false)
  })
})
