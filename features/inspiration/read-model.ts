import 'server-only'
import { readCatalogNiche } from '@/features/admin-email-catalog/references'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  trackedSummaries,
  type TrackedSummary
} from '@/features/inbox/brand-summary'
import { observerEnabled } from '@/features/inbox/observer-sheet'
import { deferredPreviews } from '@/features/inbox/deferred-previews'
import {
  domainShape,
  isSampleDomain
} from '@/features/library/inspirations/domain'
import {
  domainLimit,
  referenceLibrary,
  type ReferenceLibraryData
} from '@/features/library/reference-library/data'
import {
  emailTypeName,
  type LibraryItem,
  type ShowFilter
} from '@/features/library/reference-library/model'
import {
  readCompetitorSuggestions,
  readWorkspaceNiche,
  type CompetitorSuggestion
} from '@/features/onboarding/suggested-competitors'
import { industryName, type Industry } from '@/features/intelligence/taxonomy'
import { validTimezone } from '@/lib/brand-time'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { storedBreakdown, type Breakdown } from './breakdown'
import { nicheEmails } from './niche-read'
import { bestPicks } from './picks-read'
import { exemplaryEmails } from './exemplary-read'

/**
 * The emails listed at first, and how many more each "Show more" adds
 * (GROS-INS-003): two, three or four whole rows of the grid.
 */
export const emailsPerPage = 24
/** The most emails one page lists, however often Show more is pressed. */
export const mostEmails = 240

export type InspirationSuggestion = CompetitorSuggestion & {
  /** This workspace can follow it now (a sample brand, or with Observer on). */
  followable: boolean
}

/**
 * Which emails the page lists (GROS-INS-002), kept in the address so a
 * link or Back shows the same list: the brands the workspace follows, the
 * brands of its niche or GROS's best picks (GROS-INS-003), Email Design or
 * Email Text or both, one brand or all, and how many.
 */
export type InspirationSource = 'exemplary' | 'competitors' | 'niche' | 'picks'
export type InspirationSelection = {
  source: InspirationSource
  show: ShowFilter
  /** A brand's website, or null for every brand. */
  brand: string | null
  /** How many emails are listed; absent, the first `emailsPerPage`. */
  shown?: number
  /** Search words in the subject, sender and readable email body. */
  q?: string
  /** What the emails are for (sale, launch, welcome…); absent, any. */
  type?: string
}
export const allEmails: InspirationSelection = {
  source: 'exemplary',
  show: 'all',
  brand: null
}

const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim().toLowerCase() ?? ''

/** How many emails a selection lists. */
export const shownOf = (selection: InspirationSelection) =>
  selection.shown ?? emailsPerPage

/** The selection from the page's address; anything unknown is "all". Pure. */
export function selectionOf(params: {
  source?: string | string[]
  show?: string | string[]
  brand?: string | string[]
  shown?: string | string[]
  q?: string | string[]
  type?: string | string[]
}): InspirationSelection {
  const source = one(params.source)
  const show = one(params.show)
  const brand = one(params.brand)
  const type = one(params.type)
  const q = (Array.isArray(params.q) ? params.q[0] : params.q)
    ?.replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
  // Whole pages only, up to the most; anything else is the first page.
  const shown = /^\d{1,4}$/.test(one(params.shown))
    ? Number(one(params.shown))
    : 0
  return {
    source:
      source === 'competitors' || source === 'niche' || source === 'picks'
        ? source
        : 'exemplary',
    show: show === 'design' || show === 'text' ? show : 'all',
    brand:
      brand.length <= 200 &&
      (domainShape.test(brand) ||
        (source === 'niche' && /^library:.{1,100}$/.test(brand)))
        ? brand
        : null,
    ...(q ? { q } : {}),
    ...(/^[a-z][a-z_]{1,39}$/.test(type) ? { type } : {}),
    ...(shown > emailsPerPage &&
    shown <= mostEmails &&
    shown % emailsPerPage === 0
      ? { shown }
      : {})
  }
}

/** The emails one brand's row shows on Your competitors (INS-BRK-001). */
export const emailsPerBrand = 12

