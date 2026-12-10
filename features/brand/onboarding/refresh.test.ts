// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { queueBrandRefresh, refreshEvery, refreshLimit } from './refresh'

type Db = Parameters<typeof queueBrandRefresh>[0]

describe('queueBrandRefresh', () => {
  it('refreshes every brand source weekly, including products', () => {
    expect(Object.keys(refreshEvery)).toHaveLength(5)
    expect(Object.values(refreshEvery)).toEqual(Array(5).fill('week'))
  })

  it('asks the database for the reads due again, as the worker', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const rpc = vi.fn(async () => ({ data: 3, error: null }))
    expect(await queueBrandRefresh({ rpc } as unknown as Db)).toBe(3)
    expect(rpc).toHaveBeenCalledWith('queue_brand_refresh', {
      lim: refreshLimit
    })
  })

  it('counts a refused or failed call as none and never throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const refused = vi.fn(async () => ({
      data: null,
      error: { code: '42501' }
    }))
    expect(await queueBrandRefresh({ rpc: refused } as unknown as Db)).toBe(0)
    const down = vi.fn(async () => {
      throw new Error('network')
    })
    expect(await queueBrandRefresh({ rpc: down } as unknown as Db)).toBe(0)
  })
})
