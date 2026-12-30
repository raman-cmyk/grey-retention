import { describe, expect, it } from 'vitest'
import type { CampaignCard } from './contracts'
import { applyMoves } from './move-cards'

const card = (patch: Partial<CampaignCard> = {}): CampaignCard => ({
  id: 'one',
  title: 'Launch',
  channel: 'email_design',
  state: 'scheduled',
  date: '2099-04-03',
  time: '10:00',
  subject: 'Launch',
  html: null,
  text: null,
  href: '/plan/email/one',
  move: { kind: 'provider', live: true },
  ...patch
})
const move = (patch: object = {}) =>
  ({
    card_id: 'one',
    kind: 'provider',
    state: 'moved',
    day: '2099-04-07',
    to_at: '2099-04-07T10:00:00Z',
    updated_at: '2099-04-01T10:00:00Z',
    ...patch
  }) as Parameters<typeof applyMoves>[1][number]
const apply = (
  c: CampaignCard,
  m: ReturnType<typeof move>,
  syncedAt: string | null = '2099-04-01T09:00:00Z'
) => {
  applyMoves([c], [m], { timezone: 'UTC', syncedAt })
  return c
}

describe('moved campaigns on the calendar', () => {
  it('shows the new day while Klaviyo is still busy, and offers no second move', () => {
    expect(apply(card(), move({ state: 'reverting' }))).toMatchObject({
      date: '2099-04-07',
      state: 'working',
      moving: true,
      move: undefined
    })
  })
  it('keeps the new day until Klaviyo is read again, then believes Klaviyo', () => {
    expect(apply(card(), move()).date).toBe('2099-04-07')
    expect(apply(card(), move(), '2099-04-01T12:00:00Z').date).toBe(
      '2099-04-03'
    )
  })
  it('does not show a stopped move as scheduled', () => {
    expect(apply(card(), move({ state: 'stopped' }))).toMatchObject({
      state: 'failed',
      statusLabel: 'Check it in Klaviyo'
    })
  })
  it('places a draft, but not one that was scheduled since', () => {
    const placed = move({ state: 'placed', kind: 'build' })
    expect(
      apply(
        card({ state: 'ready', move: { kind: 'build', live: false } }),
        placed
      ).date
    ).toBe('2099-04-07')
    expect(
      apply(card({ move: { kind: 'build', live: true } }), placed).date
    ).toBe('2099-04-03')
  })
  it('never moves a sent campaign', () => {
    expect(apply(card({ state: 'sent', move: undefined }), move()).date).toBe(
      '2099-04-03'
    )
  })
})
