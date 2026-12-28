import type { Route } from 'next'

/**
 * ONB-201: the one list of what GROS needs. Every need is ready, on a named
 * stand-in, waiting for the owner, or still being checked, so nothing is
 * missing in silence. Setup, the Brand page, Home, popups and campaign
 * creation all read this list and never keep one of their own.
 *
 * Pure: `./read` gathers the facts from saved records. A fact that could not
 * be read is `null`. It shows as checking and is never reported as a break.
 */

export const needKeys = [
  'klaviyo',
  'website',
  'offer_limit',
  'product',
  'logo',
  'colors',
  'photos',
  'voice',
  'customers',
  'angles',
  'claims',
  'rivals',
  'store_line',
  'stock',
  'codes',
  'claude'
] as const
export type NeedKey = (typeof needKeys)[number]

export const needGroups = [
  { key: 'basics', label: 'The basics' },
  { key: 'brand', label: 'Brand' },
  { key: 'understanding', label: 'Understanding' },
  { key: 'store', label: 'Store' }
] as const
export type NeedGroup = (typeof needGroups)[number]['key']

export type NeedState = 'ready' | 'stand_in' | 'needs_you' | 'checking'

/** What a need feeds. */
export const surfaces = ['emails', 'popups', 'claude'] as const
export type Surface = (typeof surfaces)[number]

export type NeedFix = { href: Route; label: string }

type NeedDefinition = {
  group: NeedGroup
  label: string
  /** What happens without it: the safe stand-in, in the owner's words. */
  without: string
  powers: readonly Surface[]
  /** The surfaces that stop while this need waits for the owner. */
  stops: readonly Surface[]
  /** Its one next step; null when nothing in GROS can change it. */
  fix: NeedFix | null
  /** Only the owner may do it, not an admin. */
  ownerOnly?: true
}

const all = surfaces

export const needDefinitions: Record<NeedKey, NeedDefinition> = {
  klaviyo: {
    group: 'basics',
    label: 'Klaviyo',
    without: 'new emails and popups pause. Live popups keep going',
    powers: all,
    stops: all,
    fix: {
      href: '/settings?section=connections' as Route,
      label: 'Reconnect'
    },
    ownerOnly: true
  },
  website: {
    group: 'basics',
    label: 'Website',
    without: 'setup can’t start',
    powers: all,
    stops: all,
    fix: { href: '/setup' as Route, label: 'Add it' },
    ownerOnly: true
  },
  offer_limit: {
    group: 'basics',
    label: 'Offer limit',
    without: 'emails go out with no offer',
    powers: all,
    stops: [],
    fix: { href: '/brand?tab=offers' as Route, label: 'Set it' }
  },
  product: {
    group: 'basics',
    label: 'One product GROS can show',
    without: 'no new emails',
    powers: all,
    stops: ['emails', 'claude'],
    fix: { href: '/brand?tab=products' as Route, label: 'See products' }
  },
  logo: {
    group: 'brand',
    label: 'Logo, light and dark',
    without: 'your name in your own font',
    powers: all,
    stops: [],
    fix: { href: '/brand?tab=look' as Route, label: 'Add it' },
    ownerOnly: true
  },
  colors: {
    group: 'brand',
    label: 'Brand colors',
    without: 'black on white',
    powers: all,
    stops: [],
    fix: { href: '/brand?tab=look#colors' as Route, label: 'Add them' },
    ownerOnly: true
  },
  photos: {
    group: 'brand',
    label: 'Clean product photos',
    without: 'your store’s own photo, for you to check',
    powers: all,
    stops: [],
    fix: { href: '/brand?tab=images' as Route, label: 'See photos' }
  },
  voice: {
    group: 'brand',
    label: 'Voice',
    without: 'plain, simple words',
    powers: all,
    stops: [],
    fix: {
      href: '/brand?tab=profile&edit=tone#tone' as Route,
      label: 'Write it'
    },
    ownerOnly: true
  },
  customers: {
    group: 'understanding',
    label: 'Customers',
    without: 'GROS writes for everyone who buys',
    powers: ['emails', 'claude'],
    stops: [],
    fix: null
  },
  angles: {
    group: 'understanding',
    label: 'Angles',
    without: 'each email finds its own idea',
    powers: ['emails', 'claude'],
    stops: [],
    fix: { href: '/brand/angles' as Route, label: 'Find some' }
  },
  claims: {
    group: 'understanding',
    label: 'Claims you can prove',
    without: 'GROS leaves them out',
    powers: all,
    stops: [],
    fix: { href: '/brand?tab=profile#claims' as Route, label: 'Add proof' },
    ownerOnly: true
  },
  rivals: {
    group: 'understanding',
    label: 'Rivals',
    without: 'Claude looks at the best emails in your niche',
    powers: ['emails', 'claude'],
    stops: [],
    fix: { href: '/inspiration' as Route, label: 'Pick rivals' }
  },
  store_line: {
    group: 'store',
    label: 'GROS line on the store',
    without: 'popups wait',
    powers: ['popups'],
    stops: ['popups'],
    fix: { href: '/popups' as Route, label: 'Make a popup' }
  },
  stock: {
    group: 'store',
    label: 'Stock',
    without: 'GROS can’t tell what is sold out',
    powers: ['emails', 'claude'],
    stops: [],
    fix: null
  },
  codes: {
    group: 'store',
    label: 'Codes that work',
    without: 'new plans have no offer',
    powers: all,
    stops: [],
    fix: { href: '/brand?tab=offers' as Route, label: 'Add a code' }
  },
  claude: {
    group: 'store',
    label: 'Claude',
    without: 'no Claude designs',
    powers: ['claude'],
    stops: ['claude'],
    fix: { href: '/settings/claude' as Route, label: 'Connect' },
    ownerOnly: true
  }
}

