import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

type Options<T> = {
  /** Returns the file path; resolved lazily so app paths are ready. */
  path: () => string
  /** Validates parsed JSON, dropping anything that does not fit. */
  parse: (raw: unknown) => T
  /** Value used when the file is missing or unreadable. */
  fallback: () => T
}

function tempPathFor(file: string): string {
  return `${file}.${process.pid}.${randomUUID()}.tmp`
}

/**
 * A small JSON file store for main-process data.
 *
 * - Reads once, then serves from memory (the main process is the only writer).
 * - Updates are serialized through a queue, so concurrent changes never
 *   overwrite each other.
 * - Writes go to a temporary file that is renamed into place, so a crash in
 *   the middle of a write cannot leave a half-written file behind.
 * - A corrupt file is moved aside and replaced with the fallback value instead
 *   of breaking the feature that depends on it.
 */
export class JsonStore<T> {
  private cache: T | undefined
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly options: Options<T>) {}

  read(): Promise<T> {
    return this.enqueue(() => this.load())
  }

  update(mutate: (current: T) => T | Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const current = await this.load()
      const next = await mutate(current)

      // Returning the same value means "no change", so skip the disk write.
      if (next !== current) {
        await this.persist(next)
      }

      return next
    })
  }

  /** Writes synchronously; used while the app is quitting. */
  writeSync(value: T): void {
    const file = this.options.path()
    const temp = tempPathFor(file)

    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temp, JSON.stringify(value, null, 2), 'utf-8')
    renameSync(temp, file)
    this.cache = value
  }

  /** Forgets the in-memory copy; mainly for tests. */
  reset(): void {
    this.cache = undefined
    this.queue = Promise.resolve()
  }

  private enqueue<R>(task: () => Promise<R>): Promise<R> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => undefined)
    return run
  }

  private async load(): Promise<T> {
    if (this.cache !== undefined) return this.cache

    const file = this.options.path()

    try {
      const contents = await readFile(file, 'utf-8')
      this.cache = this.options.parse(JSON.parse(contents))
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code

      if (code !== 'ENOENT') {
        console.error(`Could not read ${file}; starting fresh.`, error)
        await rename(file, `${file}.corrupt-${Date.now()}`).catch(() => undefined)
      }

      this.cache = this.options.fallback()
    }

    return this.cache
  }

  private async persist(value: T): Promise<void> {
    const file = this.options.path()
    const temp = tempPathFor(file)

    await mkdir(dirname(file), { recursive: true })
    await writeFile(temp, JSON.stringify(value, null, 2), 'utf-8')
    await rename(temp, file)
    this.cache = value
  }
}
