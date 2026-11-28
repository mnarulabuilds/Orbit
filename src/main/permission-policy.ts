/**
 * Which browser permissions Orbit grants automatically, asks about, or refuses.
 *
 * - Low-risk capabilities that need a user gesture anyway (fullscreen video,
 *   writing to the clipboard, pointer lock) are allowed so normal sites work.
 * - Sensitive capabilities are asked about per site, with an optional
 *   remembered decision.
 * - Everything else stays denied.
 */

export type PermissionClass = 'allow' | 'prompt' | 'deny'

const ALWAYS_ALLOWED = new Set([
  'fullscreen',
  'clipboard-sanitized-write',
  'pointerLock',
  'keyboardLock'
])

const PROMPT_DESCRIPTIONS: Record<string, string> = {
  media: 'use your camera and microphone',
  geolocation: 'know your location',
  notifications: 'show notifications',
  'clipboard-read': 'see text and images copied to the clipboard',
  midi: 'use your MIDI devices',
  midiSysex: 'control and reprogram your MIDI devices',
  'idle-detection': 'know when you are actively using this device',
  'storage-access': 'use cookies and site data while embedded in other sites'
}

export function classifyPermission(permission: string): PermissionClass {
  if (ALWAYS_ALLOWED.has(permission)) return 'allow'
  if (Object.hasOwn(PROMPT_DESCRIPTIONS, permission)) return 'prompt'
  return 'deny'
}

/** Camera and microphone are remembered separately. */
export function permissionKey(permission: string, mediaTypes: readonly string[] = []): string {
  if (permission !== 'media') return permission

  const types = [...new Set(mediaTypes)].filter((type) => type === 'video' || type === 'audio')

  return types.length === 0 ? 'media' : `media:${types.sort().join('+')}`
}

export function describePermission(key: string): string {
  switch (key) {
    case 'media:video':
      return 'use your camera'
    case 'media:audio':
      return 'use your microphone'
    case 'media:audio+video':
      return 'use your camera and microphone'
    default:
      return PROMPT_DESCRIPTIONS[key] ?? PROMPT_DESCRIPTIONS[key.split(':')[0]] ?? `use "${key}"`
  }
}

/** The web origin a request comes from, or null for non-web origins. */
export function webOrigin(url: string | undefined): string | null {
  if (!url) return null

  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null
  } catch {
    return null
  }
}
