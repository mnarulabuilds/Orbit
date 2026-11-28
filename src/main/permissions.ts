import { randomUUID } from 'node:crypto'
import type { PermissionDecision, PermissionPrompt, SitePermission } from '../shared/types'
import {
  classifyPermission,
  describePermission,
  permissionKey,
  webOrigin
} from './permission-policy'

/** Where a request came from: the window that owns the tab, if any. */
export type PermissionOwner<W> = { window: W; isPrivate: boolean } | null

type Pending<W> = {
  prompt: PermissionPrompt
  window: W
  contents: Electron.WebContents
  isPrivate: boolean
  callback: (granted: boolean) => void
}

export type PermissionStorage = {
  load: () => Promise<SitePermission[]>
  save: (origin: string, permission: string, decision: PermissionDecision) => Promise<void>
}

type RequestDetails = { requestingUrl?: string; mediaTypes?: string[] }
type CheckDetails = { requestingUrl?: string; mediaType?: string }

const decisionKey = (origin: string, permission: string): string => `${origin}|${permission}`

/**
 * Asks the user about sensitive permissions, site by site.
 *
 * Requests only count when they come from a web page in a tab. Decisions the
 * user asks Orbit to remember are saved, except in private windows, where they
 * last until the window's session ends.
 */
export class PermissionController<W> {
  private pending: Pending<W>[] = []
  private saved = new Map<string, PermissionDecision>()
  private privateDecisions = new WeakMap<Electron.Session, Map<string, PermissionDecision>>()
  private sessions = new WeakSet<Electron.Session>()

  constructor(
    private readonly lookup: (contents: Electron.WebContents) => PermissionOwner<W>,
    private readonly storage: PermissionStorage,
    private readonly publish: (window: W) => void
  ) {}

  async load(): Promise<void> {
    this.saved.clear()

    for (const entry of await this.storage.load()) {
      this.saved.set(decisionKey(entry.origin, entry.permission), entry.decision)
    }
  }

  /** Keeps the in-memory copy in sync after a decision is removed in settings. */
  forget(origin: string, permission: string): void {
    this.saved.delete(decisionKey(origin, permission))
  }

  attach(session: Electron.Session, isPrivate: boolean): void {
    if (this.sessions.has(session)) return

    this.sessions.add(session)

    if (isPrivate) this.privateDecisions.set(session, new Map())

    session.setPermissionRequestHandler((contents, permission, callback, details) => {
      this.request(contents, permission, callback, details as RequestDetails)
    })

    session.setPermissionCheckHandler((contents, permission, requestingOrigin, details) =>
      this.check(contents, permission, requestingOrigin, details as CheckDetails)
    )
  }

  private decisionsFor(
    contents: Electron.WebContents | null,
    isPrivate: boolean
  ): Map<string, PermissionDecision> | undefined {
    return isPrivate && contents ? this.privateDecisions.get(contents.session) : undefined
  }

  private storedDecision(
    contents: Electron.WebContents | null,
    isPrivate: boolean,
    origin: string,
    key: string
  ): PermissionDecision | null {
    const privateMap = this.decisionsFor(contents, isPrivate)
    const id = decisionKey(origin, key)

    return privateMap?.get(id) ?? this.saved.get(id) ?? null
  }

  request(
    contents: Electron.WebContents | null,
    permission: string,
    callback: (granted: boolean) => void,
    details: RequestDetails = {}
  ): void {
    const owner = contents ? this.lookup(contents) : null
    const origin = webOrigin(details.requestingUrl ?? contents?.getURL())
    const policy = classifyPermission(permission)

    if (!contents || !owner || !origin || policy === 'deny') return callback(false)
    if (policy === 'allow') return callback(true)

    const key = permissionKey(permission, details.mediaTypes)
    const stored = this.storedDecision(contents, owner.isPrivate, origin, key)

    if (stored) return callback(stored === 'allow')

    this.pending.push({
      prompt: { id: randomUUID(), origin, permission: key, description: describePermission(key) },
      window: owner.window,
      contents,
      isPrivate: owner.isPrivate,
      callback
    })
    this.publish(owner.window)
  }

  check(
    contents: Electron.WebContents | null,
    permission: string,
    requestingOrigin: string,
    details: CheckDetails = {}
  ): boolean {
    const owner = contents ? this.lookup(contents) : null
    const origin = webOrigin(requestingOrigin) ?? webOrigin(details.requestingUrl)
    const policy = classifyPermission(permission)

    if (!owner || !origin || policy === 'deny') return false
    if (policy === 'allow') return true

    const isPrivate = owner.isPrivate

    if (permission === 'media') {
      const type =
        details.mediaType === 'video' || details.mediaType === 'audio' ? details.mediaType : null
      const keys = type ? [`media:${type}`, 'media:audio+video'] : ['media:audio+video']
      return keys.some((key) => this.storedDecision(contents, isPrivate, origin, key) === 'allow')
    }

    return this.storedDecision(contents, isPrivate, origin, permission) === 'allow'
  }

  prompts(window: W): PermissionPrompt[] {
    return this.pending.filter((entry) => entry.window === window).map((entry) => entry.prompt)
  }

  async respond(window: W, id: string, allow: boolean, remember: boolean): Promise<void> {
    const entry = this.pending.find((item) => item.prompt.id === id && item.window === window)

    if (!entry) return

    this.pending = this.pending.filter((item) => item !== entry)
    entry.callback(allow)
    this.publish(window)

    if (!remember) return

    const decision: PermissionDecision = allow ? 'allow' : 'deny'
    const { origin, permission } = entry.prompt

    if (entry.isPrivate) {
      const map = this.decisionsFor(entry.contents.isDestroyed() ? null : entry.contents, true)
      map?.set(decisionKey(origin, permission), decision)
      return
    }

    this.saved.set(decisionKey(origin, permission), decision)
    await this.storage.save(origin, permission, decision)
  }

  /** Denies and drops prompts from a tab that navigated away or closed. */
  cancelFor(contents: Electron.WebContents): void {
    const cancelled = this.pending.filter((entry) => entry.contents === contents)

    if (cancelled.length === 0) return

    this.pending = this.pending.filter((entry) => entry.contents !== contents)

    for (const entry of cancelled) entry.callback(false)
    for (const window of new Set(cancelled.map((entry) => entry.window))) this.publish(window)
  }
}
