import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  trackedSummaries,
  type TrackedSummary
} from '@/features/competitors/inbox/brand-summary'
import { observerEnabled } from '@/features/competitors/inbox/observer-sheet'
import { deferredPreviews } from '@/features/competitors/inbox/deferred-previews'
import {
  domainShape,
  isSampleDomain
} from '@/features/competitors/library/inspirations/domain'
import {
  domainLimit,
  referenceLibrary,
  type ReferenceLibraryData
} from '@/features/competitors/library/reference-library/data'
import type {
  LibraryItem,
  ShowFilter
} from '@/features/competitors/library/reference-library/model'
import {
  readCompetitorSuggestions,
  type CompetitorSuggestion
} from '@/features/brand/onboarding/suggested-competitors'
import { industryName } from '@/features/competitors/intelligence/taxonomy'
import { validTimezone } from '@/lib/brand-time'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { nicheEmails } from './niche-read'
import { bestPicks } from './picks-read'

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
export type InspirationSource = 'competitors' | 'niche' | 'picks'
export type InspirationSelection = {
  source: InspirationSource
  show: ShowFilter
  /** A brand's website, or null for every brand. */
  brand: string | null
  /** How many emails are listed; absent, the first `emailsPerPage`. */
  shown?: number
  /** Search words in the subject, sender and readable email body. */
  q?: string
}
export const allEmails: InspirationSelection = {
  source: 'competitors',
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
}): InspirationSelection {
  const source = one(params.source)
  const show = one(params.show)
  const brand = one(params.brand)
  const q = (Array.isArray(params.q) ? params.q[0] : params.q)
    ?.replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
  // Whole pages only, up to the most; anything else is the first page.
  const shown = /^\d{1,4}$/.test(one(params.shown))
    ? Number(one(params.shown))
    : 0
  return {
    source: source === 'niche' || source === 'picks' ? source : 'competitors',
    show: show === 'design' || show === 'text' ? show : 'all',
    brand: brand.length <= 200 && domainShape.test(brand) ? brand : null,
    ...(q ? { q } : {}),
    ...(shown > emailsPerPage &&
    shown <= mostEmails &&
    shown % emailsPerPage === 0
      ? { shown }
      : {})
  }
}

/** A brand in the brand filter, with how many listed emails it has. */
export type InspirationBrand = { domain: string; name: string; emails: number }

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
  unread: ('library' | 'suggestions' | 'niche' | 'picks')[]
}

export type InspirationInput = {
  context: Pick<ClientRequestContext, 'tenantRole' | 'timezone'>
  library: ReferenceLibraryData | null
  suggestions: CompetitorSuggestion[] | null
  /** The niche's emails; null when they could not be read. */
  niche?: LibraryItem[] | null
  /** GROS's best picks, in their order; null when they could not be read. */
  picks?: LibraryItem[] | null
  selection?: InspirationSelection
  /** Real brands can be followed (the Observer source is on). */
  observer?: boolean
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
  const tracked = library?.tracked ?? []
  const followed = new Set(tracked.map((t) => t.domain))
  const source =
    selection.source === 'niche'
      ? (input.niche ?? [])
      : selection.source === 'picks'
        ? (input.picks ?? [])
        : (library?.items ?? []).filter((i) => i.source !== 'template')
  const shown = source.filter(
    (i) => selection.show === 'all' || i.format === selection.show
  )
  const perBrand = new Map<string, InspirationBrand>()
  for (const item of shown)
    if (item.domain) {
      const brand = perBrand.get(item.domain) ?? {
        domain: item.domain,
        name: item.from || item.domain,
        emails: 0
      }
      brand.emails++
      perBrand.set(item.domain, brand)
    }
  const industry = input.suggestions?.[0]?.industry
  const searchWords = (selection.q ?? '')
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  const matching = shown.filter((i) => {
    if (selection.brand && i.domain !== selection.brand) return false
    if (!searchWords.length) return true
    const text =
      `${i.title} ${i.from} ${i.domain ?? ''} ${i.text}`.toLocaleLowerCase()
    return searchWords.every((word) => text.includes(word))
  })
  // Best picks keep the order they come in; the others, newest first.
  if (selection.source !== 'picks')
    matching.sort((a, b) => b.at.localeCompare(a.at))
  const listed = Math.min(shownOf(selection), mostEmails)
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
    emails: matching.slice(0, listed),
    more: Math.max(0, Math.min(matching.length, mostEmails) - listed),
    total: matching.length,
    followed: [...followed],
    unread
  }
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
  const suggestionsRead = (async () => {
    if (!db || !service) return null
    return readCompetitorSuggestions(db, context.tenantId, { service })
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
  const [readLibrary, suggestions, readNiche, readPicks] = await Promise.all([
    libraryRead,
    suggestionsRead,
    nicheRead,
    picksRead
  ])
  let library = readLibrary,
    niche = readNiche,
    picks = readPicks
  // Design/Text needs the original format for correct matching and counts.
  // Only that selected collection is measured; other collections stay light.
  if (selection.show !== 'all') {
    if (selection.source === 'competitors' && library)
      library = { ...library, items: await previews.hydrate(library.items) }
    else if (selection.source === 'niche' && niche)
      niche = await previews.hydrate(niche)
    else if (selection.source === 'picks' && picks)
      picks = await previews.hydrate(picks)
  }
  const view = inspirationView({
    context,
    library,
    suggestions,
    niche,
    picks,
    selection,
    observer: observerEnabled()
  })
  // All-emails browsing filters/searches/sorts before any original download.
  // No off-page original and no other collection is needed for this response.
  return {
    view,
    emails:
      selection.show === 'all'
        ? previews.hydrate(view.emails)
        : Promise.resolve(view.emails)
  }
}

/** Fully resolved view for consumers that do not stream their preview grid. */
export async function inspirationReadModel(
  context: ClientRequestContext,
  selection: InspirationSelection = allEmails
): Promise<InspirationView> {
  const { view, emails } = await prepareInspiration(context, selection)
  return { ...view, emails: await emails }
}
