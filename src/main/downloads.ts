import { app, dialog, shell } from 'electron'
import { existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { DownloadAction, DownloadInfo } from '../shared/types'
import { uniqueFileName } from './browser-utils'

type Tracked = { info: DownloadInfo; item: Electron.DownloadItem }
type Listener = (downloads: DownloadInfo[]) => void
type ConfirmOpen = (filename: string) => Promise<boolean>

const PROGRESS_THROTTLE_MS = 250

/** File types that can run code if the OS opens them. */
const DANGEROUS_EXTENSIONS = new Set([
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.com',
  '.scr',
  '.ps1',
  '.psm1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.hta',
  '.cpl',
  '.jar',
  '.apk',
  '.dmg',
  '.pkg',
  '.app',
  '.deb',
  '.rpm',
  '.run',
  '.sh',
  '.command',
  '.bin',
  '.dll',
  '.so',
  '.dylib',
  '.gadget',
  '.msc',
  '.msp',
  '.reg'
])

export function isDangerousDownloadName(filename: string): boolean {
  const base = filename.split(/[/\\]/).pop() ?? filename
  return DANGEROUS_EXTENSIONS.has(extname(base).toLowerCase())
}

async function confirmDangerousOpen(filename: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['Cancel', 'Open Anyway'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'Open this download?',
    message: `“${filename}” can run programs on this computer.`,
    detail: 'Only open downloads you trust. If you did not expect this file, cancel.'
  })

  return response === 1
}

/**
 * Saves downloads to the user's Downloads folder (without overwriting files)
 * and tracks their progress for the downloads panel.
 */
export class DownloadManager {
  private items = new Map<string, Tracked>()
  private listeners = new Set<Listener>()
  private sessions = new WeakSet<Electron.Session>()
  private reservedPaths = new Set<string>()
  private notifyTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly downloadsDir: () => string = () => app.getPath('downloads'),
    private readonly confirmOpen: ConfirmOpen = confirmDangerousOpen
  ) {}

  attach(session: Electron.Session): void {
    if (this.sessions.has(session)) return

    this.sessions.add(session)
    session.on('will-download', (_event, item) => this.track(item))
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  list(): DownloadInfo[] {
    return [...this.items.values()]
      .map(({ info }) => ({ ...info }))
      .sort((a, b) => b.startedAt - a.startedAt)
  }

  activeCount(): number {
    return [...this.items.values()].filter(
      ({ info }) => info.status === 'progressing' || info.status === 'paused'
    ).length
  }

  track(item: Electron.DownloadItem): DownloadInfo {
    const directory = this.downloadsDir()
    const filename = uniqueFileName(item.getFilename(), (candidate) => {
      const path = join(directory, candidate)
      return existsSync(path) || this.reservedPaths.has(path)
    })
    const savePath = join(directory, filename)

    this.reservedPaths.add(savePath)
    item.setSavePath(savePath)

    const info: DownloadInfo = {
      id: randomUUID(),
      filename,
      url: item.getURL(),
      savePath,
      receivedBytes: 0,
      totalBytes: item.getTotalBytes(),
      status: 'progressing',
      startedAt: Date.now()
    }

    this.items.set(info.id, { info, item })

    item.on('updated', (_event, state) => {
      info.receivedBytes = item.getReceivedBytes()
      info.totalBytes = item.getTotalBytes()
      info.status =
        state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
      this.scheduleNotify()
    })

    item.once('done', (_event, state) => {
      info.receivedBytes = item.getReceivedBytes()
      info.totalBytes = item.getTotalBytes()
      info.status = state
      this.reservedPaths.delete(savePath)
      this.notifyNow()
    })

    this.notifyNow()
    return { ...info }
  }

  async perform(id: string, action: DownloadAction): Promise<void> {
    const tracked = this.items.get(id)

    if (!tracked) throw new Error('Unknown download.')

    const { info, item } = tracked

    switch (action) {
      case 'open':
        if (info.status !== 'completed') throw new Error('The download has not finished.')
        if (isDangerousDownloadName(info.filename)) {
          const allowed = await this.confirmOpen(info.filename)
          if (!allowed) return
        }
        {
          const error = await shell.openPath(info.savePath)
          if (error) throw new Error(error)
        }
        return
      case 'show':
        shell.showItemInFolder(info.savePath)
        return
      case 'cancel':
        if (info.status === 'progressing' || info.status === 'paused') item.cancel()
        return
      case 'pause':
        if (info.status === 'progressing' && item.canResume()) item.pause()
        break
      case 'resume':
        if (item.canResume()) item.resume()
        break
      case 'remove':
        if (info.status === 'progressing' || info.status === 'paused') {
          throw new Error('Cancel the download before removing it.')
        }
        this.items.delete(id)
        break
    }

    this.notifyNow()
  }

  clearFinished(): void {
    for (const [id, { info }] of this.items) {
      if (info.status !== 'progressing' && info.status !== 'paused') this.items.delete(id)
    }

    this.notifyNow()
  }

  private scheduleNotify(): void {
    if (this.notifyTimer) return

    this.notifyTimer = setTimeout(() => this.notifyNow(), PROGRESS_THROTTLE_MS)
  }

  private notifyNow(): void {
    if (this.notifyTimer) {
      clearTimeout(this.notifyTimer)
      this.notifyTimer = null
    }

    const downloads = this.list()

    for (const listener of this.listeners) listener(downloads)
  }
}
