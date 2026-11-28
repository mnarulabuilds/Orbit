/**
 * Orbit's keyboard shortcuts, defined once.
 *
 * The same table drives the application menu (which shows the accelerators)
 * and the `before-input-event` dispatcher that runs for every Orbit-owned
 * web contents. Handling a shortcut calls `preventDefault()`, which also stops
 * the menu from firing it a second time.
 */

export type ShortcutAction =
  | 'newTab'
  | 'newWindow'
  | 'newPrivateWindow'
  | 'closeTab'
  | 'reopenClosedTab'
  | 'focusAddress'
  | 'reload'
  | 'hardReload'
  | 'back'
  | 'forward'
  | 'nextTab'
  | 'previousTab'
  | 'selectTab1'
  | 'selectTab2'
  | 'selectTab3'
  | 'selectTab4'
  | 'selectTab5'
  | 'selectTab6'
  | 'selectTab7'
  | 'selectTab8'
  | 'selectLastTab'
  | 'find'
  | 'findNext'
  | 'findPrevious'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'bookmarkPage'
  | 'toggleBookmarks'
  | 'toggleHistory'
  | 'toggleDownloads'
  | 'openSettings'
  | 'devTools'

export type Platform = NodeJS.Platform

/** Accelerator strings in Electron's format; the first one is shown in menus. */
type Bindings = { mac: string[]; other: string[] }

const both = (...accelerators: string[]): Bindings => ({
  mac: accelerators,
  other: accelerators
})

export const SHORTCUTS: Record<ShortcutAction, Bindings> = {
  newTab: both('CmdOrCtrl+T'),
  newWindow: both('CmdOrCtrl+N'),
  newPrivateWindow: both('CmdOrCtrl+Shift+N'),
  closeTab: both('CmdOrCtrl+W', 'CmdOrCtrl+F4'),
  reopenClosedTab: both('CmdOrCtrl+Shift+T'),
  focusAddress: { mac: ['Cmd+L'], other: ['Ctrl+L', 'Alt+D', 'F6'] },
  reload: { mac: ['Cmd+R'], other: ['Ctrl+R', 'F5'] },
  hardReload: { mac: ['Cmd+Shift+R'], other: ['Ctrl+Shift+R', 'Ctrl+F5', 'Shift+F5'] },
  back: { mac: ['Cmd+['], other: ['Alt+Left'] },
  forward: { mac: ['Cmd+]'], other: ['Alt+Right'] },
  nextTab: {
    mac: ['Ctrl+Tab', 'Cmd+Alt+Right', 'Cmd+Shift+]'],
    other: ['Ctrl+Tab', 'Ctrl+PageDown']
  },
  previousTab: {
    mac: ['Ctrl+Shift+Tab', 'Cmd+Alt+Left', 'Cmd+Shift+['],
    other: ['Ctrl+Shift+Tab', 'Ctrl+PageUp']
  },
  selectTab1: both('CmdOrCtrl+1'),
  selectTab2: both('CmdOrCtrl+2'),
  selectTab3: both('CmdOrCtrl+3'),
  selectTab4: both('CmdOrCtrl+4'),
  selectTab5: both('CmdOrCtrl+5'),
  selectTab6: both('CmdOrCtrl+6'),
  selectTab7: both('CmdOrCtrl+7'),
  selectTab8: both('CmdOrCtrl+8'),
  selectLastTab: both('CmdOrCtrl+9'),
  find: both('CmdOrCtrl+F'),
  findNext: { mac: ['Cmd+G'], other: ['Ctrl+G', 'F3'] },
  findPrevious: { mac: ['Cmd+Shift+G'], other: ['Ctrl+Shift+G', 'Shift+F3'] },
  zoomIn: both('CmdOrCtrl+=', 'CmdOrCtrl+Plus'),
  zoomOut: both('CmdOrCtrl+-'),
  zoomReset: both('CmdOrCtrl+0'),
  bookmarkPage: both('CmdOrCtrl+D'),
  toggleBookmarks: both('CmdOrCtrl+Shift+O'),
  toggleHistory: { mac: ['Cmd+Y'], other: ['Ctrl+H'] },
  toggleDownloads: { mac: ['Cmd+Shift+J'], other: ['Ctrl+J'] },
  openSettings: { mac: ['Cmd+,'], other: ['Ctrl+,'] },
  devTools: { mac: ['Cmd+Alt+I', 'F12'], other: ['Ctrl+Shift+I', 'F12'] }
}

