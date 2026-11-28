import type { FindRequest, FindResult } from '../../../shared/types'
import { required } from '../lib/dom'

type FindActions = {
  find: (request: FindRequest) => void
  stopFind: () => void
}

export class FindBar {
  private readonly input: HTMLInputElement
  private readonly count: HTMLElement

  constructor(
    private readonly root: HTMLElement,
    private readonly actions: FindActions
  ) {
    this.input = required<HTMLInputElement>('#find-input', root)
    this.count = required('#find-count', root)

    this.input.addEventListener('input', () => this.search(true, false))
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        this.search(!event.shiftKey, true)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        this.hide()
      }
    })

    required('#find-next', root).addEventListener('click', () => this.search(true, true))
    required('#find-previous', root).addEventListener('click', () => this.search(false, true))
    required('#find-close', root).addEventListener('click', () => this.hide())
  }

  get isOpen(): boolean {
    return !this.root.hidden
  }

  show(): void {
    const wasOpen = this.isOpen
    this.root.hidden = false
    this.input.focus()
    this.input.select()

    if (!wasOpen && this.input.value) this.search(true, false)
  }

  /** Hides the bar and tells the main process to clear highlights. */
  hide(): void {
    if (!this.isOpen) return
    this.close()
    this.actions.stopFind()
  }

  /** Hides the bar without notifying, e.g. when the main process closed it. */
  close(): void {
    this.root.hidden = true
    this.count.textContent = ''
  }

  setResult(result: FindResult): void {
    if (!this.input.value) {
      this.count.textContent = ''
    } else if (result.matches === 0) {
      this.count.textContent = 'No results'
    } else {
      this.count.textContent = `${result.activeMatchOrdinal}/${result.matches}`
    }
  }

  private search(forward: boolean, findNext: boolean): void {
    this.actions.find({ text: this.input.value, forward, findNext })
  }
}