/** A followed brand's breakdown as the page shows it (INS-BRK-001). */
export type BrandBreakdown = {
  breakdown: Breakdown
  /** Who wrote it: GROS's AI, or code from the numbers only. */
  source: 'ai' | 'facts'
  emailsRead: number
  windowDays: number
  writtenAt: string
}

/**
 * One followed brand on Your competitors (INS-BRK-001): its logo, name and
 * website, its breakdown when one is written, and its latest emails.
 */
export type BrandSection = {
  domain: string
  name: string
  status: ReferenceLibraryData['tracked'][number]['status']
  sample: boolean
  logo: string | null
  breakdown: BrandBreakdown | null
  /** The emails shown in its row, newest first. */
  emails: LibraryItem[]
  /** All its emails that match the filters. */
  total: number
}

/** A brand in the brand filter, with how many listed emails it has. */
export type InspirationBrand = { domain: string; name: string; emails: number }

/** An email type in the type filter, with how many listed emails it has. */
export type InspirationType = { type: string; name: string; emails: number }

/**
 * Inspiration (master handoff section 11): the brands the workspace
 * follows, brands like the store it could follow or hide (REAL-01a), and
 * the emails to build from: those of the brands it follows, of its niche
 * (GROS-INS-002), or GROS's best picks (GROS-INS-003). The library and the
 * store's own rows are read with the member's own client; only the inbox's
 * brand list, the niche's emails and the best picks are read with the
 * server's client, after the member's own profile read
 * (`readCompetitorSuggestions`, `bestPicks`), and never reach the browser
 * beyond a brand's name, website and reason, an email's preview, subject
 * and screenshot, a pick's note (and, on the owner's page, the id its Hide
 * sends back, which
 * the database checks again). Each part that cannot be read is marked; the
 * others still show.
 */
export type InspirationView = {
  owner: boolean
  tracked: ReferenceLibraryData['tracked']
  /** The most brands a workspace follows at a time. */
  limit: number
  /** How many more brands it may follow. */
  slotsLeft: number
  summaries: Record<string, TrackedSummary['summary']>
  suggestions: InspirationSuggestion[]
  selection: InspirationSelection
  /** The store's industry in words when known: Supplements. */
  niche: string | null
  /** The brands of the chosen source that have emails, for the brand filter. */
  brands: InspirationBrand[]
  /** The email types among the chosen source's emails, for the type filter. */
  types: InspirationType[]
  /**
   * The chosen source's emails after the filters, newest first (best
   * picks: brands near the store first, then the newest picks).
   */
  emails: LibraryItem[]
  /** How many more emails match the filters than are listed. */
  more: number
  /** All matching results, including those beyond the current page. */
  total: number
  /** Websites the workspace follows: their emails can be used as designs. */
  followed: string[]
  /** Your competitors only: one section per followed brand (INS-BRK-001). */
  sections: BrandSection[]
  unread: ('library' | 'suggestions' | 'niche' | 'picks' | 'exemplary')[]
}

/** What is stored for one followed brand, by its website. */
export type StoredBrand = {
  breakdown: BrandBreakdown | null
  logo: string | null
}

export type InspirationInput = {
  context: Pick<ClientRequestContext, 'tenantRole' | 'timezone'>
  library: ReferenceLibraryData | null
  suggestions: CompetitorSuggestion[] | null
  /** The niche's emails; null when they could not be read. */
  niche?: LibraryItem[] | null
  industry?: Industry
  /** GROS's best picks, in their order; null when they could not be read. */
  picks?: LibraryItem[] | null
  exemplary?: LibraryItem[] | null
  selection?: InspirationSelection
  /** Real brands can be followed (the Observer source is on). */
  observer?: boolean
  /** Followed brands' breakdowns and logos by website; null when unread. */
  brands?: Record<string, StoredBrand> | null
  now?: number
}

