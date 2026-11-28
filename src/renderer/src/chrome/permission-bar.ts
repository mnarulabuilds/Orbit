import type { PermissionPrompt } from '../../../shared/types'
import { required } from '../lib/dom'

type Respond = (id: string, allow: boolean, remember: boolean) => void

/** Asks about one pending permission request at a time. */
export class PermissionBar {
  private current: PermissionPrompt | null = null
  private readonly text: HTMLElement
  private readonly remember: HTMLInputElement

  constructor(
    private readonly root: HTMLElement,
    respond: Respond
  ) {
    this.text = required('#permission-text', root)
    this.remember = required<HTMLInputElement>('#permission-remember', root)

    const answer = (allow: boolean): void => {
      if (this.current) respond(this.current.id, allow, this.remember.checked)
    }

    required('#permission-allow', root).addEventListener('click', () => answer(true))
    required('#permission-block', root).addEventListener('click', () => answer(false))
  }

  render(prompts: PermissionPrompt[]): void {
    const next = prompts[0] ?? null
    const changed = next?.id !== this.current?.id

    this.current = next
    this.root.hidden = !next

    if (!next || !changed) return

    const more = prompts.length > 1 ? ` (+${prompts.length - 1} more)` : ''
    this.text.replaceChildren()

    const origin = document.createElement('strong')
    origin.textContent = next.origin

    this.text.append(origin, ` wants to ${next.description}${more}`)
    this.remember.checked = true
  }
}
