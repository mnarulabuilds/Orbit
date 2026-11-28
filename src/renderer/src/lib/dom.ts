/** Small DOM helpers shared by Orbit's UI pages. */

type ElementOptions = {
  className?: string
  text?: string
  title?: string
  attrs?: Record<string, string>
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  children: (Node | string)[] = []
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)

  if (options.className) element.className = options.className
  if (options.text !== undefined) element.textContent = options.text
  if (options.title) element.title = options.title

  for (const [name, value] of Object.entries(options.attrs ?? {})) {
    element.setAttribute(name, value)
  }

  element.append(...children)

  return element
}

export function button(
  label: string,
  onClick: (event: MouseEvent) => void,
  options: ElementOptions = {}
): HTMLButtonElement {
  const element = el('button', { text: label, ...options })
  element.type = 'button'
  element.addEventListener('click', onClick)
  return element
}

export function required<T extends Element>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector)

  if (!element) throw new Error(`Orbit UI element is missing: ${selector}`)

  return element
}

/** A site icon that falls back to a neutral glyph when it is missing or fails. */
export function siteIcon(url: string | null, className: string): HTMLElement {
  const fallback = (): HTMLElement =>
    el('span', {
      className: `${className} icon-fallback`,
      text: '◉',
      attrs: { 'aria-hidden': 'true' }
    })

  if (!url || !/^https:\/\//i.test(url)) return fallback()

  const image = el('img', { className, attrs: { alt: '', 'aria-hidden': 'true' } })
  image.referrerPolicy = 'no-referrer'
  image.src = url
  image.addEventListener('error', () => image.replaceWith(fallback()), { once: true })

  return image
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}
