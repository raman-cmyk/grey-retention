import { describe, expect, it } from 'vitest'
import {
  evaluateNeeds,
  needDefinitions,
  needKeys,
  needsSummary,
  storeLineSilentDays,
  surfaceStatus,
  surfaces,
  type Need,
  type NeedFacts,
  type NeedKey,
  type NeedState
} from './registry'

const now = Date.parse('2026-12-28T12:00:00Z')
const day = 86_400_000
const ready: NeedFacts = {
  klaviyo: { state: 'working', chatEnded: false },
  website: { domain: 'cedarlane.example', confirmed: true, reading: false },
  offerLimit: { percent: 20 },
  products: { showable: 4, withPhoto: 4, stockKnown: 4, reading: false },
  logo: { onLight: true, onDark: true, reading: false },
  colors: { count: 3, reading: false },
  photos: { clean: 2, waiting: 0, failed: 0 },
  voice: { ready: true, source: 'Approved by you', reading: false },
  customers: { ready: true, source: 'From your reviews', reading: false },
  angles: { available: true, approved: 2, waiting: 0 },
  claims: { proven: 1 },
  rivals: { following: 2 },
  storeLine: { installed: true, lastSeenAt: '2026-12-28T11:00:00Z' },
  codes: { usable: 1 },
  claude: { state: 'connected' }
}
const unread = Object.fromEntries(
  Object.keys(ready).map((key) => [key, null])
) as NeedFacts
const need = (key: NeedKey, facts: Partial<NeedFacts>) =>
  evaluateNeeds({ ...ready, ...facts }, now).find((n) => n.key === key)!

describe('evaluateNeeds', () => {
  it('lists every need once, ready with nothing to fix', () => {
    const needs = evaluateNeeds(ready, now)
    expect(needs.map((n) => n.key)).toEqual([...needKeys])
    for (const n of needs)
      expect(n, n.key).toMatchObject({
        state: 'ready',
        fix: null,
        unread: false
      })
  })

  it('shows a fact that could not be read as checking, never as missing', () => {
    for (const n of evaluateNeeds(unread, now)) {
      expect(n, n.key).toMatchObject({
        state: 'checking',
        unread: true,
        fix: null,
        detail: 'GROS could not check this just now'
      })
      expect(n.without, n.key).not.toBe('')
    }
  })

  const products = { showable: 0, withPhoto: 0, stockKnown: 0, reading: false }
  const nothing = { ready: false, source: null, reading: false }
  const cases: [NeedKey, NeedState, Partial<NeedFacts>, string][] = [
    [
      'klaviyo',
      'ready',
      { klaviyo: { state: 'sample', chatEnded: false } },
      'Sample account'
    ],
    [
      'klaviyo',
      'needs_you',
      { klaviyo: { state: 'none', chatEnded: false } },
      'Not connected'
    ],
    [
      'klaviyo',
      'needs_you',
      { klaviyo: { state: 'refused', chatEnded: true } },
      'Your key stopped working'
    ],
    [
      'klaviyo',
      'stand_in',
      { klaviyo: { state: 'working', chatEnded: true } },
      'Your key works. Sign in again for GROS chat'
    ],
    [
      'website',
      'needs_you',
      { website: { domain: null, confirmed: false, reading: false } },
      'GROS doesn’t have it yet'
    ],
    [
      'website',
      'needs_you',
      {
        website: {
          domain: 'cedarlane.example',
          confirmed: false,
          reading: true
        }
      },
      'Check it’s yours'
    ],
    ['offer_limit', 'needs_you', { offerLimit: { percent: null } }, 'Not set'],
    ['offer_limit', 'ready', { offerLimit: { percent: 0 } }, 'No discounts'],
    ['product', 'needs_you', { products }, 'None found in Klaviyo'],
    [
      'product',
      'checking',
      { products: { ...products, reading: true } },
      'GROS is reading it'
    ],
    [
      'product',
      'needs_you',
      { products: { ...products, showable: 1 } },
      'No product has a photo yet'
    ],
    [
      'logo',
      'stand_in',
      { logo: { onLight: true, onDark: false, reading: false } },
      'Your store has none for dark backgrounds'
    ],
    [
      'logo',
      'stand_in',
      { logo: { onLight: false, onDark: true, reading: false } },
      'Your store has none for light backgrounds'
    ],
    [
      'logo',
      'stand_in',
      { logo: { onLight: false, onDark: false, reading: false } },
      'None found on your store'
    ],
    [
      'logo',
      'checking',
      { logo: { onLight: true, onDark: false, reading: true } },
      'GROS is reading it'
    ],
    [
      'colors',
      'stand_in',
      { colors: { count: 1, reading: false } },
      'Only one found'
    ],
    [
      'colors',
      'stand_in',
      { colors: { count: 0, reading: false } },
      'None found on your store'
    ],
    [
      'colors',
      'checking',
      { colors: { count: 0, reading: true } },
      'GROS is reading it'
    ],
    [
      'photos',
      'checking',
      { photos: { clean: 0, waiting: 1, failed: 3 } },
      'GROS is looking at your photos'
    ],
    [
      'photos',
      'stand_in',
      { photos: { clean: 0, waiting: 0, failed: 3 } },
      'GROS could not open your photos'
    ],
    [
      'photos',
      'stand_in',
      { photos: { clean: 0, waiting: 0, failed: 0 } },
      'No clean photo found'
    ],
    ['voice', 'stand_in', { voice: nothing }, 'Not found yet'],
    [
      'voice',
      'checking',
      { voice: { ...nothing, reading: true } },
      'GROS is reading it'
    ],
    [
      'voice',
      'ready',
      { voice: { ready: true, source: null, reading: false } },
      'From you'
    ],
    ['customers', 'stand_in', { customers: nothing }, 'Not found yet'],
    [
      'customers',
      'checking',
      { customers: { ...nothing, reading: true } },
      'GROS is reading it'
    ],
    [
      'angles',
      'stand_in',
      { angles: { available: false, approved: 0, waiting: 0 } },
      'Coming soon'
    ],
    [
      'angles',
      'needs_you',
      { angles: { available: true, approved: 0, waiting: 3 } },
      '3 to look at'
    ],
    [
      'angles',
      'stand_in',
      { angles: { available: true, approved: 0, waiting: 0 } },
      'None found yet'
    ],
    ['claims', 'stand_in', { claims: { proven: 0 } }, 'None with proof yet'],
    ['rivals', 'stand_in', { rivals: { following: 0 } }, 'None picked'],
    [
      'store_line',
      'needs_you',
      { storeLine: { installed: false, lastSeenAt: null } },
      'Popups can’t show without it'
    ],
    [
      'store_line',
      'needs_you',
      {
        storeLine: {
          installed: true,
          lastSeenAt: new Date(
            now - (storeLineSilentDays + 1) * day
          ).toISOString()
        }
      },
      'GROS stopped hearing from your store'
    ],
    [
      'store_line',
      'ready',
      {
        storeLine: {
          installed: true,
          lastSeenAt: new Date(
            now - (storeLineSilentDays - 1) * day
          ).toISOString()
        }
      },
      'On your store'
    ],
    [
      'stock',
      'stand_in',
      { products: { ...products, showable: 2 } },
      'Klaviyo doesn’t share it'
    ],
    [
      'stock',
      'checking',
      { products: { ...products, reading: true } },
      'GROS is reading it'
    ],
    ['codes', 'stand_in', { codes: { usable: 0 } }, 'None active'],
    [
      'codes',
      'ready',
      { codes: { usable: 0 }, offerLimit: { percent: 0 } },
      'Not needed, no discounts'
    ],
    [
      'claude',
      'needs_you',
      { claude: { state: 'ended' } },
      'Your sign-in ended'
    ],
    ['claude', 'needs_you', { claude: { state: 'none' } }, 'Not connected']
  ]
  it.each(cases)('%s is %s', (key, state, facts, detail) => {
    const n = need(key, facts)
    expect(n).toMatchObject({ state, detail, unread: false })
    // Something left to do always has a next step; nothing else does.
    // The angle list that is not built yet has nothing to open.
    if (detail === 'Coming soon') expect(n.fix).toBeNull()
    else if (state === 'needs_you' || state === 'stand_in')
      expect(n.fix?.label).toBeTruthy()
    else expect(n.fix).toBeNull()
  })

  it('covers every need outside its ready state', () => {
    const seen = new Set(cases.filter((c) => c[1] !== 'ready').map((c) => c[0]))
    expect([...seen].sort()).toEqual([...needKeys].sort())
  })
})

