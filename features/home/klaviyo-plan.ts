/**
 * AUD-HOME-002: what suppressing GROS's "never engages" segment saves on a
 * store's Klaviyo bill. Pure, for tests.
 *
 * Klaviyo bills the Email plan by active profiles (anyone it can email;
 * suppressed profiles do not count) in fixed tiers, each with ten email
 * sends per profile a month. The ladder below is Klaviyo's published US
 * list price for the Email plan, read from klaviyo.com/pricing on
 * 15 December 2026. Accounts on another plan (Email + SMS, Marketing, a
 * contract, an older price or another currency) get no dollar figure: the
 * card says the saving cannot be priced instead of guessing.
 */

/** Active profiles a tier covers, and its monthly list price in US dollars. */
export type EmailTier = { profiles: number; usd: number }

export const klaviyoPriceCheckedOn = '2026-12-15'

export const emailTiers: readonly EmailTier[] = Object.freeze([
  { profiles: 250, usd: 0 },
  { profiles: 500, usd: 20 },
  { profiles: 1_000, usd: 30 },
  { profiles: 1_500, usd: 45 },
  { profiles: 2_500, usd: 60 },
  { profiles: 3_000, usd: 70 },
  { profiles: 3_500, usd: 80 },
  { profiles: 5_000, usd: 100 },
  { profiles: 5_500, usd: 110 },
  { profiles: 6_000, usd: 130 },
  { profiles: 6_500, usd: 140 },
  { profiles: 10_000, usd: 150 },
  { profiles: 10_500, usd: 175 },
  { profiles: 11_000, usd: 200 },
  { profiles: 11_500, usd: 225 },
  { profiles: 12_000, usd: 250 },
  { profiles: 12_500, usd: 275 },
  { profiles: 13_000, usd: 300 },
  { profiles: 13_500, usd: 325 },
  { profiles: 15_000, usd: 350 },
  { profiles: 20_000, usd: 375 },
  { profiles: 25_000, usd: 400 },
  { profiles: 26_000, usd: 425 },
  { profiles: 27_000, usd: 450 },
  { profiles: 28_000, usd: 475 },
  { profiles: 30_000, usd: 500 },
  { profiles: 35_000, usd: 550 },
  { profiles: 40_000, usd: 600 },
  { profiles: 45_000, usd: 650 },
  { profiles: 50_000, usd: 720 },
  { profiles: 55_000, usd: 790 },
  { profiles: 60_000, usd: 860 },
  { profiles: 65_000, usd: 930 },
  { profiles: 70_000, usd: 1_000 },
  { profiles: 75_000, usd: 1_070 },
  { profiles: 80_000, usd: 1_140 },
  { profiles: 85_000, usd: 1_205 },
  { profiles: 90_000, usd: 1_265 },
  { profiles: 95_000, usd: 1_325 },
  { profiles: 100_000, usd: 1_380 },
  { profiles: 105_000, usd: 1_440 },
  { profiles: 110_000, usd: 1_495 },
  { profiles: 115_000, usd: 1_555 },
  { profiles: 120_000, usd: 1_610 },
  { profiles: 125_000, usd: 1_670 },
  { profiles: 130_000, usd: 1_725 },
  { profiles: 135_000, usd: 1_785 },
  { profiles: 140_000, usd: 1_840 },
  { profiles: 145_000, usd: 1_900 },
  { profiles: 150_000, usd: 1_955 }
])

/** The free plan's sends are capped at 500, not ten per profile. */
const sendsFor = (tier: EmailTier) =>
  tier.usd === 0 ? 500 : tier.profiles * 10

/**
 * The cheapest tier that covers `profiles` and `sends` a month; null above
 * the published ladder (a custom plan).
 */
export function tierFor(profiles: number, sends: number): EmailTier | null {
  return (
    emailTiers.find((t) => t.profiles >= profiles && sendsFor(t) >= sends) ??
    null
  )
}

/** What GROS read from Klaviyo's billing meters and its own segment. */
export type BillFacts = {
  /** Active profiles Klaviyo bills for now. */
  active: number
  /** The plan's active profile limit (Klaviyo's `usage_max`). */
  planProfiles: number | null
  /** Email sends expected this month, at this period's pace. */
  monthlySends: number | null
  /** Profiles in GROS's never-engages segment (null: Klaviyo is counting). */
  suppressible: number | null
  /** US dollars and no SMS plan: the published Email ladder applies. */
  priceable: boolean
}

export type BillSaving =
  /** Suppressing the segment moves the plan to a cheaper tier. */
  | {
      kind: 'saves'
      from: EmailTier
      to: EmailTier
      usdPerMonth: number
      people: number
    }
  /** Fewer profiles, same price: nothing saved by suppressing. */
  | { kind: 'same_tier'; people: number }
  /** Not a published Email plan: the saving cannot be priced. */
  | { kind: 'unpriced'; people: number }
  /** Klaviyo is still counting the segment. */
  | { kind: 'counting' }
  /** Nobody in the segment. */
  | { kind: 'nobody' }

/** The plan the account pays for: its limit, when it is a published tier. */
function currentTier(facts: BillFacts): EmailTier | null {
  if (facts.planProfiles === null) return null
  return emailTiers.find((t) => t.profiles === facts.planProfiles) ?? null
}

/** What suppressing the segment would save each month. */
export function billSaving(facts: BillFacts): BillSaving {
  if (facts.suppressible === null) return { kind: 'counting' }
  // Suppressed profiles leave the segment, and never more than are billed.
  const people = Math.min(facts.suppressible, facts.active)
  if (people <= 0) return { kind: 'nobody' }
  const plan = currentTier(facts)
  if (!plan || !facts.priceable || facts.monthlySends === null)
    return { kind: 'unpriced', people }
  // A plan bigger than today's profiles need is not saved by suppressing:
  // start from the cheaper of the plan and the tier today's profiles need.
  const today = tierFor(facts.active, facts.monthlySends)
  const from = today && today.usd < plan.usd ? today : plan
  const to = tierFor(facts.active - people, facts.monthlySends)
  if (!to || to.usd >= from.usd) return { kind: 'same_tier', people }
  return { kind: 'saves', from, to, usdPerMonth: from.usd - to.usd, people }
}

export const usd = (amount: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  }).format(amount)
