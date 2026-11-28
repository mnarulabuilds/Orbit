import { describe, expect, it } from 'vitest'
import {
  acceleratorsFor,
  matchShortcut,
  matchesAccelerator,
  parseAccelerator,
  primaryAccelerator,
  type KeyInput
} from './shortcuts'

const key = (keyName: string, modifiers: Partial<KeyInput> = {}): KeyInput => ({
  type: 'keyDown',
  key: keyName,
  control: false,
  meta: false,
  alt: false,
  shift: false,
  ...modifiers
})

describe('parseAccelerator', () => {
  it('maps CmdOrCtrl per platform', () => {
    expect(parseAccelerator('CmdOrCtrl+T', 'darwin')).toMatchObject({
      meta: true,
      control: false,
      key: 't'
    })
    expect(parseAccelerator('CmdOrCtrl+T', 'win32')).toMatchObject({ meta: false, control: true })
    expect(parseAccelerator('Command+Option+Shift+X', 'darwin')).toMatchObject({
      meta: true,
      alt: true,
      shift: true
    })
    expect(parseAccelerator('Control+Super+A', 'linux')).toMatchObject({
      control: true,
      meta: true
    })
  })
})

describe('matchShortcut', () => {
  it('matches common shortcuts on Windows and Linux', () => {
    expect(matchShortcut(key('t', { control: true }), 'win32')).toBe('newTab')
    expect(matchShortcut(key('T', { control: true, shift: true }), 'linux')).toBe('reopenClosedTab')
    expect(matchShortcut(key('F5'), 'win32')).toBe('reload')
    expect(matchShortcut(key('ArrowLeft', { alt: true }), 'linux')).toBe('back')
    expect(matchShortcut(key('Tab', { control: true }), 'linux')).toBe('nextTab')
    expect(matchShortcut(key('Tab', { control: true, shift: true }), 'linux')).toBe('previousTab')
    expect(matchShortcut(key('PageDown', { control: true }), 'win32')).toBe('nextTab')
    expect(matchShortcut(key('3', { control: true }), 'win32')).toBe('selectTab3')
    expect(matchShortcut(key('9', { control: true }), 'win32')).toBe('selectLastTab')
    expect(matchShortcut(key('h', { control: true }), 'win32')).toBe('toggleHistory')
    expect(matchShortcut(key('F12'), 'linux')).toBe('devTools')
  })

  it('matches macOS shortcuts', () => {
    expect(matchShortcut(key('t', { meta: true }), 'darwin')).toBe('newTab')
    expect(matchShortcut(key('[', { meta: true }), 'darwin')).toBe('back')
    expect(matchShortcut(key('y', { meta: true }), 'darwin')).toBe('toggleHistory')
    expect(matchShortcut(key('t', { control: true }), 'darwin')).toBeNull()
  })

  it('falls back to the physical key when modifiers change the character', () => {
    expect(matchShortcut({ ...key('ˆ', { meta: true, alt: true }), code: 'KeyI' }, 'darwin')).toBe(
      'devTools'
    )
    expect(
      matchShortcut({ ...key('}', { meta: true, shift: true }), code: 'BracketRight' }, 'darwin')
    ).toBe('nextTab')
    expect(
      matchShortcut({ ...key('{', { meta: true, shift: true }), code: 'BracketLeft' }, 'darwin')
    ).toBe('previousTab')
    expect(
      matchShortcut({ ...key('!', { control: true, shift: true }), code: 'Digit1' }, 'win32')
    ).toBeNull()
  })

  it('treats = and + as zoom in with or without Shift', () => {
    expect(matchShortcut(key('=', { control: true }), 'win32')).toBe('zoomIn')
    expect(matchShortcut(key('+', { control: true, shift: true }), 'win32')).toBe('zoomIn')
    expect(matchShortcut(key('-', { control: true }), 'win32')).toBe('zoomOut')
  })

  it('requires exact modifiers', () => {
    expect(matchShortcut(key('t', { control: true, alt: true }), 'win32')).toBeNull()
    expect(matchShortcut(key('t'), 'win32')).toBeNull()
    expect(matchShortcut(key('c', { control: true }), 'win32')).toBeNull()
  })

  it('ignores key-up events', () => {
    expect(matchShortcut({ ...key('t', { control: true }), type: 'keyUp' }, 'win32')).toBeNull()
  })
})

describe('accelerator lookups', () => {
  it('returns platform-specific accelerators', () => {
    expect(primaryAccelerator('toggleHistory', 'darwin')).toBe('Cmd+Y')
    expect(acceleratorsFor('reload', 'win32')).toEqual(['Ctrl+R', 'F5'])
    expect(matchesAccelerator('Ctrl+L', key('l', { control: true }), 'linux')).toBe(true)
  })
})
