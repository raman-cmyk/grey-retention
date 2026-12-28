import type { KlaviyoState } from '@/features/settings/read-model'

/**
 * The onboarding flow (UI-ONBa, rebuilt as ten steps in ONB-NEW-001). A
 * step is done only by a saved record, never a browser flag:
 *
 * - Connect: the store's website is saved (`brand_profiles.domain`, read as
 *   the readers read it, `siteDomain`) and Klaviyo is connected and working
 *   as Settings judges it (`klaviyoWorking`). Neither can be skipped: every
 *   plan and email reads the store from them (VISION sections 5 and 10).
 *   Shopify and Claude sit on the same page and are optional.
 * - Look: the owner confirmed what GROS found on that same website
 *   (`onboarding_steps.brand_site`; a website changed later clears it) and
 *   his emails have a footer (`brand_footers`).
 * - Products, Customers, Angles, Words, Growth: the owner looked at the page
 *   and confirmed it (`setup_choices`).
 * - Offers: the biggest discount is saved (0 counts: emails then offer none)
 *   and what a new visitor gets.
 * - Rivals: at least one brand followed, or the owner's explicit skip.
 * - Final check: finishing setup (`onboarding_steps.finished_at`).
 *
 * An owner who finished setup before a step existed is never sent back for
 * it: he counts as having done the footer and the five confirmed pages.
 *
 * Look is confirmed only once the website was read (VISION section 5), and
 * Products once the catalog was. While such a read is queued or under way
 * the step waits (`waiting`): it is not done and not Now, and the owner goes
 * on with the steps after it (a read can take hours). Once the read is done
 * or failed, the step is Now again.
 *
 * The step that is Now is the first one neither done nor waiting; coming
 * back opens it. A done or waiting step can be opened again; a step ahead
 * cannot. With only waiting steps left before it, Final check opens and says
 * what is still missing.
 */
export const setupSteps = [
  { key: 'connect', name: 'Connect' },
  { key: 'look', name: 'Look' },
  { key: 'products', name: 'Products' },
  { key: 'customers', name: 'Customers' },
  { key: 'angles', name: 'Angles' },
  { key: 'words', name: 'Words' },
  { key: 'growth', name: 'Growth' },
  { key: 'offers', name: 'Offers' },
  { key: 'rivals', name: 'Rivals' },
  { key: 'check', name: 'Final check' }
] as const

export type SetupStepKey = (typeof setupSteps)[number]['key']
/**
 * What the right side of the screen shows: a step, or one of the pages
 * beside them: connecting Claude (part of Connect), what is being read
 * (after Connect) and where to start (after Final check).
 */
export type SetupPlace = SetupStepKey | 'claude' | 'learn' | 'ready'

/** The steps' old names, so links from before still open the right one. */
const oldNames: Record<string, SetupStepKey> = {
  store: 'connect',
  klaviyo: 'connect',
  brand: 'look',
  footer: 'look',
  discount: 'offers',
  finish: 'check'
}

/** The pages the owner confirms with one mark each (`setup_choices`). */
export const confirmedSteps = [
  'products',
  'customers',
  'angles',
  'words',
  'growth'
] as const
export type ConfirmedStep = (typeof confirmedSteps)[number]

/** The saved records the steps are read from. */
export type SetupRecords = {
  /** The website as saved (`brand_profiles.domain`); null without a brand. */
  domain: string | null
  /** The website the owner confirmed the brand for (`onboarding_steps`). */
  confirmedSite: string | null
  klaviyoWorking: boolean
  /**
   * The biggest discount is saved (`brand_offers`) and the owner chose what
   * a new visitor gets (`offer_plans`, POP-OFFER-202).
   */
  offersSet: boolean
  /** The owner's emails have a footer (`brand_footers`). */
  footerChosen: boolean
  /** The pages he looked at and confirmed (`setup_choices`). */
  confirmed: readonly ConfirmedStep[]
  /** Brands the workspace follows now. */
  following: number
  rivalsSkipped: boolean
  finished: boolean
  /**
   * The website's read is queued or under way (the Site reader's newest
   * read): Look waits for it. Unknown counts as not reading.
   */
  siteReading?: boolean
  /** The same for the catalog's read and Products. */
  catalogReading?: boolean
  /**
   * The workspace has its onboarding row: made after UI-ONBa. One from
   * before has none and is never sent to setup.
   */
  tracked?: boolean
}

export type SetupFlow = {
  steps: {
    key: SetupStepKey
    name: string
    done: boolean
    /** Not done, and waiting for a read (Look, Products). */
    waiting: boolean
  }[]
  /**
   * The index of the step that is Now: the first neither done nor waiting;
   * Final check when only waiting steps are left.
   */
  current: number
  /** Every step before Final check done: only then can setup be finished. */
  allDone: boolean
  finished: boolean
  /** The workspace goes through onboarding (it has its row). */
  tracked: boolean
}

const host = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