/** What the saved records say. Each is `null` when it could not be read. */
export type NeedFacts = {
  /**
   * `sample`: no live Klaviyo in this app (fake providers). `chatEnded`: the
   * separate Klaviyo sign-in GROS chat uses can no longer renew itself.
   */
  klaviyo: {
    state: 'working' | 'refused' | 'none' | 'sample'
    chatEnded: boolean
  } | null
  website: {
    domain: string | null
    confirmed: boolean
    reading: boolean
  } | null
  /** The owner's biggest discount. 0 is a choice; null percent is not set. */
  offerLimit: { percent: number | null } | null
  products: {
    /** Real products GROS may feature, without cover, gift cards or tips. */
    showable: number
    withPhoto: number
    stockKnown: number
    reading: boolean
  } | null
  logo: { onLight: boolean; onDark: boolean; reading: boolean } | null
  colors: { count: number; reading: boolean } | null
  photos: { clean: number; waiting: number; failed: number } | null
  voice: { ready: boolean; source: string | null; reading: boolean } | null
  customers: { ready: boolean; source: string | null; reading: boolean } | null
  /** `available` false: the database has no angle list yet. */
  angles: { available: boolean; approved: number; waiting: number } | null
  claims: { proven: number } | null
  rivals: { following: number } | null
  storeLine: {
    installed: boolean
    lastSeenAt: string | null
    /** The popup whose Ready screen shows the line; null with no popup. */
    popupId: string | null
  } | null
  codes: { usable: number } | null
  claude: { state: 'connected' | 'ended' | 'none' } | null
}

export type Need = {
  key: NeedKey
  group: NeedGroup
  label: string
  state: NeedState
  /** Where it comes from, or what is in its place. */
  detail: string
  without: string
  powers: readonly Surface[]
  stops: readonly Surface[]
  /** The one next step; null when nothing is left to do. */
  fix: NeedFix | null
  /** Only the owner may do it, not an admin. */
  ownerOnly: boolean
  /** The records could not be read: never counted as a break. */
  unread: boolean
}

type Verdict = {
  state: NeedState
  detail: string
  fixLabel?: string
  fixHref?: Route
}
const ready = (detail: string): Verdict => ({ state: 'ready', detail })
const standIn = (detail: string): Verdict => ({ state: 'stand_in', detail })
const needsYou = (
  detail: string,
  fixLabel?: string,
  fixHref?: Route
): Verdict => ({
  state: 'needs_you',
  detail,
  fixLabel,
  fixHref
})
const checking = (detail = 'GROS is reading it'): Verdict => ({
  state: 'checking',
  detail
})

/** A line not heard from for this long has probably been taken off. */
export const storeLineSilentDays = 14

