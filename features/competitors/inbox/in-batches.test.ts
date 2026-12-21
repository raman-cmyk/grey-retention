import { describe, expect, it, vi } from 'vitest'
import { idsPerRead, readInBatches } from './in-batches'

const ids = (n: number) => Array.from({ length: n }, (_, i) => `id-${i}`)

describe('readInBatches', () => {
  it('reads at most 100 ids at a time and joins the rows in order', async () => {
    const read = vi.fn(async (batch: string[]) => ({
      data: batch.map((id) => ({ id })),
      error: null
    }))
    const result = await readInBatches(ids(230), read)
    expect(read.mock.calls.map(([batch]) => batch.length)).toEqual([
      idsPerRead,
      idsPerRead,
      30
    ])
    expect(result.data?.map((r) => r.id)).toEqual(ids(230))
    expect(result.error).toBeNull()
  })

  it('reads nothing without ids, and fails when any read fails', async () => {
    const none = vi.fn()
    expect(await readInBatches([], none)).toEqual({ data: [], error: null })
    expect(none).not.toHaveBeenCalled()
    const failing = await readInBatches(ids(150), async (batch) =>
      batch[0] === 'id-100'
        ? { data: null, error: { message: 'down' } }
        : { data: batch, error: null }
    )
    expect(failing).toEqual({ data: null, error: { message: 'down' } })
  })
})