/** The view from its parts. Pure, for tests. */
export function inspirationView(input: InspirationInput): InspirationView {
  const { library } = input
  const selection = input.selection ?? allEmails
  const unread: InspirationView['unread'] = []
  if (!library) unread.push('library')
  if (!input.suggestions) unread.push('suggestions')
  if (selection.source === 'niche' && input.niche === null) unread.push('niche')
  if (selection.source === 'picks' && input.picks === null) unread.push('picks')
  if (selection.source === 'exemplary' && input.exemplary === null)
    unread.push('exemplary')
  const tracked = library?.tracked ?? []
  const followed = new Set(tracked.map((t) => t.domain))
  const source =
    selection.source === 'exemplary'
      ? (input.exemplary ?? [])
      : selection.source === 'niche'
        ? (input.niche ?? [])
        : selection.source === 'picks'
          ? (input.picks ?? [])
          : (library?.items ?? []).filter((i) => i.source !== 'template')
  const shown = source.filter(
    (i) => selection.show === 'all' || i.format === selection.show
  )
  const brandOf = (i: LibraryItem) => i.domain ?? i.catalog?.brandKey
  // Each filter lists what the other filters leave: the types of the chosen
  // brand, and the brands that sent the chosen type.
  const perType = new Map<string, InspirationType>()
  for (const item of shown) {
    if (!item.emailType) continue
    if (selection.brand && brandOf(item) !== selection.brand) continue
    const type = perType.get(item.emailType) ?? {
      type: item.emailType,
      name: emailTypeName(item.emailType),
      emails: 0
    }
    type.emails++
    perType.set(item.emailType, type)
  }
  const perBrand = new Map<string, InspirationBrand>()
  for (const item of shown) {
    if (selection.type && item.emailType !== selection.type) continue
    const key = item.domain ?? item.catalog?.brandKey
    if (!key) continue
    const brand = perBrand.get(key) ?? {
      domain: key,
      name: item.from || key,
      emails: 0
    }
    brand.emails++
    perBrand.set(key, brand)
  }
  const industry = input.industry ?? input.suggestions?.[0]?.industry
  const searchWords = (selection.q ?? '')
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  const matching = shown.filter((i) => {
    if (selection.brand && brandOf(i) !== selection.brand) return false
    if (selection.type && i.emailType !== selection.type) return false
    if (!searchWords.length) return true
    const text =
      `${i.title} ${i.from} ${i.domain ?? ''} ${i.text} ${i.catalog?.search ?? ''}`.toLocaleLowerCase()
    return searchWords.every((word) => text.includes(word))
  })
  // Best picks keep the order they come in; the others, newest first.
  if (selection.source !== 'picks')
    matching.sort((a, b) => b.at.localeCompare(a.at))
  const listed = Math.min(shownOf(selection), mostEmails)
  const sections =
    selection.source === 'competitors'
      ? brandSections(tracked, matching, input.brands ?? {}, selection)
      : []
  const competitors = selection.source === 'competitors'
  return {
    owner: input.context.tenantRole === 'owner',
    tracked,
    limit: domainLimit,
    // Unknown while the followed brands are unread: no Follow is offered.
    slotsLeft: library ? Math.max(0, domainLimit - tracked.length) : 0,
    summaries: Object.fromEntries(
      library
        ? trackedSummaries(library.tracked, library.factsByDomain, {
            // A timezone that is not one must not fail the whole page.
            timezone: validTimezone(input.context.timezone),
            now: input.now
          }).map((s) => [s.domain, s.summary])
        : []
    ),
    suggestions: (input.suggestions ?? [])
      .filter((s) => !followed.has(s.domain))
      .map((s) => ({
        ...s,
        followable: isSampleDomain(s.domain) || !!input.observer
      })),
    selection,
    niche: industry ? industryName(industry) : null,
    brands: distinctNames([...perBrand.values()]).sort((a, b) =>
      a.name.localeCompare(b.name)
    ),
    types: [...perType.values()].sort(
      (a, b) =>
        Number(a.type === 'other') - Number(b.type === 'other') ||
        a.name.localeCompare(b.name)
    ),
    // Your competitors lists its emails brand by brand.
    emails: competitors
      ? sections.flatMap((s) => s.emails)
      : matching.slice(0, listed),
    more: competitors
      ? 0
      : Math.max(0, Math.min(matching.length, mostEmails) - listed),
    total: matching.length,
    followed: [...followed],
    sections,
    unread
  }
}

