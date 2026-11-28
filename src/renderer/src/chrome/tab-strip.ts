import type { TabInfo } from '../../../shared/types'
import { el, siteIcon } from '../lib/dom'

type TabActions = {
  switchTab: (id: string) => void
  closeTab: (id: string) => void
  moveTab: (id: string, toIndex: number) => void
  showTabMenu: (id: string) => void
  newTab: () => void
}

type TabView = {
  info: TabInfo
  root: HTMLDivElement
  button: HTMLButtonElement
  icon: HTMLElement
  title: HTMLSpanElement
  spinner: HTMLSpanElement
  close: HTMLButtonElement
}

const DRAG_TYPE = 'application/x-orbit-tab'

/**
 * Renders the tab strip. Tabs are keyed by ID and updated in place, so a
 * state update only touches the parts of the DOM that changed.
 */
export class TabStrip {
  private views = new Map<string, TabView>()
  private order: string[] = []

  constructor(
    private readonly container: HTMLElement,
    private readonly actions: TabActions
  ) {
    container.addEventListener('dblclick', (event) => {
      if (event.target === container) actions.newTab()
    })

    container.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types.includes(DRAG_TYPE)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      this.showDropTarget(this.dropIndex(event.clientX))
    })

    container.addEventListener('dragleave', (event) => {
      if (event.target === container) this.showDropTarget(null)
    })

    container.addEventListener('drop', (event) => {
      const id = event.dataTransfer?.getData(DRAG_TYPE)
      this.showDropTarget(null)

      if (!id) return

      event.preventDefault()
      const from = this.order.indexOf(id)
      let index = this.dropIndex(event.clientX)

      // Dropping after the dragged tab's own position shifts everything left.
      if (from !== -1 && index > from) index -= 1

      if (index !== from) actions.moveTab(id, index)
    })
  }

  render(tabs: TabInfo[]): void {
    const nextIds = tabs.map((tab) => tab.id)

    for (const [id, view] of this.views) {
      if (!nextIds.includes(id)) {
        view.root.remove()
        this.views.delete(id)
      }
    }

    for (const tab of tabs) {
      const view = this.views.get(tab.id)

      if (view) {
        this.update(view, tab)
      } else {
        this.views.set(tab.id, this.create(tab))
      }
    }

    const orderChanged =
      nextIds.length !== this.order.length || nextIds.some((id, index) => this.order[index] !== id)

    if (orderChanged) {
      // append() moves existing nodes, so this reorders without recreating.
      this.container.append(...nextIds.map((id) => this.views.get(id)!.root))
      this.order = nextIds
    }
  }

  private create(tab: TabInfo): TabView {
    const icon = siteIcon(tab.favicon, 'tab-favicon')
    const title = el('span', { className: 'tab-title-text', text: tab.title })
    const button = el(
      'button',
      { className: 'tab-title', attrs: { role: 'tab', type: 'button' } },
      [icon, title]
    )
    const spinner = el('span', {
      className: 'tab-loading',
      attrs: { role: 'progressbar', 'aria-label': 'Loading' }
    })
    const close = el('button', {
      className: 'tab-close',
      text: '×',
      title: 'Close tab',
      attrs: { type: 'button' }
    })
    const root = el('div', { className: 'tab', attrs: { draggable: 'true', 'data-id': tab.id } }, [
      button,
      spinner,
      close
    ])

    const id = tab.id

    button.addEventListener('click', () => this.actions.switchTab(id))
    close.addEventListener('click', (event) => {
      event.stopPropagation()
      this.actions.closeTab(id)
    })
    root.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault()
        this.actions.closeTab(id)
      }
    })
    root.addEventListener('mousedown', (event) => {
      // Stop middle-click autoscroll from starting.
      if (event.button === 1) event.preventDefault()
    })
    root.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      this.actions.showTabMenu(id)
    })
    root.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData(DRAG_TYPE, id)
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
      root.classList.add('dragging')
    })
    root.addEventListener('dragend', () => {
      root.classList.remove('dragging')
      this.showDropTarget(null)
    })

    const view: TabView = { info: tab, root, button, icon, title, spinner, close }
    this.update(view, tab, true)
    return view
  }

  private update(view: TabView, tab: TabInfo, force = false): void {
    const previous = view.info
    view.info = tab

    if (force || previous.title !== tab.title || previous.isPinned !== tab.isPinned) {
      const label = tab.title || 'New Tab'
      view.title.textContent = label
      view.button.title = tab.isPinned ? label : ''
      view.close.setAttribute('aria-label', `Close ${label}`)
      view.button.setAttribute('aria-label', label)
    }

    if (force || previous.isActive !== tab.isActive) {
      view.root.classList.toggle('active', tab.isActive)
      view.button.setAttribute('aria-selected', String(tab.isActive))
    }

    if (force || previous.isPinned !== tab.isPinned) {
      view.root.classList.toggle('pinned', tab.isPinned)
    }

    if (force || previous.isLoading !== tab.isLoading) {
      view.spinner.hidden = !tab.isLoading
    }

    if (!force && previous.favicon !== tab.favicon) {
      const icon = siteIcon(tab.favicon, 'tab-favicon')
      view.icon.replaceWith(icon)
      view.icon = icon
    }
  }

  private dropIndex(clientX: number): number {
    const tabs = this.order.map((id) => this.views.get(id)!.root)
    const index = tabs.findIndex((tab) => {
      const rect = tab.getBoundingClientRect()
      return clientX < rect.left + rect.width / 2
    })

    return index === -1 ? tabs.length : index
  }

  private showDropTarget(index: number | null): void {
    this.order.forEach((id, position) => {
      const root = this.views.get(id)!.root
      root.classList.toggle('drop-before', index === position)
      root.classList.toggle(
        'drop-after',
        index === this.order.length && position === this.order.length - 1
      )
    })
  }
}
