import {
  evaluateNeeds,
  type Need,
  type NeedFacts,
  type NeedKey
} from './registry'

const unread: NeedFacts = {
  klaviyo: null,
  website: null,
  offerLimit: null,
  products: null,
  logo: null,
  colors: null,
  photos: null,
  voice: null,
  customers: null,
  angles: null,
  claims: null,
  rivals: null,
  storeLine: null,
  codes: null,
  claude: null
}

/**
 * One need in the registry's own words, from what a screen already knows,
 * so no screen words a missing thing its own way.
 */
export function needFrom(
  key: NeedKey,
  facts: Partial<NeedFacts>,
  now = Date.now()
): Need {
  return evaluateNeeds({ ...unread, ...facts }, now).find((n) => n.key === key)!
}

/** A workspace without a real Klaviyo account. */
export const klaviyoMissing = () =>
  needFrom('klaviyo', { klaviyo: { state: 'none', chatEnded: false } })
