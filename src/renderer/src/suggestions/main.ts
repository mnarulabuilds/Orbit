import './suggestions.css'

import type { SuggestionKind, SuggestionsState } from '../../../shared/types'
import { el, required } from '../lib/dom'

const ICONS: Record<SuggestionKind, string> = {
  search: '⌕',
  url: '↗',
  bookmark: '★',
  history: '◷'
}

export function initSuggestions(): void {
  const api = window.orbit
  const list = required<HTMLUListElement>('#suggestions')

  function render(state: SuggestionsState): void {
    list.replaceChildren(
      ...state.items.map((item, index) => {
        const secondary =
          item.kind === 'search' ? 'Search' : item.kind === 'url' ? 'Open address' : item.url

        const row = el(
          'li',
          {
            className: `suggestion${index === state.selectedIndex ? ' selected' : ''}`,
            attrs: {
              role: 'option',
              'aria-selected': String(index === state.selectedIndex),
              'data-kind': item.kind
            }
          },
          [
            el('span', {
              className: 'suggestion-icon',
              text: ICONS[item.kind],
              attrs: { 'aria-hidden': 'true' }
            }),
            el('span', { className: 'suggestion-title', text: item.title || item.url }),
            el('span', { className: 'suggestion-detail', text: secondary })
          ]
        )

        // mousedown fires before the address field loses focus and hides us.
        row.addEventListener('mousedown', (event) => {
          event.preventDefault()
          api.openURL(
            item.url,
            event.button === 1 || event.metaKey || event.ctrlKey ? 'new-tab' : 'current'
          )
        })

        return row
      })
    )
  }

  api.on('suggestions:state', render)
}

window.addEventListener('DOMContentLoaded', initSuggestions)
