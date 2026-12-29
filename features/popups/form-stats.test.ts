import { describe, expect, it, vi } from 'vitest'
import { keptFormStats, type FormStats } from './form-stats'

const numbers = (id: string) =>
  new Map<string, FormStats>([[id, { views: 5, submissions: 1 }]])

describe('keptFormStats', () => {
  it('asks Klaviyo once a minute per store', async () => {
    const read = vi.fn(async () => numbers('A'))
    await keptFormStats('store-1', ['A', 'B'], read, 0)
    expect(await keptFormStats('store-1', ['A'], read, 59_000)).toEqual(
      numbers('A')
    )
    expect(read).toHaveBeenCalledTimes(1)
    await keptFormStats('store-1', ['A'], read, 60_000)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('never answers one store with the numbers of another, or a new form', async () => {
    const read = vi.fn(async (ids: string[]) => numbers(ids[0]!))
    await keptFormStats('store-2', ['A'], read, 0)
    expect(await keptFormStats('store-3', ['A'], read, 1)).toEqual(numbers('A'))
    await keptFormStats('store-2', ['C'], read, 2)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('does not keep an empty answer or a failure', async () => {
    const read = vi
      .fn<(ids: string[]) => Promise<Map<string, FormStats>>>()
      .mockResolvedValueOnce(new Map())
      .mockRejectedValueOnce(new Error('no answer'))
      .mockResolvedValue(numbers('A'))
    await keptFormStats('store-4', ['A'], read, 0)
    await expect(keptFormStats('store-4', ['A'], read, 1)).rejects.toThrow()
    expect(await keptFormStats('store-4', ['A'], read, 2)).toEqual(numbers('A'))
  })
})
