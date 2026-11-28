import type { AnchorRect, Suggestion, SuggestionsState } from '../../../shared/types'

type AddressActions = {
  navigate: (input: string) => void
  openURL: (url: string) => void
  querySuggestions: (text: string, anchor: AnchorRect) => void
  selectSuggestion: (index: number) => void
  hideSuggestions: () => void
}

/** How long to wait after blur before closing suggestions, so clicks land. */
export const BLUR_HIDE_DELAY_MS = 150

/**
 * The address field: shows the current page address, offers suggestions while
 * typing, and supports arrow-key selection like other browsers.
 */
export class AddressBar {
  private url = ''
  private typed = ''
  private suggestions: SuggestionsState = { items: [], selectedIndex: -1 }
  private blurTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly form: HTMLFormElement,
    private readonly input: HTMLInputElement,
    private readonly actions: AddressActions
  ) {
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      this.commit()
    })

    input.addEventListener('input', () => {
      this.typed = input.value
      this.actions.querySuggestions(this.typed, this.anchor())
    })

    input.addEventListener('keydown', (event) => this.handleKey(event))

    input.addEventListener('focus', () => {
      if (this.blurTimer) clearTimeout(this.blurTimer)
      input.select()
    })

    input.addEventListener('blur', () => {
      this.blurTimer = setTimeout(() => {
        this.blurTimer = null
        this.actions.hideSuggestions()
        if (!this.isEditing()) this.input.value = this.url
      }, BLUR_HIDE_DELAY_MS)
    })
  }

  private isEditing(): boolean {
    return document.activeElement === this.input
  }

  private anchor(): AnchorRect {
    const rect = this.form.getBoundingClientRect()
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
  }

  /** Updates the displayed address unless the user is typing. */
  setURL(url: string): void {
    this.url = url
    if (!this.isEditing()) this.input.value = url
  }

  focus(): void {
    this.input.focus()
    this.input.select()
  }

  setSuggestions(state: SuggestionsState): void {
    this.suggestions = state
    this.input.setAttribute('aria-expanded', String(state.items.length > 0))

    const selected = this.selected()

    if (selected) {
      this.input.value = selected.kind === 'search' ? selected.title : selected.url
    } else if (this.isEditing() && state.items.length > 0) {
      this.input.value = this.typed
    }
  }

  private selected(): Suggestion | undefined {
    return this.suggestions.items[this.suggestions.selectedIndex]
  }

  private handleKey(event: KeyboardEvent): void {
    const count = this.suggestions.items.length

    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count > 0) {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      // -1 means "back to what was typed".
      const next = ((this.suggestions.selectedIndex + 1 + step + count + 1) % (count + 1)) - 1
      this.actions.selectSuggestion(next)
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()

      if (count > 0) {
        this.actions.hideSuggestions()
        this.input.value = this.typed
      } else {
        this.input.value = this.url
        this.input.blur()
      }
    }
  }

  private commit(): void {
    const selected = this.selected()

    if (selected) {
      this.actions.openURL(selected.url)
    } else {
      this.actions.navigate(this.input.value)
    }

    this.actions.hideSuggestions()
    this.typed = ''
    this.input.blur()
  }
}
