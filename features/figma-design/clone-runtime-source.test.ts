// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { latestCloneMeasurements } from './clone-runtime-source'
import type { CloneStageStore } from './clone-stage-store'
it('uses only a contiguous completed measurement revision and preserves earlier receipts', async () => {
  const original = { sourceDigest: 'original' },
    revised = { sourceDigest: 'revised' },
    read = vi.fn(async () => original),
    optional = vi.fn(async (key: string) =>
      key === 'measure:1' ? revised : null
    )
  const store = { read, optional } as unknown as CloneStageStore
  expect(await latestCloneMeasurements(store)).toEqual({
    data: revised,
    revision: 1,
    suffix: ':1'
  })
  expect(read).toHaveBeenCalledWith('measure', expect.anything())
  expect(optional.mock.calls.map((c) => c[0])).toEqual([
    'measure:1',
    'measure:2'
  ])
  expect(read).toHaveBeenCalledOnce()
})
