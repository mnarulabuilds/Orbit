import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import type { OrbitAPI } from '../src/preload'
import { commandKey, expect, go, launchOrbit, orbitPage, shortcut, test, views } from './fixtures'

const SIDEBAR_WIDTH = 340

test('navigates from the address bar and records history', async ({ orbit, chrome, site }) => {
  // A bare host and port is treated as an address, not a search.
  await go(chrome, `${site.origin.replace('http://', '')}/`)

  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Orbit Test Home')
  await expect(chrome.locator('#address')).toHaveValue(`${site.origin}/`)

  await chrome.locator('[data-panel="history"]').click()
  const sidebar = await orbitPage(orbit, 'sidebar')

  await expect(sidebar.locator('.item-title').first()).toHaveText('Orbit Test Home')
})

test('opens bookmarks and history entries from the sidebar', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/second`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Second Page')

  await chrome.locator('#bookmark-toggle').click()
  await expect(chrome.locator('#bookmark-toggle')).toHaveAttribute('aria-pressed', 'true')

  await go(chrome, `${site.origin}/`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Orbit Test Home')
  await expect(chrome.locator('#bookmark-toggle')).toHaveAttribute('aria-pressed', 'false')

  await chrome.locator('[data-panel="bookmarks"]').click()
  const sidebar = await orbitPage(orbit, 'sidebar')

  await sidebar.locator('.item-open', { hasText: 'Second Page' }).click()
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Second Page')

  // Removing the bookmark in the sidebar updates the star in the toolbar.
  await sidebar.locator('.item').first().hover()
  await sidebar.locator('.item-remove').first().click()
  await expect(chrome.locator('#bookmark-toggle')).toHaveAttribute('aria-pressed', 'false')

  await sidebar.locator('.sidebar-tabs [data-panel="history"]').click()
  await expect(sidebar.locator('#sidebar-title')).toHaveText('History')
  await sidebar.locator('.item-open', { hasText: 'Orbit Test Home' }).click()
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Orbit Test Home')
})

test('lays out sidebars beside the page and above new tabs', async ({ orbit, chrome }) => {
  for (const panel of ['history', 'bookmarks', 'downloads', 'settings']) {
    await chrome.locator('#app-menu').focus()
    await chrome.evaluate(
      (name) => (window as unknown as { orbit: OrbitAPI }).orbit.toggleSidebar(name as never),
      panel
    )

    await expect
      .poll(async () => {
        const { size, views: list } = await views(orbit)
        const tab = list.find((view) => !view.url.includes('/sidebar.html'))!
        return tab.bounds.width === size[0] - SIDEBAR_WIDTH
      })
      .toBe(true)
  }

  // A new tab must not cover the open sidebar.
  await chrome.locator('#new-tab').click()
  await expect(chrome.locator('.tab')).toHaveCount(2)

  await expect
    .poll(async () => (await views(orbit)).views.at(-1)?.url ?? '')
    .toContain('/sidebar.html')

  // Closing the sidebar gives the page the full width again.
  await chrome.evaluate(() => (window as unknown as { orbit: OrbitAPI }).orbit.closeSidebar())
  await expect
    .poll(async () => {
      const { size, views: list } = await views(orbit)
      return list.length === 1 && list[0].bounds.width === size[0]
    })
    .toBe(true)
})

test('keyboard shortcuts manage tabs', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Orbit Test Home')

  await shortcut(orbit, 'T', [commandKey])
  await expect(chrome.locator('.tab')).toHaveCount(2)
  await expect(chrome.locator('#address')).toBeFocused()

  await shortcut(orbit, '1', [commandKey])
  await expect(chrome.locator('.tab').first()).toHaveClass(/active/)

  await shortcut(orbit, 'W', [commandKey])
  await expect(chrome.locator('.tab')).toHaveCount(1)

  await shortcut(orbit, 'T', [commandKey, 'shift'])
  await expect(chrome.locator('.tab')).toHaveCount(2)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Orbit Test Home')
})

test('blocks file: navigation from a page link', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/file-link`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('File Link')

  const page = orbit.windows().find((candidate) => candidate.url().endsWith('/file-link'))!
  await page.click('#file')

  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('File Link')
  await expect(chrome.locator('#address')).toHaveValue(`${site.origin}/file-link`)
  expect(page.url()).toContain('/file-link')
})

