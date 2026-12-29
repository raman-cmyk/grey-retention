import { expect, it, vi } from 'vitest'
import type { HistorySnapshot } from '@/features/onboarding/history/facts'
import { withMadeSegments } from './made'

const history = {
  audiences: [{ id: 'Old', kind: 'segment', name: 'G | Engaged 90 Days' }]
} as unknown as HistorySnapshot
const db = (rows: unknown, gt = vi.fn()) => {
  const query: Record<string, unknown> = {}
  for (const step of ['select', 'eq', 'order']) query[step] = () => query
  query.gt = (...args: unknown[]) => (gt(...args), query)
  query.limit = async () => {
    if (rows instanceof Error) throw rows
    return { data: rows }
  }
  return { from: () => query } as never
}

it('adds the new segments once, and only those since the last read', async () => {
  const gt = vi.fn()
  const rows = [
    { segment_id: 'Old', name: 'Other name' },
    { segment_id: 'New', name: 'Repeat buyers · Engaged 90 days' }
  ]
  const read = '2026-12-29T10:00:00.000Z'
  const { audiences } = await withMadeSegments(db(rows, gt), 't', history, read)
  expect(audiences.map((a) => a.name)).toEqual([
    'G | Engaged 90 Days',
    'Repeat buyers · Engaged 90 days'
  ])
  expect(gt).toHaveBeenCalledWith('created_at', '2026-12-29T09:00:00.000Z')
})

it('keeps the history as it is when the list cannot be read', async () => {
  const read = '2026-12-29T10:00:00.000Z'
  expect(await withMadeSegments(db(null), 't', history, read)).toBe(history)
  expect(
    await withMadeSegments(db(new Error('down')), 't', history, read)
  ).toBe(history)
})