const setState = (needs: Need[], key: NeedKey, state: NeedState) =>
  needs.map((n) => (n.key === key ? { ...n, state } : n))

describe('surfaceStatus', () => {
  const needs = evaluateNeeds(ready, now)
  it('is ready when nothing stops it', () => {
    for (const s of surfaces)
      expect(surfaceStatus(needs, s)).toEqual({ state: 'ready' })
  })
  it('counts only the needs that stop the surface', () => {
    const gone = setState(needs, 'store_line', 'needs_you')
    expect(surfaceStatus(gone, 'popups')).toEqual({ state: 'left', left: 1 })
    expect(surfaceStatus(gone, 'emails')).toEqual({ state: 'ready' })
    expect(
      surfaceStatus(setState(gone, 'klaviyo', 'needs_you'), 'popups')
    ).toEqual({ state: 'left', left: 2 })
  })
  it('goes on with a stand-in, and waits while a stopping need is checked', () => {
    expect(
      surfaceStatus(setState(needs, 'product', 'stand_in'), 'claude')
    ).toEqual({ state: 'ready' })
    expect(
      surfaceStatus(setState(needs, 'klaviyo', 'checking'), 'emails')
    ).toEqual({ state: 'checking' })
    expect(
      surfaceStatus(setState(needs, 'logo', 'checking'), 'emails')
    ).toEqual({ state: 'ready' })
  })
  it('stops only surfaces the need feeds', () => {
    for (const d of Object.values(needDefinitions))
      for (const s of d.stops) expect(d.powers).toContain(s)
  })
})

describe('needsSummary', () => {
  it('puts what waits for the owner before the stand-ins', () => {
    const needs = evaluateNeeds(
      {
        ...ready,
        logo: { onLight: false, onDark: false, reading: false },
        claude: { state: 'none' },
        photos: null
      },
      now
    )
    const s = needsSummary(needs)
    expect(s.total).toBe(needKeys.length)
    expect(s.ready).toBe(needKeys.length - 3)
    expect(s.left.map((n) => n.key)).toEqual(['claude', 'logo'])
    expect(s.surfaces).toEqual({
      emails: { state: 'ready' },
      popups: { state: 'ready' },
      claude: { state: 'left', left: 1 }
    })
  })
})