test('shows an error page with the failed address', async ({ chrome }) => {
  await go(chrome, 'http://127.0.0.1:9/')

  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Can’t reach this page')
  await expect(chrome.locator('#address')).toHaveValue('http://127.0.0.1:9/')
})

test('finds text in the page', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/second`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Second Page')

  await shortcut(orbit, 'F', [commandKey])
  await expect(chrome.locator('#find-bar')).toBeVisible()

  await chrome.locator('#find-input').fill('orbit')
  await expect(chrome.locator('#find-count')).toHaveText('1/2')

  await chrome.locator('#find-input').press('Enter')
  await expect(chrome.locator('#find-count')).toHaveText('2/2')

  await chrome.locator('#find-input').press('Escape')
  await expect(chrome.locator('#find-bar')).toBeHidden()
})

test('opens target=_blank links in a new tab', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/popup`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Popup Opener')

  const page = orbit.windows().find((candidate) => candidate.url().endsWith('/popup'))!
  await page.click('#open')

  await expect(chrome.locator('.tab')).toHaveCount(2)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Second Page')
})

test('saves downloads and lists them', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/download`)

  await chrome.locator('[data-panel="downloads"]').click()
  const sidebar = await orbitPage(orbit, 'sidebar')

  // A numbered name means a file with that name already existed.
  await expect(sidebar.locator('.download .item-title')).toHaveText(/^orbit-test( \(\d+\))?\.txt$/)
  await expect(sidebar.locator('.download')).toHaveClass(/completed/)

  const folder = await orbit.evaluate(({ app }) => app.getPath('downloads'))
  const savedTo = await sidebar.locator('.download .item-title').getAttribute('title')

  expect(dirname(savedTo!)).toBe(folder)
  expect(existsSync(savedTo!)).toBe(true)
})

test('asks before granting sensitive permissions', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/notify`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Notify')

  const page = orbit.windows().find((candidate) => candidate.url().endsWith('/notify'))!
  await page.click('#ask')

  await expect(chrome.locator('#permission-bar')).toBeVisible()
  await expect(chrome.locator('#permission-text')).toContainText('show notifications')

  await chrome.locator('#permission-block').click()
  await expect(chrome.locator('#permission-bar')).toBeHidden()
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('denied')
})

test('hides Electron from the user agent', async ({ chrome, site }) => {
  await go(chrome, `${site.origin}/ua`)

  await expect(chrome.locator('.tab.active .tab-title-text')).toContainText('Chrome/')
  await expect(chrome.locator('.tab.active .tab-title-text')).not.toContainText('Electron')
})

test('suggests history while typing', async ({ orbit, chrome, site }) => {
  await go(chrome, `${site.origin}/second`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Second Page')

  await chrome.locator('#address').click()
  await chrome.locator('#address').pressSequentially('Second')

  const suggestions = await orbitPage(orbit, 'suggestions')
  await expect(suggestions.locator('.suggestion[data-kind="history"]')).toContainText('Second Page')

  await chrome.locator('#address').press('ArrowDown')
  await chrome.locator('#address').press('ArrowDown')
  await chrome.locator('#address').press('Enter')

  await expect(chrome.locator('#address')).toHaveValue(`${site.origin}/second`)
})

test('restores open tabs after a restart', async ({ home, site }) => {
  const first = await launchOrbit(home)
  const chrome = await orbitPage(first, 'index')

  await go(chrome, `${site.origin}/`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Orbit Test Home')
  await shortcut(first, 'T', [commandKey])
  await expect(chrome.locator('.tab')).toHaveCount(2)
  await go(chrome, `${site.origin}/second`)
  await expect(chrome.locator('.tab.active .tab-title-text')).toHaveText('Second Page')
  await first.close()

  const second = await launchOrbit(home)
  const restored = await orbitPage(second, 'index')

  await expect(restored.locator('.tab')).toHaveCount(2)
  await expect(restored.locator('.tab.active .tab-title-text')).toHaveText('Second Page')
  await expect(restored.locator('.tab').first()).toContainText('127.0.0.1')
  await second.close()
})
