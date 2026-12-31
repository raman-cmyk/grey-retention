import { describe, expect, it } from 'vitest'
import {
  biggerDiscountWon,
  givenId,
  namesFirstOffer,
  offerEnd,
  runningWords,
  secondOffers,
  startProblem,
  waitingWords,
  winnerOf,
  type GivenOffer
} from './model'

const ids = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`)
const codes = [
  { id: ids[0]!, code: 'TEN', percent: 10 },
  { id: ids[1]!, code: 'TEN2', percent: 10 },
  { id: ids[2]!, code: 'SAVE15', percent: 15 }
]
const [ten, fifteen] = secondOffers({ mode: 'none' }, { codes }) as [
  GivenOffer,
  GivenOffer
]
const now = new Date('2026-12-30T12:00:00Z')

describe('two offers in one popup (POP-OFFER-TEST-001)', () => {
  it('offers only what reads differently from the live one', () => {
    expect(secondOffers({ mode: 'none' }, { codes }).map(givenId)).toEqual([
      ids[0],
      ids[2]
    ])
    expect(secondOffers(ten, { codes }).map(givenId)).toEqual([ids[2]])
  })

  it('says why a test cannot start, the first thing to fix first', () => {
    const ok = {
      status: 'published',
      revision: 3,
      publishedRevision: 3,
      klaviyoLive: false,
      choices: 1,
      canEdit: true
    }
    expect(startProblem(ok)).toBeNull()
    expect(startProblem({ ...ok, canEdit: false })).toBe('not_allowed')
    expect(startProblem({ ...ok, status: 'paused' })).toBe('off')
    expect(startProblem({ ...ok, klaviyoLive: true })).toBe('klaviyo')
    expect(startProblem({ ...ok, revision: 4 })).toBe('changed')
    expect(startProblem({ ...ok, choices: 0 })).toBe('no_offers')
  })

  it('finds the first offer still named in the second popup', () => {
    expect(namesFirstOffer(ten, fifteen, '<p>Want 10% off?</p>')).toBe(true)
    expect(namesFirstOffer(ten, fifteen, '<p>Get 15% off, 110% soft</p>')).toBe(
      false
    )
  })

  it('names the better offer, and none when the split was uneven or it is a tie', () => {
    const even = { viewsA: 700, viewsB: 700, signupsA: 30, signupsB: 60 }
    expect(
      offerEnd(
        { action: 'promote', probability: 0.99, lift: 1, reason: '' },
        even,
        'A',
        'B'
      )
    ).toEqual({ status: 'won', reason: 'B got more sign-ups.' })
    const few = { viewsA: 40, viewsB: 40, signupsA: 5, signupsB: 0 }
    for (const action of ['keep', 'stop'] as const)
      expect(
        offerEnd(
          { action, probability: 0.02, lift: -1, reason: '' },
          few,
          'A',
          'B'
        ).status
      ).toBe('stopped')
    expect(winnerOf('won', 0.99)).toBe('b')
    expect(winnerOf('lost', 0.01)).toBe('a')
    expect(winnerOf('lost', 0.6)).toBeNull()
    expect(winnerOf('stopped', 0.99)).toBeNull()
  })

  it('says what a running test waits for', () => {
    const startedAt = '2026-12-24T12:00:00Z'
    expect(waitingWords({ startedAt, viewsA: 200, viewsB: 180 }, now)).toBe(
      '180 of 500 visitors on each side'
    )
    expect(waitingWords({ startedAt, viewsA: 600, viewsB: 600 }, now)).toBe(
      '1 more day to be fair'
    )
    expect(runningWords('10% off', 'Free shipping', startedAt, now)).toBe(
      '10% off vs Free shipping, 6 days in'
    )
  })

  it('warns only when the bigger discount won', () => {
    const side = (percent?: number) => ({
      reward: percent ? { percent } : { label: 'Free shipping' },
      label: '',
      showCode: true
    })
    expect(biggerDiscountWon('b', side(10), side(15))).toBe(true)
    expect(biggerDiscountWon('a', side(10), side(15))).toBe(false)
    expect(biggerDiscountWon('b', side(10), side())).toBe(false)
    expect(biggerDiscountWon(null, side(10), side(15))).toBe(false)
  })
})
