// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { describeError, initErrorPage } from './error/main'
import { el, hostnameOf, required, siteIcon } from './lib/dom'
import { dayLabel, formatBytes, pluralize } from './lib/format'
import { initSuggestions } from './suggestions/main'
import { createTestAPI, loadPage } from './test-api'

describe('suggestions popup', () => {
  beforeEach(async () => {
    await loadPage('suggestions')
  })

  it('renders suggestions and opens the one clicked', () => {
    const { api, emit, mocked } = createTestAPI()
    window.orbit = api
    initSuggestions()

    emit('suggestions:state', {
      items: [
        { kind: 'search', title: 'cats', url: 'https://www.google.com/search?q=cats' },
        { kind: 'url', title: 'https://cats.test/', url: 'https://cats.test/' },
        { kind: 'bookmark', title: '', url: 'https://saved.test/' },
        { kind: 'history', title: 'Visited', url: 'https://visited.test/' }
      ],
      selectedIndex: 1
    })

    const rows = [...document.querySelectorAll<HTMLElement>('.suggestion')]

    expect(rows.map((row) => row.querySelector('.suggestion-detail')!.textContent)).toEqual([
      'Search',
      'Open address',
      'https://saved.test/',
      'https://visited.test/'
    ])
    expect(rows[2].querySelector('.suggestion-title')!.textContent).toBe('https://saved.test/')
    expect(rows[1].getAttribute('aria-selected')).toBe('true')

    rows[3].dispatchEvent(new MouseEvent('mousedown', { cancelable: true }))
    rows[0].dispatchEvent(new MouseEvent('mousedown', { cancelable: true, metaKey: true }))

    expect(mocked.openURL).toHaveBeenCalledWith('https://visited.test/', 'current')
    expect(mocked.openURL).toHaveBeenCalledWith('https://www.google.com/search?q=cats', 'new-tab')
  })
})

describe('error page', () => {
  beforeEach(async () => {
    await loadPage('error')
  })

  it('explains the failure and offers a retry link', () => {
    initErrorPage({
      search: `?url=${encodeURIComponent('https://down.test/')}&code=-105&description=ERR_NAME_NOT_RESOLVED`
    } as Location)

    expect(document.querySelector('#error-title')!.textContent).toBe('This site can’t be reached')
    expect(document.querySelector('#error-url')!.textContent).toBe('https://down.test/')
    expect(document.querySelector('#error-code')!.textContent).toBe('ERR_NAME_NOT_RESOLVED')

    const retry = document.querySelector<HTMLAnchorElement>('#error-retry')!
    expect(retry.hidden).toBe(false)
    expect(retry.getAttribute('href')).toBe('https://down.test/')
  })

  it('never links to non-web addresses', () => {
    initErrorPage({
      search: `?url=${encodeURIComponent('javascript:alert(1)')}&code=-2`
    } as Location)

    expect(document.querySelector<HTMLAnchorElement>('#error-retry')!.hidden).toBe(true)
    expect(document.querySelector('#error-code')!.textContent).toBe('Error -2')

    initErrorPage({ search: '' } as Location)
    expect(document.querySelector('#error-code')!.textContent).toBe('')
  })

  it.each([
    [-1000, 'This page crashed'],
    [-202, 'Your connection isn’t private'],
    [-106, 'You’re offline'],
    [-137, 'This site can’t be reached'],
    [-102, 'This site can’t be reached'],
    [-118, 'This site can’t be reached'],
    [-7, 'This site can’t be reached'],
    [-101, 'This site can’t be reached'],
    [-100, 'This site can’t be reached'],
    [-999, 'This page isn’t working']
  ])('describes error %i', (code, title) => {
    expect(describeError(code).title).toBe(title)
  })
})

describe('production UI CSP', () => {
  it.each(['index', 'sidebar', 'suggestions', 'error'] as const)(
    'keeps websocket loopback out of %s.html',
    async (page) => {
      const { readFile } = await import('node:fs/promises')
      const { join } = await import('node:path')
      const html = await readFile(join(__dirname, '..', `${page}.html`), 'utf-8')
      expect(html).toContain('Content-Security-Policy')
      expect(html).not.toContain('ws://localhost')
    }
  )
})

describe('DOM and format helpers', () => {
  it('builds elements and requires existing ones', () => {
    const element = el('a', { className: 'x', text: 'hi', title: 't', attrs: { href: '#' } }, ['!'])

    expect(element.outerHTML).toBe('<a class="x" title="t" href="#">hi!</a>')
    expect(() => required('#missing')).toThrow('Orbit UI element is missing: #missing')
  })

  it('falls back when site icons are missing, insecure or broken', () => {
    expect(siteIcon(null, 'icon').className).toBe('icon icon-fallback')
    expect(siteIcon('http://insecure.test/a.png', 'icon').tagName).toBe('SPAN')

    const image = siteIcon('https://a.test/icon.png', 'icon')
    const parent = el('div', {}, [image])
    expect(image.tagName).toBe('IMG')

    image.dispatchEvent(new Event('error'))
    expect(parent.firstElementChild!.className).toBe('icon icon-fallback')
  })

  it('formats sizes, dates and counts', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(15 * 1024 * 1024)).toBe('15 MB')
    expect(formatBytes(Number.NaN)).toBe('0 B')

    const now = new Date(2026, 10, 28, 12).getTime()
    expect(dayLabel(now, now)).toBe('Today')
    expect(dayLabel(now - 86_400_000, now)).toBe('Yesterday')
    expect(dayLabel(now - 5 * 86_400_000, now)).toContain('2026')

    expect(pluralize(1, 'visit')).toBe('1 visit')
    expect(pluralize(2, 'entry', 'entries')).toBe('2 entries')
    expect(hostnameOf('https://a.test/x')).toBe('a.test')
    expect(hostnameOf('nonsense')).toBe('nonsense')
  })
})
