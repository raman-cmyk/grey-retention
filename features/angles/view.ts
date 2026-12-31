import { angleKey, type AngleKind } from './words'

/** ANGLE-001: one angle as stored, and the one line of proof beside it. */
export type AngleRow = {
  id: string
  words: string
  kind: AngleKind
  niche: string | null
  state: 'suggested' | 'approved' | 'rejected'
  revision: number
  ad_source: 'ads_manager' | 'ads_library' | null
  ad_count: number | null
  ad_spend: number | null
  ad_purchases: number | null
  ad_purchase_value: number | null
  ad_roas: number | null
  ad_currency: string | null
  /** `owner`: he wrote it himself (UI-BRAND-12). */
  found_in?: 'emails' | 'ads' | 'owner'
}

/** What the brand's sent emails with this angle did. */
export type EmailProof = {
  emails: number
  /** How many of them have results in Klaviyo. */
  withResults: number
  /** The sales of those with results; null while none has any. */
  sales: number | null
  /** How many of those with results also had an offer. */
  withOffer: number
  /** The sales of those without an offer: the angle's own. */
  salesWithoutOffer: number
}

export type Angle = {
  id: string
  words: string
  kind: AngleKind
  niche: string | null
  state: 'suggested' | 'approved'
  revision: number
  proof: string
  /** Sales stand behind it: ads that sold, or emails that sold without an offer. */
  bySales: boolean
  /** Money it brought in, only to put angles in order. */
  weight: number
}

/** At most this many angles are shown, and at most this many approved. */
export const maxAngles = 6

const count = (n: number, one: string, many: string) =>
  `${new Intl.NumberFormat('en-US').format(n)} ${n === 1 ? one : many}`

function money(amount: number, currency: string | null) {
  const whole = { maximumFractionDigits: 0 }
  if (currency)
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        ...whole
      }).format(amount)
    } catch {
      // A currency this runtime does not know: the number alone.
    }
  return new Intl.NumberFormat('en-US', whole).format(amount)
}

function adsLine(a: AngleRow) {
  const ads = count(a.ad_count ?? 0, 'ad', 'ads')
  if (a.ad_source !== 'ads_manager')
    return `Seen in ${ads}. Not proven by sales.`
  const sold = (a.ad_purchases ?? 0) > 0
  const parts = [
    ads,
    a.ad_spend === null ? '' : `${money(a.ad_spend, a.ad_currency)} spent`,
    sold ? count(a.ad_purchases!, 'purchase', 'purchases') : '',
    sold && a.ad_roas !== null ? `${a.ad_roas.toFixed(1)} ROAS` : ''
  ].filter(Boolean)
  return `${parts.join(' · ')}${sold ? '' : '. Not proven by sales.'}`
}

function emailLine(e: EmailProof, currency: string | null) {
  const emails = count(e.emails, 'past email', 'past emails')
  if (e.sales === null) return `Used in ${emails}. No sales numbers yet.`
  const offers = e.withOffer
    ? ` · ${e.withOffer === e.withResults ? (e.withResults === 1 ? 'it' : 'all') : e.withOffer} had an offer`
    : ''
  // The sales are said only of the emails they came from.
  const from =
    e.withResults === e.emails
      ? emails
      : `${e.withResults} of ${emails} with results`
  return `${from} · ${money(e.sales, currency)} in sales${offers}`
}

/** One line of proof, built only from stored numbers: the strongest there is. */
export function angleProof(
  a: AngleRow,
  emails: EmailProof | null,
  currency: string | null
): Pick<Angle, 'proof' | 'bySales' | 'weight'> {
  const adsSold = a.ad_source === 'ads_manager' && (a.ad_purchases ?? 0) > 0
  const adSales = adsSold
    ? (a.ad_purchase_value ?? (a.ad_spend ?? 0) * (a.ad_roas ?? 0))
    : 0
  const emailSold = !!emails && emails.salesWithoutOffer > 0
  const bySales = adsSold || emailSold
  const weight = Math.max(adSales, emails?.salesWithoutOffer ?? 0)
  const proof =
    adsSold || (a.ad_source === 'ads_manager' && !emails?.emails)
      ? adsLine(a)
      : emails?.emails
        ? emailLine(emails, currency)
        : a.ad_source
          ? adsLine(a)
          : a.found_in === 'owner'
            ? 'Added by the owner.'
            : 'No proof yet.'
  return { proof, bySales, weight }
}

export type EmailTag = {
  angle_id: string | null
  angle_offer: string | null
  results: Record<string, number> | null
}

/** The sent emails' own results, added up for each angle. */
export function emailProofs(tags: readonly EmailTag[]) {
  const out = new Map<string, EmailProof>()
  for (const t of tags) {
    if (!t.angle_id) continue
    const p = out.get(t.angle_id) ?? {
      emails: 0,
      withResults: 0,
      sales: null,
      withOffer: 0,
      salesWithoutOffer: 0
    }
    const sales = t.results?.conversion_value
    p.emails++
    if (typeof sales === 'number' && Number.isFinite(sales)) {
      p.withResults++
      p.sales = (p.sales ?? 0) + sales
      if (t.angle_offer) p.withOffer++
      else p.salesWithoutOffer += sales
    }
    out.set(t.angle_id, p)
  }
  return out
}

/**
 * Approved first, then the best proven; refused ones never, nor a suggestion
 * no email or ad uses any more.
 */
export function rankedAngles(
  rows: readonly AngleRow[],
  tags: readonly EmailTag[],
  currency: string | null
): Angle[] {
  const proofs = emailProofs(tags)
  return rows
    .flatMap((a): Angle[] =>
      a.state === 'rejected' ||
      (a.state === 'suggested' && !a.ad_source && !proofs.has(a.id))
        ? []
        : [
            {
              id: a.id,
              words: a.words,
              kind: a.kind,
              niche: a.niche,
              state: a.state,
              revision: a.revision,
              ...angleProof(a, proofs.get(a.id) ?? null, currency)
            }
          ]
    )
    .sort(
      (a, b) =>
        Number(b.state === 'approved') - Number(a.state === 'approved') ||
        Number(b.bySales) - Number(a.bySales) ||
        b.weight - a.weight ||
        angleKey(a.words).localeCompare(angleKey(b.words))
    )
}