/** The longest answer about the brand's voice or rules (the brand profile's own limit). */
export const maxBrandWords = 5000

/** The longest website, in characters: a host name's own limit, here and in the database. */
export const maxWebsite = 253

/**
 * A website as the readers read it (the database's `private.site_domain`):
 * spaces trimmed (only spaces, as its `btrim`), lower case, without
 * `www.`; null unless it is a plain host name of at most `maxWebsite`
 * characters.
 */
export function siteDomain(domain: string | null | undefined): string | null {
  const d = (domain ?? '')
    .replace(/^ +| +$/g, '')
    .toLowerCase()
    .replace(/^www\./, '')
  if (d.length > maxWebsite) return null
  return host.test(d) && !/^[0-9.]+$/.test(d) ? d : null
}

/**
 * The website an owner typed, as it is saved: a link is fine
 * ("https://www.CedarLane.com/shop" is cedarlane.com); null when it holds
 * no plain host name (a name and password, a port, spaces).
 */
export function websiteOf(typed: string): string | null {
  const t = typed.trim().replace(/^https?:\/\//i, '')
  const host = t.replace(/[/?#].*$/, '')
  return host.includes('@') || host.includes(':') ? null : siteDomain(host)
}

/**
 * Klaviyo works for GROS: connected, its key not refused, and with live
 * keys on (KLAVIYO_MODE=live) a real key, not the sample connection. The
 * same rule as the Klaviyo card in Settings.
 */
export function klaviyoWorking(
  klaviyo: KlaviyoState | null,
  liveKeys: boolean
): boolean {
  return (
    !!klaviyo &&
    klaviyo.status === 'connected' &&
    klaviyo.keyStatus !== 'refused' &&
    !(liveKeys && klaviyo.mode !== 'live')
  )
}

/** The ten steps from the saved records. Pure. */
export function setupFlow(records: SetupRecords): SetupFlow {
  const site = siteDomain(records.domain)
  const confirmed = (step: ConfirmedStep) =>
    records.finished || records.confirmed.includes(step)
  const before = {
    connect: site !== null && records.klaviyoWorking,
    look:
      site !== null &&
      records.confirmedSite === site &&
      (records.footerChosen || records.finished),
    products: confirmed('products'),
    customers: confirmed('customers'),
    angles: confirmed('angles'),
    words: confirmed('words'),
    growth: confirmed('growth'),
    offers: records.offersSet,
    rivals: records.following > 0 || records.rivalsSkipped
  } satisfies Record<Exclude<SetupStepKey, 'check'>, boolean>
  const allDone = Object.values(before).every(Boolean)
  const done: Record<SetupStepKey, boolean> = {
    ...before,
    check: records.finished && allDone
  }
  const reading: Partial<Record<SetupStepKey, boolean>> = {
    look: site !== null && records.siteReading,
    products: records.catalogReading
  }
  const steps = setupSteps.map((s) => ({
    ...s,
    done: done[s.key],
    waiting: before.connect && !done[s.key] && !!reading[s.key]
  }))
  const now = steps.findIndex((s) => !s.done && !s.waiting)
  return {
    steps,
    current: now === -1 ? steps.length - 1 : now,
    allDone,
    finished: records.finished,
    tracked: records.tracked ?? false
  }
}

/**
 * Where the screen opens: the step asked for when it is done, waiting or
 * Now (going back), else the step that is Now. A step ahead of Now is never
 * opened. The pages beside the steps open when they can help: connecting
 * Claude always, what is being read once the store is connected, where to
 * start once setup is finished.
 */
export function openPlace(flow: SetupFlow, asked?: string | null): SetupPlace {
  if (asked === 'claude') return 'claude'
  if (asked === 'learn' && flow.steps[0]!.done) return 'learn'
  if (asked === 'ready' && flow.finished && flow.allDone) return 'ready'
  const key = asked ? (oldNames[asked] ?? asked) : null
  const index = flow.steps.findIndex((s) => s.key === key)
  if (index !== -1 && index <= flow.current) return flow.steps[index]!.key
  return flow.steps[flow.current]!.key
}

/** The rail's step a page belongs to. */
export function stepOf(place: SetupPlace): SetupStepKey {
  if (place === 'claude' || place === 'learn') return 'connect'
  return place === 'ready' ? 'check' : place
}

/**
 * Where `/setup` goes (UI-ONBe): Home only once setup is finished and every
 * step still done (a finished owner who changed his website confirms the
 * brand again first); else the place `openPlace` opens.
 */
export function setupDestination(
  flow: SetupFlow,
  asked?: string | null
): SetupPlace | 'home' {
  if (flow.finished && flow.allDone && !asked) return 'home'
  return openPlace(flow, asked)
}

/** The name of a step the database or an old link names. */
export const stepName = (key: string | null | undefined) =>
  setupSteps.find((s) => s.key === (oldNames[key ?? ''] ?? key))?.name ?? null
