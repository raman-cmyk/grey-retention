import type { Route } from 'next'
import { startDraftHref } from '@/features/drafts/href'
import type { SafePreview } from '@/features/email-generation/safe-preview'

/**
 * The ONE reference library (UIR-022, OWNER_JOURNEYS §18 decision 12): the
 * same tabs, counts, search and cards on the Inspiration page, in New draft
 * and in the editor's design picker.
 */
export const libraryTabs = ['competitors', 'yours', 'best'] as const
export type LibraryTab = (typeof libraryTabs)[number]

export const tabLabel: Record<LibraryTab, string> = {
  competitors: 'Competitors',
  yours: 'Yours',
  best: 'Best picks'
}

/** Email Design (images and layout) or Email Text (mostly words). */
export type ReferenceFormat = 'design' | 'text'

export type LibraryItem = {
  id: string
  tab: LibraryTab
  /** Where a picked item leads: the kind of source it is. */
  source: 'competitor' | 'import' | 'template' | 'catalog'
  format: ReferenceFormat
  title: string
  /** The sender's domain for a competitor email, e.g. northwind.example. */
  domain: string | null
  /** Who sent it or where it came from, e.g. "Northwind Outdoor". */
  from: string
  /** ISO date-time it was received or saved. */
  at: string
  /** Server-sanitized markup (links off), or null for plain text. */
  preview: SafePreview | null
  /** Readable text, shown when there is no design and used by search. */
  text: string
  /** Sample (fixture) content, labelled as such. */
  sample: boolean
  /**
   * A picture of the whole email at 600px, taken when it arrived (INB-002):
   * a signed link that works for an hour, and the picture's height.
   */
  screenshot?: { url: string; width: number; height: number } | null
  /** Original HTML for direct, sandboxed display; pictures load in the browser. */
  original?: { html: string } | null
  /** GROS best picks (GROS-INS-003): the team's one sentence on why. */
  note?: string
  /** Admin library metadata used by the Competitors gallery. */
  catalog?: {
    brandKey: string | null
    search: string
    /** The season and occasion it was labelled with, in words. */
    moment?: string
    canUseDesign: boolean
  }
  /**
   * What the email is for, as GROS's labelling read it: sale, launch,
   * welcome, abandoned_cart… Null or absent while it is not labelled yet.
   */
  emailType?: string | null
}

/** A labelled email's type; nothing while it is untagged or unread. */
export function taggedEmailType(email: {
  labels_state?: string | null
  email_type?: string | null
}): string | null {
  return email.labels_state === 'tagged' && email.email_type
    ? email.email_type
    : null
}

const typeNames: Record<string, string> = {
  bogo: 'Buy one get one',
  faq: 'FAQ',
  ugc: 'UGC',
  winback: 'Win-back',
  bestsellers: 'Bestsellers',
  other: 'Other'
}

/** An email type for a person: new_arrivals → New arrivals. Pure. */
export function emailTypeName(type: string) {
  const named = typeNames[type]
  if (named) return named
  const words = type.replaceAll('_', ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export type ShowFilter = 'all' | ReferenceFormat

/** More than this many words per image makes it a text email. */
const wordsPerImage = 60

/** Same rule for the original email's stored section measurements. */
export function formatFromCounts(
  words: number,
  images: number
): ReferenceFormat {
  return images > 0 && words / images <= wordsPerImage ? 'design' : 'text'
}

/**
 * Email Design or Email Text from the markup itself: an email whose images
 * carry it (few words per image) is a design; one without images is text.
 * The old app tagged image-rich emails TEXT (OWNER_JOURNEYS §9).
 */
export function classifyFormat(
  html: string | null,
  text: string
): ReferenceFormat {
  if (!html) return 'text'
  const images = (html.match(/<img\b/gi) ?? []).length
  const words = text.split(/\s+/).filter(Boolean).length
  return formatFromCounts(words, images)
}

/**
 * A competitor email's Design or Text: the platform team's correction
 * when it made one (GROS-INS-003), otherwise the rule above.
 */
export function emailFormat(email: {
  safe_html: string | null
  text_content: string
  format_override?: string | null
  original_format?: ReferenceFormat
}): ReferenceFormat {
  return email.format_override === 'design' || email.format_override === 'text'
    ? email.format_override
    : (email.original_format ??
        classifyFormat(email.safe_html, email.text_content))
}

export type LibraryQuery = {
  tab: LibraryTab
  show: ShowFilter
  /** Free text; matches title, sender, domain and body text. */
  search: string
  /** Competitor domains to keep; empty keeps all. */
  domains: string[]
}

const normal = (value: string) =>
  value.toLocaleLowerCase('en').normalize('NFKD').replace(/\p{M}/gu, '')

/** Items in one tab that match the filters, newest first. */
export function filterLibrary(items: LibraryItem[], query: LibraryQuery) {
  const words = normal(query.search).split(/\s+/).filter(Boolean)
  return items
    .filter((item) => item.tab === query.tab)
    .filter((item) => query.show === 'all' || item.format === query.show)
    .filter(
      (item) =>
        !query.domains.length ||
        (item.domain !== null && query.domains.includes(item.domain))
    )
    .filter((item) => {
      if (!words.length) return true
      const haystack = normal(
        `${item.title} ${item.from} ${item.domain ?? ''} ${item.text}`
      )
      return words.every((word) => haystack.includes(word))
    })
    .sort((a, b) => b.at.localeCompare(a.at))
}

/** How many items each tab holds (the same numbers everywhere). */
export function tabCounts(items: LibraryItem[]) {
  const counts = { competitors: 0, yours: 0, best: 0 } as Record<
    LibraryTab,
    number
  >
  for (const item of items) counts[item.tab] += 1
  return counts
}

/** Cards shown per "Load more" step. */
export const pageSize = 20

/** The latest pasted or uploaded references read (newest first). */
export const latestUploads = 40

/**
 * Where "Use this design" leads (UI-OLDc, UI-USE): the GROS "Use this
 * design" screen with the email already chosen. A competitor email opens
 * Create email on a planned email (Inspiration shows the button on those
 * only); an upload opens the draft form; a saved layout, Inspiration.
 */
export function referenceHref(item: Pick<LibraryItem, 'id' | 'source'>) {
  if (item.source === 'competitor')
    return startDraftHref({ reference: item.id })
  if (item.source === 'import') return startDraftHref({ imported: item.id })
  return '/inspiration' as Route
}