/**
 * One section per followed brand (INS-BRK-001): brands with emails first,
 * the one that sent most recently first; one brand when the filter names
 * it. With a search or a kind chosen, a brand with no matching email is
 * left out. Pure.
 */
export function brandSections(
  tracked: ReferenceLibraryData['tracked'],
  matching: LibraryItem[],
  stored: Record<string, StoredBrand>,
  selection: InspirationSelection
): BrandSection[] {
  const filtered = selection.show !== 'all' || !!selection.q || !!selection.type
  const byDomain = new Map<string, LibraryItem[]>()
  for (const item of matching)
    if (item.domain && item.source === 'competitor') {
      const list = byDomain.get(item.domain) ?? []
      list.push(item)
      byDomain.set(item.domain, list)
    }
  const perBrand = selection.brand ? mostEmails : emailsPerBrand
  return tracked
    .filter(
      (t) => t.domain && (!selection.brand || t.domain === selection.brand)
    )
    .map((t) => {
      const emails = [...(byDomain.get(t.domain) ?? [])].sort((a, b) =>
        b.at.localeCompare(a.at)
      )
      return {
        domain: t.domain,
        name: t.label || t.domain,
        status: t.status,
        sample: t.sample,
        logo: stored[t.domain]?.logo ?? null,
        breakdown: stored[t.domain]?.breakdown ?? null,
        emails: emails.slice(0, perBrand),
        total: emails.length
      }
    })
    .filter((s) => !filtered || s.total > 0)
    .sort(
      (a, b) =>
        Number(b.total > 0) - Number(a.total > 0) ||
        (b.emails[0]?.at ?? '').localeCompare(a.emails[0]?.at ?? '') ||
        a.name.localeCompare(b.name)
    )
}

/**
 * The followed brands' breakdowns and logos (INS-BRK-001), read with the
 * member's own session: row-level security returns only brands a
 * workspace of theirs follows, and only this workspace's are kept.
 */
export async function readStoredBrands(
  db: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  domains: string[]
): Promise<Record<string, StoredBrand> | null> {
  if (!domains.length) return {}
  const got = await db
    .from('competitor_breakdowns')
    .select(
      'breakdown,source,emails_read,window_days,written_at,logo_url,competitor_captures!inner(domain)'
    )
    .in('competitor_captures.domain', domains)
  if (got.error) return null
  const out: Record<string, StoredBrand> = {}
  for (const row of got.data ?? []) {
    const domain = row.competitor_captures?.domain
    if (!domain || !domains.includes(domain)) continue
    const breakdown = storedBreakdown(row.breakdown)
    out[domain] = {
      logo:
        row.logo_url && row.logo_url.startsWith('https://')
          ? row.logo_url
          : null,
      breakdown: breakdown
        ? {
            breakdown,
            source: row.source === 'ai' ? 'ai' : 'facts',
            emailsRead: row.emails_read,
            windowDays: row.window_days,
            writtenAt: row.written_at
          }
        : null
    }
  }
  return out
}

/** Brands sharing a name are told apart by their website. */
function distinctNames(brands: InspirationBrand[]) {
  const named = new Map<string, number>()
  for (const b of brands) named.set(b.name, (named.get(b.name) ?? 0) + 1)
  return brands.map((b) =>
    (named.get(b.name) ?? 0) > 1 && b.name !== b.domain
      ? { ...b, name: `${b.name} (${b.domain})` }
      : b
  )
}

