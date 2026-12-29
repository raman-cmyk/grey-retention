import { expect, it } from 'vitest'
import type { HistorySnapshot } from '@/features/onboarding/history/facts'
import { withMadeSegments } from './made'

const history = {
  audiences: [{ id: 'Old', kind: 'segment', name: 'G | Engaged 90 Days' }]
} as unknown as HistorySnapshot
const db = (rows: unknown) => {
  const query: Record<string, unknown> = {}
  for (const step of ['select', 'eq', 'order']) query[step] = () => query
  query.limit = async () => {
    if (rows instanceof Error) throw rows
    return { data: rows }
  }
  return { from: () => query } as never
}
const row = (id: string, created_at: string, channel = 'email') => ({
  segment_id: id,
  name: id,
  channel,
  created_at
})

it('marks the described segments and adds those since the last read', async () => {
  const rows = [
    row('New', '2026-12-29T11:00:00+00:00'),
    row('Text', '2026-12-29T09:30:00+00:00', 'sms'),
    row('Deleted', '2026-12-20T09:00:00+00:00'),
    row('Old', '2026-12-01T09:00:00+00:00')
  ]
  const read = '2026-12-29T10:00:00.000Z'
  const { audiences } = await withMadeSegments(db(rows), 't', history, read)
  expect(audiences.map((a) => [a.id, a.name, a.made])).toEqual([
    ['Old', 'G | Engaged 90 Days', 'email'],
    ['New', 'New', 'email'],
    ['Text', 'Text', 'sms']
  ])
})

it('keeps the history as it is when the list cannot be read', async () => {
  const read = '2026-12-29T10:00:00.000Z'
  expect(await withMadeSegments(db(null), 't', history, read)).toBe(history)
  expect(
    await withMadeSegments(db(new Error('down')), 't', history, read)
  ).toBe(history)
})
