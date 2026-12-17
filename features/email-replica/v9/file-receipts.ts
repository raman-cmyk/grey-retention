import { createHash, randomUUID } from 'node:crypto'
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { V9PromptInput } from './prompts'
import type { V9Receipts } from './run'

/** Private worker volume. Atomic publication means another worker never
 * interprets a partial write as a missing dispatch or completed response. */
export class V9FileReceipts implements V9Receipts {
  constructor(private readonly directory: string) {}

  private files(key: string) {
    const name = createHash('sha256').update(key).digest('hex')
    return {
      started: join(this.directory, name + '.input.json'),
      completed: join(this.directory, name + '.output.json')
    }
  }

  private async publish(path: string, value: unknown) {
    const temporary = path + '.' + randomUUID() + '.tmp'
    await writeFile(temporary, JSON.stringify(value), {
      flag: 'wx',
      mode: 0o600
    })
    try {
      await link(temporary, path)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
      throw error
    } finally {
      await unlink(temporary)
    }
  }

  async begin(
    key: string,
    digest: string,
    input: V9PromptInput
  ): ReturnType<V9Receipts['begin']> {
    await mkdir(this.directory, { mode: 0o700, recursive: true })
    const files = this.files(key)
    if (
      await this.publish(files.started, {
        key,
        digest,
        input,
        startedAt: new Date().toISOString()
      })
    )
      return { state: 'claimed' }
    const started = JSON.parse(await readFile(files.started, 'utf8')) as {
      key: string
      digest: string
    }
    if (started.key !== key || started.digest !== digest)
      return {
        state: 'blocked',
        reason: 'The saved prompt inputs changed during this design.'
      }
    try {
      return JSON.parse(await readFile(files.completed, 'utf8')) as Awaited<
        ReturnType<V9Receipts['begin']>
      >
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return { state: 'started' }
    }
  }

  async finish(key: string, result: Parameters<V9Receipts['finish']>[1]) {
    const files = this.files(key)
    const started = JSON.parse(await readFile(files.started, 'utf8')) as {
      startedAt: string
    }
    if (
      !(await this.publish(files.completed, {
        ...result,
        finishedAt: new Date().toISOString(),
        durationMs: Date.now() - Date.parse(started.startedAt)
      }))
    )
      throw new Error('The model attempt already has a saved outcome.')
  }
}
