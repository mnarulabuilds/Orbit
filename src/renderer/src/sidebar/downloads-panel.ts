import type { DownloadAction, DownloadInfo } from '../../../shared/types'
import { button, el } from '../lib/dom'
import { formatBytes, pluralize } from '../lib/format'
import type { Panel, PanelContext } from './panel'

function statusText(download: DownloadInfo): string {
  const received = formatBytes(download.receivedBytes)
  const total = download.totalBytes > 0 ? formatBytes(download.totalBytes) : null

  switch (download.status) {
    case 'progressing':
      return total ? `${received} of ${total}` : received
    case 'paused':
      return `Paused — ${total ? `${received} of ${total}` : received}`
    case 'completed':
      return total ?? received
    case 'cancelled':
      return 'Cancelled'
    case 'interrupted':
      return 'Failed'
  }
}

function actionsFor(download: DownloadInfo): [string, DownloadAction][] {
  switch (download.status) {
    case 'progressing':
      return [
        ['Pause', 'pause'],
        ['Cancel', 'cancel']
      ]
    case 'paused':
      return [
        ['Resume', 'resume'],
        ['Cancel', 'cancel']
      ]
    case 'completed':
      return [
        ['Open', 'open'],
        ['Show in folder', 'show'],
        ['Remove', 'remove']
      ]
    default:
      return [['Remove', 'remove']]
  }
}

export function createDownloadsPanel({ api, setSubtitle }: PanelContext): Panel {
  let downloads: DownloadInfo[] = []
  let visible = false

  const clearFinished = button(
    'Clear finished',
    () => {
      void api.clearFinishedDownloads().catch((error: unknown) => {
        console.error('Failed to clear downloads:', error)
      })
    },
    { className: 'text-button' }
  )
  const list = el('div', { className: 'item-list' })
  const empty = el('p', {
    className: 'empty',
    text: 'Files you download are saved to your Downloads folder and listed here.'
  })
  const error = el('p', { className: 'panel-error', attrs: { role: 'alert' } })
  error.hidden = true
  const element = el('section', { className: 'panel-section' }, [
    el('div', { className: 'panel-actions' }, [el('span'), clearFinished]),
    error,
    list,
    empty
  ])

  function perform(id: string, action: DownloadAction): void {
    error.hidden = true
    void api.downloadAction(id, action).catch((reason: unknown) => {
      error.textContent = reason instanceof Error ? reason.message : 'That didn’t work.'
      error.hidden = false
    })
  }

  function render(): void {
    const active = downloads.filter(
      (download) => download.status === 'progressing' || download.status === 'paused'
    ).length

    setSubtitle(
      active ? `${pluralize(active, 'download')} in progress` : 'Saved to your Downloads folder'
    )
    clearFinished.disabled = downloads.length === active
    empty.hidden = downloads.length > 0

    list.replaceChildren(
      ...downloads.map((download) => {
        const percent =
          download.totalBytes > 0
            ? Math.min(100, Math.round((download.receivedBytes / download.totalBytes) * 100))
            : null
        const progress = el('progress', {
          className: 'download-progress',
          attrs: { max: '100', 'aria-label': `${download.filename} progress` }
        })

        if (percent !== null) progress.value = percent
        progress.hidden = download.status !== 'progressing' && download.status !== 'paused'

        return el('article', { className: `download ${download.status}` }, [
          el('div', { className: 'item-title', text: download.filename, title: download.savePath }),
          el('div', { className: 'item-url', text: statusText(download) }),
          progress,
          el(
            'div',
            { className: 'download-actions' },
            actionsFor(download).map(([label, action]) =>
              button(label, () => perform(download.id, action), { className: 'link-button' })
            )
          )
        ])
      })
    )
  }

  api.on('downloads:changed', (next) => {
    downloads = next
    if (visible) render()
  })

  return {
    title: 'Downloads',
    element,
    show: () => {
      visible = true
      void api
        .getDownloads()
        .then((next) => {
          downloads = next
          render()
        })
        .catch((reason: unknown) => console.error('Failed to load downloads:', reason))
    },
    hide: () => {
      visible = false
    }
  }
}
