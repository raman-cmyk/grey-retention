import {
  evaluateNeeds,
  type Need,
  type NeedFacts
} from '@/features/needs/registry'

const now = Date.parse('2026-12-28T00:00:00Z')

/** A made-up store with everything GROS needs. */
export const readyFacts: NeedFacts = {
  klaviyo: { state: 'working', chatEnded: false },
  website: { domain: 'cedarlane.example', confirmed: true, reading: false },
  offerLimit: { percent: 20 },
  products: { showable: 4, withPhoto: 4, stockKnown: 4, reading: false },
  logo: { onLight: true, onDark: true, reading: false },
  colors: { count: 4, reading: false },
  photos: { clean: 6, waiting: 0, failed: 0 },
  voice: { ready: true, source: 'From your past emails', reading: false },
  customers: { ready: true, source: 'From reviews', reading: false },
  angles: { available: true, approved: 3, waiting: 0 },
  claims: { proven: 2 },
  rivals: { following: 3 },
  storeLine: {
    installed: true,
    lastSeenAt: '2026-12-27T00:00:00Z',
    popupId: 'pop1'
  },
  codes: { usable: 1 },
  claude: { state: 'connected' }
}

export const needsOf = (facts: Partial<NeedFacts> = {}): Need[] =>
  evaluateNeeds({ ...readyFacts, ...facts }, now)
