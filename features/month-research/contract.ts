/**
 * MONTH-RESEARCH-001: what GROS finds out before it plans a month. Shared by
 * the reader, the planner (Ask GROS tool `month_research`) and the screen.
 *
 * Every fact is read or counted in code. A source that could not be read is
 * `unavailable` with the reason, a source that was read and holds nothing is
 * `none`. Nothing here is ever written by a model.
 */
export const researchKeys = [
  'campaigns',
  'products',
  'customers',
  'content',
  'commercial'
] as const
export type ResearchKey = (typeof researchKeys)[number]
export const researchLabels: Record<ResearchKey, string> = {
  campaigns: 'Past campaigns',
  products: 'Products',
  customers: 'Customers',
  content: 'Stories and reviews',
  commercial: 'Offers and dates'
}

export type ResearchItem = {
  key: string
  label: string
  state: 'found' | 'none' | 'unavailable'
  /** Why it is unavailable, in plain words. Always set then. */
  why?: string
  /** What the data does and does not say. */
  note?: string
  data?: unknown
}

/** A pattern counted in code, with the numbers it rests on. */
export type Finding = {
  /** Stable, for code: `theme:education`, `product:gaining:<id>`. */
  key: string
  /** One plain sentence. */
  finding: string
  /** The numbers behind it. */
  evidence: string
  /** What it means for the next calendar. */
  use: string
  /** `early`: only few emails stand behind it. */
  strength: 'strong' | 'early'
}

export type ResearchSection = {
  key: ResearchKey
  label: string
  items: ResearchItem[]
  findings: Finding[]
}

export type EmailTheme =
  'education' | 'product' | 'offer' | 'reviews' | 'story' | 'seasonal'
export type AudienceKind = 'prospects' | 'customers'

/** One email the store sent, with everything that is known about it. */
export type PastCampaign = {
  /** Klaviyo's message id, and its campaign id. */
  id: string
  campaignId: string | null
  name: string
  subject: string | null
  /** In the store's own time. */
  date: string
  time: string
  weekday: string
  theme: EmailTheme | null
  /** How the theme is known; `words`: judged from its subject and name. */
  themeFrom: 'plan' | 'angle' | 'words' | null
  /** The approved or found reason to buy, in words. */
  angle: string | null
  products: string[]
  /** Names of lists and segments; null: not read. */
  audience: string[] | null
  /** Judged from the audience's name; null when the name does not say. */
  audienceKind: AudienceKind | null
  recipients: number | null
  delivered: number | null
  clickRate: number | null
  /** Orders for each recipient. */
  orderRate: number | null
  revenue: number | null
  revenuePerRecipient: number | null
  unsubscribeRate: number | null
  spamRate: number | null
  /** The code or offer in words; `true`: it speaks of an offer; null: none. */
  discount: string | true | null
  /** Its page in GROS with the real design. */
  design: string | null
  /** The library email it was designed after, for emails GROS made. */
  reference: string | null
  /** Its orders are still coming in, so it is never compared. */
  collecting: boolean
}

export type MonthResearch = {
  /** YYYY-MM, the month that is planned. */
  month: string
  preparedAt: string
  /** A newer read of Klaviyo, Shopify or the website is under way. */
  reading: boolean
  currency: string | null
  campaigns: PastCampaign[]
  sections: ResearchSection[]
}

export const found = (
  key: string,
  label: string,
  data: unknown,
  note?: string
): ResearchItem => ({
  key,
  label,
  state: 'found',
  data,
  ...(note ? { note } : {})
})
export const nothing = (
  key: string,
  label: string,
  note?: string
): ResearchItem => ({ key, label, state: 'none', ...(note ? { note } : {}) })
export const unavailable = (
  key: string,
  label: string,
  why: string
): ResearchItem => ({ key, label, state: 'unavailable', why })
/** A list that was read: found, or none when it is empty. */
export const listed = (
  key: string,
  label: string,
  rows: readonly unknown[],
  note?: string
) => (rows.length ? found(key, label, rows, note) : nothing(key, label, note))
