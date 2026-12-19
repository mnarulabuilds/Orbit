import { SEARCH_ENGINES } from '../../../shared/address'
import type { SearchEngineId, Settings, SitePermission } from '../../../shared/types'
import { button, el } from '../lib/dom'
import type { Panel, PanelContext } from './panel'

const PERMISSION_LABELS: Record<string, string> = {
  'media:video': 'Camera',
  'media:audio': 'Microphone',
  'media:audio+video': 'Camera and microphone',
  media: 'Camera and microphone',
  geolocation: 'Location',
  notifications: 'Notifications',
  'clipboard-read': 'Clipboard',
  midi: 'MIDI devices',
  midiSysex: 'MIDI device control',
  'idle-detection': 'Idle detection',
  'storage-access': 'Embedded cookies'
}

export function createSettingsPanel({ api, setSubtitle }: PanelContext): Panel {
  let visible = false

  const engineSelect = el('select', { attrs: { id: 'search-engine' } })

  for (const engine of Object.values(SEARCH_ENGINES)) {
    engineSelect.append(el('option', { text: engine.name, attrs: { value: engine.id } }))
  }

  const restoreToggle = el('input', { attrs: { id: 'restore-session', type: 'checkbox' } })
  const devToolsToggle = el('input', { attrs: { id: 'allow-devtools', type: 'checkbox' } })
  const status = el('p', { className: 'panel-status', attrs: { role: 'status' } })
  const permissionList = el('div', { className: 'item-list' })
  const permissionEmpty = el('p', {
    className: 'empty',
    text: 'Sites you allow or block (camera, location, notifications…) appear here.'
  })

  const element = el('section', { className: 'panel-section settings' }, [
    el('h2', { className: 'group-heading', text: 'General' }),
    el('label', { className: 'setting' }, [el('span', { text: 'Search engine' }), engineSelect]),
    el('label', { className: 'setting checkbox' }, [
      restoreToggle,
      el('span', { text: 'Reopen my tabs when Orbit starts' })
    ]),
    el('label', { className: 'setting checkbox' }, [
      devToolsToggle,
      el('span', { text: 'Allow developer tools in packaged builds' })
    ]),
    status,
    el('h2', { className: 'group-heading', text: 'Site permissions' }),
    permissionList,
    permissionEmpty
  ])

  function showSettings(settings: Settings): void {
    engineSelect.value = settings.searchEngine
    restoreToggle.checked = settings.restoreSession
    devToolsToggle.checked = settings.allowDevTools
  }

  async function save(patch: Partial<Settings>): Promise<void> {
    try {
      showSettings(await api.updateSettings(patch))
      status.textContent = 'Saved.'
    } catch (error) {
      status.textContent = 'Could not save that setting.'
      console.error('Failed to save settings:', error)
    }
  }

  function renderPermissions(entries: SitePermission[]): void {
    permissionEmpty.hidden = entries.length > 0

    permissionList.replaceChildren(
      ...entries
        .slice()
        .sort((a, b) => a.origin.localeCompare(b.origin))
        .map((entry) =>
          el('div', { className: 'item' }, [
            el('div', { className: 'item-details padded' }, [
              el('span', { className: 'item-title', text: entry.origin }),
              el('span', {
                className: 'item-url',
                text: `${PERMISSION_LABELS[entry.permission] ?? entry.permission}: ${
                  entry.decision === 'allow' ? 'Allowed' : 'Blocked'
                }`
              })
            ]),
            button(
              'Reset',
              () => {
                void api
                  .removeSitePermission(entry.origin, entry.permission)
                  .then(renderPermissions)
                  .catch((error: unknown) => console.error('Failed to reset permission:', error))
              },
              {
                className: 'link-button',
                attrs: { 'aria-label': `Reset ${entry.permission} for ${entry.origin}` }
              }
            )
          ])
        )
    )
  }

  async function load(): Promise<void> {
    try {
      const [settings, permissions] = await Promise.all([
        api.getSettings(),
        api.getSitePermissions()
      ])
      showSettings(settings)
      renderPermissions(permissions)
    } catch (error) {
      console.error('Failed to load settings:', error)
    }
  }

  engineSelect.addEventListener('change', () => {
    void save({ searchEngine: engineSelect.value as SearchEngineId })
  })

  restoreToggle.addEventListener('change', () => {
    void save({ restoreSession: restoreToggle.checked })
  })

  devToolsToggle.addEventListener('change', () => {
    void save({ allowDevTools: devToolsToggle.checked })
  })

  api.on('settings:changed', (settings) => {
    if (visible) showSettings(settings)
  })

  return {
    title: 'Settings',
    element,
    show: () => {
      visible = true
      status.textContent = ''
      setSubtitle('Search, startup and site permissions')
      void load()
    },
    hide: () => {
      visible = false
    }
  }
}