/** Inspiration for the signed-in member's workspace. */
export async function prepareInspiration(
  context: ClientRequestContext,
  selection: InspirationSelection = allEmails
): Promise<{ view: InspirationView; emails: Promise<LibraryItem[]> }> {
  const service = createServiceClient()
  // A client that cannot be made only leaves its parts unread.
  const db = await createClient().catch(() => null)
  const previews = deferredPreviews()
  const originalOptions = { originals: previews.collect }
  const libraryRead = referenceLibrary(context.tenantId, originalOptions).catch(
    () => null
  )
  const workspaceNiche =
    selection.source === 'niche' && db
      ? readWorkspaceNiche(db, context.tenantId)
      : undefined
  const catalogRead = workspaceNiche
    ?.then((niche) =>
      service && niche?.live && niche.industry !== 'other'
        ? readCatalogNiche(service, niche.industry)
        : null
    )
    .catch(() => null)
  const suggestionsRead = (async () => {
    if (!db || !service) return null
    return readCompetitorSuggestions(db, context.tenantId, {
      service,
      ...(workspaceNiche ? { niche: workspaceNiche } : {})
    })
  })().catch(() => null)
  // Start the niche as soon as its own authorization/suggestions are ready;
  // it does not depend on downloading followed brands' original previews.
  const nicheRead =
    selection.source === 'niche'
      ? suggestionsRead
          .then((suggestions) => {
            if (!suggestions || !service) return null
            return nicheEmails(
              service,
              suggestions.map((s) => ({
                captureId: s.captureId,
                domain: s.domain,
                name: s.name
              })),
              originalOptions
            )
          })
          .catch(() => null)
      : Promise.resolve([])
  const picksRead =
    selection.source === 'picks'
      ? Promise.all([libraryRead, suggestionsRead])
          .then(([library, suggestions]) => {
            if (!db || !service) return null
            return bestPicks(
              db,
              service,
              context.tenantId,
              new Set([
                ...(suggestions ?? []).map((s) => s.domain),
                ...(library?.tracked ?? []).map((t) => t.domain)
              ]),
              originalOptions
            )
          })
          .catch(() => null)
      : Promise.resolve([])
  const exemplaryRead =
    selection.source === 'exemplary'
      ? db && service
        ? exemplaryEmails(db, service, context.tenantId, originalOptions).catch(
            () => null
          )
        : Promise.resolve(null)
      : Promise.resolve([])
  // INS-BRK-001: the followed brands' breakdowns, for Your competitors.
  const brandsRead =
    selection.source === 'competitors'
      ? libraryRead
          .then((library) =>
            db && library
              ? readStoredBrands(
                  db,
                  library.tracked.map((t) => t.domain).filter(Boolean)
                )
              : null
          )
          .catch(() => null)
      : Promise.resolve({})
  const [
    readLibrary,
    suggestions,
    readNiche,
    readPicks,
    readExemplary,
    brands,
    catalog,
    workspace
  ] = await Promise.all([
    libraryRead,
    suggestionsRead,
    nicheRead,
    picksRead,
    exemplaryRead,
    brandsRead,
    catalogRead,
    workspaceNiche
  ])
  let library = readLibrary,
    niche = catalog?.items.length
      ? [...(readNiche ?? []), ...catalog.items]
      : readNiche,
    picks = readPicks,
    exemplary = readExemplary
  // Design/Text needs the original format for correct matching and counts.
  // Only that selected collection is measured; other collections stay light.
  if (selection.show !== 'all') {
    if (selection.source === 'competitors' && library)
      library = { ...library, items: await previews.hydrate(library.items) }
    else if (selection.source === 'niche' && niche)
      niche = await previews.hydrate(niche)
    else if (selection.source === 'picks' && picks)
      picks = await previews.hydrate(picks)
    else if (selection.source === 'exemplary' && exemplary)
      exemplary = await previews.hydrate(exemplary)
  }
  const view = inspirationView({
    context,
    library,
    suggestions,
    niche,
    industry: workspace?.industry === 'other' ? undefined : workspace?.industry,
    picks,
    exemplary,
    selection,
    observer: observerEnabled(),
    brands
  })
  // All-emails browsing filters/searches/sorts before any original download.
  // No off-page original and no other collection is needed for this response.
  let emails =
    selection.show === 'all'
      ? previews.hydrate(view.emails)
      : Promise.resolve(view.emails)
  if (catalog) emails = emails.then((items) => catalog.hydrate(items))
  return { view, emails }
}

/** Fully resolved view for consumers that do not stream their preview grid. */
export async function inspirationReadModel(
  context: ClientRequestContext,
  selection: InspirationSelection = allEmails
): Promise<InspirationView> {
  const { view, emails } = await prepareInspiration(context, selection)
  return { ...view, emails: await emails }
}
