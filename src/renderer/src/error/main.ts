import './error.css'

import { required } from '../lib/dom'

type ErrorCopy = { title: string; message: string }

/** Friendly wording for the Chromium network errors people hit most. */
export function describeError(code: number): ErrorCopy {
  if (code === -1000) {
    return { title: 'This page crashed', message: 'Something went wrong while showing this page.' }
  }

  if (code <= -200 && code > -300) {
    return {
      title: 'Your connection isn’t private',
      message:
        'The site’s security certificate could not be verified, so Orbit did not load it. Someone may be trying to intercept your connection.'
    }
  }

  switch (code) {
    case -106:
      return { title: 'You’re offline', message: 'Check your internet connection and try again.' }
    case -105:
    case -137:
      return {
        title: 'This site can’t be reached',
        message: 'The server’s address could not be found. Check the spelling of the address.'
      }
    case -102:
      return { title: 'This site can’t be reached', message: 'The server refused the connection.' }
    case -118:
    case -7:
      return {
        title: 'This site can’t be reached',
        message: 'The server took too long to respond.'
      }
    case -101:
    case -100:
      return { title: 'This site can’t be reached', message: 'The connection was reset.' }
    default:
      return { title: 'This page isn’t working', message: 'Orbit could not load this page.' }
  }
}

export function initErrorPage(location: Location = window.location): void {
  const params = new URLSearchParams(location.search)
  const url = params.get('url') ?? ''
  const code = Number(params.get('code') ?? 0) || 0
  const description = params.get('description') ?? ''
  const copy = describeError(code)

  document.title = copy.title
  required('#error-title').textContent = copy.title
  required('#error-message').textContent = copy.message
  required('#error-url').textContent = url
  required('#error-code').textContent = description || (code ? `Error ${code}` : '')

  const retry = required<HTMLAnchorElement>('#error-retry')

  if (/^https?:\/\//i.test(url)) {
    retry.href = url
    retry.hidden = false
  }
}

window.addEventListener('DOMContentLoaded', () => initErrorPage())