export function acceleratorsFor(action: ShortcutAction, platform: Platform): string[] {
  return platform === 'darwin' ? SHORTCUTS[action].mac : SHORTCUTS[action].other
}

export function primaryAccelerator(action: ShortcutAction, platform: Platform): string {
  return acceleratorsFor(action, platform)[0]
}

/** The subset of Electron's `Input` the matcher needs. */
export type KeyInput = {
  type: string
  key: string
  code?: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

type ParsedAccelerator = {
  key: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

const KEY_ALIASES: Record<string, string[]> = {
  left: ['arrowleft'],
  right: ['arrowright'],
  up: ['arrowup'],
  down: ['arrowdown'],
  plus: ['+'],
  '=': ['=', '+'],
  pagedown: ['pagedown'],
  pageup: ['pageup'],
  tab: ['tab']
}

/** Keys whose produced character already implies Shift on most layouts. */
const SHIFTED_KEYS = new Set(['plus'])

export function parseAccelerator(accelerator: string, platform: Platform): ParsedAccelerator {
  const parts = accelerator.split('+')
  // "CmdOrCtrl+Plus" splits cleanly; a trailing "+" would leave an empty part.
  const key = parts.pop()!.toLowerCase()
  const parsed: ParsedAccelerator = { key, control: false, meta: false, alt: false, shift: false }

  for (const part of parts.map((value) => value.toLowerCase())) {
    if (part === 'cmdorctrl' || part === 'commandorcontrol') {
      if (platform === 'darwin') parsed.meta = true
      else parsed.control = true
    } else if (part === 'cmd' || part === 'command' || part === 'super' || part === 'meta') {
      parsed.meta = true
    } else if (part === 'ctrl' || part === 'control') {
      parsed.control = true
    } else if (part === 'alt' || part === 'option') {
      parsed.alt = true
    } else if (part === 'shift') {
      parsed.shift = true
    }
  }

  return parsed
}

function keyMatches(accelKey: string, input: KeyInput): boolean {
  const key = input.key.toLowerCase()
  const candidates = KEY_ALIASES[accelKey] ?? [accelKey]

  if (candidates.includes(key)) return true

  // Digits and letters typed with Shift or Alt may produce other characters;
  // fall back to the physical key code (e.g. "Digit1", "KeyG").
  if (input.code) {
    const code = input.code.toLowerCase()

    if (/^[a-z]$/.test(accelKey)) return code === `key${accelKey}`
    if (/^[0-9]$/.test(accelKey)) return code === `digit${accelKey}`
    if (accelKey === '[') return code === 'bracketleft'
    if (accelKey === ']') return code === 'bracketright'
  }

  return false
}

export function matchesAccelerator(
  accelerator: string,
  input: KeyInput,
  platform: Platform
): boolean {
  const parsed = parseAccelerator(accelerator, platform)

  if (
    parsed.control !== input.control ||
    parsed.meta !== input.meta ||
    parsed.alt !== input.alt ||
    (!SHIFTED_KEYS.has(parsed.key) && parsed.key !== '=' && parsed.shift !== input.shift)
  ) {
    return false
  }

  return keyMatches(parsed.key, input)
}

const ACTIONS = Object.keys(SHORTCUTS) as ShortcutAction[]

export function matchShortcut(input: KeyInput, platform: Platform): ShortcutAction | null {
  if (input.type !== 'keyDown') return null

  for (const action of ACTIONS) {
    if (
      acceleratorsFor(action, platform).some((accel) => matchesAccelerator(accel, input, platform))
    ) {
      return action
    }
  }

  return null
}
