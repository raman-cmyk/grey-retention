import { describe, expect, it } from 'vitest'
import type { AudiencesView } from '@/features/audiences/read-model'
import { uncounted } from './uncounted'

const none = {
  signedUp: null,
  left: null,
  first: null,
  repeat: null,
  subscribers: null,
  best: null,
  leaving: null,
  lost: null
}
const ready = (
  people: Partial<Record<keyof typeof none, number>>,
  more: { stale?: string; window?: { complete: boolean } } = {}
) =>
  ({
    state: 'ready',
    sample: false,
    refreshing: false,
    ...(more.stale ? { stale: more.stale } : {}),
    insights: {
      people: { ...none, ...people },
      ...(more.window ? { window: more.window } : {})
    }
  }) as unknown as AudiencesView

describe('why the journey shows no people (FLOW-JOURNEY-001)', () => {
  it('says nothing once the customers are counted, even when nobody is there', () => {
    expect(uncounted(ready({ first: 0 }), false)).toBeNull()
    expect(uncounted({ state: 'reading' }, false)).toBeNull()
  })

  it('gives the reason when only the subscribers could be counted', () => {
    expect(
      uncounted(
        ready({ subscribers: 5 }, { window: { complete: false } }),
        false
      )
    ).toMatch(/could not read all of your orders in time$/)
    expect(uncounted(ready({}), false)).toBe(
      'Your customers are not counted yet'
    )
  })

  it('says why Klaviyo could not be read, and that old numbers are old', () => {
    expect(
      uncounted(
        { state: 'unavailable', reason: 'Klaviyo is busy.', retry: true },
        false
      )
    ).toBe('Your customers are not counted yet. Klaviyo is busy.')
    expect(
      uncounted(ready({ first: 3 }, { stale: 'Klaviyo is busy.' }), false)
    ).toBe('These numbers are from an earlier count. Klaviyo is busy.')
  })
})
