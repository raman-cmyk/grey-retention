// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ after: vi.fn() }))
vi.mock('next/server', () => ({ after: mocks.after }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => null }))
vi.mock('./readers', () => ({ routeMs: 60_000, runSourceReadings: vi.fn() }))

import { readStoreSoon, readWaiting } from './read-now'

const done = (reads: number) => ({
  state: 'done' as const,
  reads,
  failed: 0,
  paused: 0
})
const database = (...waiting: number[]) =>
  ({ rpc: async () => ({ data: waiting.shift() ?? 0, error: null }) }) as never

describe('reading the store right away (ONB-CLIENT-001)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('starts only with live readers', () => {
    readStoreSoon({} as NodeJS.ProcessEnv)
    expect(mocks.after).not.toHaveBeenCalled()
    readStoreSoon({ SITE_READER_MODE: 'live' } as never)
    expect(mocks.after).toHaveBeenCalledOnce()
  })

  it('runs again while reads wait, and stops when none do', async () => {
    const run = vi.fn(async () => done(1))
    await readWaiting(database(2, 1, 0), { run })
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('goes on after one read failed', async () => {
    const run = vi.fn(async () => ({ ...done(0), failed: 1 }))
    await readWaiting(database(1, 0), { run })
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('stops when a run read nothing or failed', async () => {
    const idle = vi.fn(async () => done(0))
    await readWaiting(database(5), { run: idle })
    expect(idle).toHaveBeenCalledOnce()
    const failed = vi.fn(async () => ({ state: 'failed' as const, code: 'x' }))
    await readWaiting(database(5), { run: failed })
    expect(failed).toHaveBeenCalledOnce()
  })

  it('never starts a run that may not end inside the page’s limit', async () => {
    let time = 0
    const run = vi.fn(async () => ((time += 60_000), done(1)))
    await readWaiting(database(9, 9, 9, 9, 9, 9), { run, now: () => time })
    expect(run).toHaveBeenCalledTimes(4)
    expect(time).toBeLessThanOrEqual(300_000)
  })

  it('never throws: the schedule still reads what waits', async () => {
    await expect(
      readWaiting(database(1), {
        run: async () => {
          throw new Error('down')
        }
      })
    ).resolves.toBeUndefined()
  })
})