const verdicts: {
  [K in NeedKey]: (f: NeedFacts, now: number) => Verdict | null
} = {
  klaviyo: ({ klaviyo }) => {
    if (!klaviyo) return null
    if (klaviyo.state === 'none') return needsYou('Not connected', 'Connect')
    if (klaviyo.state === 'refused') return needsYou('Your key stopped working')
    if (klaviyo.chatEnded)
      return standIn('Your key works. Sign in again for GROS chat')
    return ready(klaviyo.state === 'sample' ? 'Sample account' : 'Your key')
  },
  website: ({ website }) => {
    if (!website) return null
    if (!website.domain) return needsYou('GROS doesn’t have it yet')
    if (!website.confirmed) return needsYou('Check it’s yours', 'Check it')
    return ready('From you')
  },
  offer_limit: ({ offerLimit }) => {
    if (!offerLimit) return null
    if (offerLimit.percent === null) return needsYou('Not set')
    return ready(
      offerLimit.percent === 0 ? 'No discounts' : `Up to ${offerLimit.percent}%`
    )
  },
  product: ({ products }) => {
    if (!products) return null
    if (products.showable > 0) {
      return products.withPhoto > 0
        ? ready('From Klaviyo')
        : needsYou('Add a photo to one in your store')
    }
    return products.reading ? checking() : needsYou('None found in Klaviyo')
  },
  logo: ({ logo }) => {
    if (!logo) return null
    if (logo.onLight && logo.onDark) return ready('Light and dark')
    if (logo.reading) return checking()
    if (logo.onLight) return standIn('Your store has none for dark backgrounds')
    if (logo.onDark) return standIn('Your store has none for light backgrounds')
    return standIn('None found on your store')
  },
  colors: ({ colors }) => {
    if (!colors) return null
    if (colors.count >= 2) return ready(`${colors.count} colors`)
    if (colors.reading) return checking()
    return standIn(colors.count ? 'Only one found' : 'None found on your store')
  },
  photos: ({ photos }) => {
    if (!photos) return null
    if (photos.clean > 0) return ready('From your store')
    if (photos.waiting > 0) return checking('GROS is looking at your photos')
    return standIn(
      photos.failed > 0
        ? 'GROS could not open your photos'
        : 'No clean photo found'
    )
  },
  voice: ({ voice }) => understood(voice, 'Not found yet'),
  customers: ({ customers }) => understood(customers, 'Not found yet'),
  angles: ({ angles }) => {
    if (!angles) return null
    if (!angles.available) return standIn('Not ready in this version yet')
    if (angles.approved > 0) return ready('Approved by you')
    return angles.waiting > 0
      ? needsYou(`${angles.waiting} to look at`, 'Look')
      : standIn('None found yet')
  },
  claims: ({ claims }) => {
    if (!claims) return null
    return claims.proven > 0
      ? ready('Approved by you, with proof')
      : standIn('None with proof yet')
  },
  rivals: ({ rivals }) => {
    if (!rivals) return null
    return rivals.following > 0
      ? ready('Picked by you')
      : standIn('None picked')
  },
  store_line: ({ storeLine }, now) => {
    if (!storeLine) return null
    const page = storeLine.popupId
      ? (`/popups/${storeLine.popupId}/ready?line=1` as Route)
      : undefined
    if (!storeLine.installed)
      return page
        ? needsYou('Popups can’t show without it', 'Add it', page)
        : needsYou('You get it with your first popup')
    const seen = storeLine.lastSeenAt ? Date.parse(storeLine.lastSeenAt) : NaN
    const silent = now - storeLineSilentDays * 86_400_000
    if (Number.isFinite(seen) && seen < silent)
      return needsYou('GROS stopped hearing from your store', 'Check it', page)
    return ready('On your store')
  },
  stock: ({ products }) => {
    if (!products) return null
    if (products.stockKnown > 0) return ready('From Klaviyo')
    return products.reading ? checking() : standIn('Klaviyo doesn’t share it')
  },
  codes: ({ codes, offerLimit }) => {
    if (!codes || !offerLimit) return null
    if (codes.usable > 0) return ready('From you')
    if (offerLimit.percent === 0) return ready('Not needed, no discounts')
    return standIn('None active')
  },
  claude: ({ claude }) => {
    if (!claude) return null
    if (claude.state === 'connected') return ready('Your account')
    return claude.state === 'ended'
      ? needsYou('Your sign-in ended', 'Reconnect')
      : needsYou('Not connected')
  }
}

function understood(
  fact: { ready: boolean; source: string | null; reading: boolean } | null,
  missing: string
): Verdict | null {
  if (!fact) return null
  if (fact.ready) return ready(fact.source ?? 'From you')
  return fact.reading ? checking() : standIn(missing)
}

export function evaluateNeeds(facts: NeedFacts, now = Date.now()): Need[] {
  return needKeys.map((key) => {
    const { fix, ownerOnly, ...rest } = needDefinitions[key]
    const verdict = verdicts[key](facts, now)
    const state = verdict?.state ?? 'checking'
    const done = state === 'ready' || state === 'checking'
    const href = verdict?.fixHref ?? fix?.href
    const label = verdict?.fixLabel ?? fix?.label ?? 'Open'
    return {
      key,
      ...rest,
      state,
      detail: verdict?.detail ?? 'GROS could not check this just now',
      fix: done || !href ? null : { href, label },
      ownerOnly: !!ownerOnly,
      unread: verdict === null
    }
  })
}

/** Whether this person may take a need's next step. */
export function mayFix(
  need: Pick<Need, 'ownerOnly'>,
  role: 'owner' | 'admin' | 'staff'
) {
  return role === 'owner' || (role === 'admin' && !need.ownerOnly)
}

export type SurfaceStatus =
  { state: 'ready' } | { state: 'checking' } | { state: 'left'; left: number }

/** Whether a surface can run: only needs that stop it count. */
export function surfaceStatus(
  needs: readonly Need[],
  surface: Surface
): SurfaceStatus {
  const own = needs.filter((n) => n.stops.includes(surface))
  const left = own.filter((n) => n.state === 'needs_you').length
  if (left) return { state: 'left', left }
  return own.some((n) => n.state === 'checking')
    ? { state: 'checking' }
    : { state: 'ready' }
}

export function needsSummary(needs: readonly Need[]) {
  return {
    ready: needs.filter((n) => n.state === 'ready').length,
    total: needs.length,
    /** Waiting for the owner first, then the stand-ins he can look at. */
    left: [
      ...needs.filter((n) => n.state === 'needs_you'),
      ...needs.filter((n) => n.state === 'stand_in' && n.fix)
    ],
    surfaces: Object.fromEntries(
      surfaces.map((s) => [s, surfaceStatus(needs, s)])
    ) as Record<Surface, SurfaceStatus>
  }
}
