import 'server-only'
import { brandOfferInventory } from '@/features/brand-profile/offers'
import { brandBookView } from '@/features/brand-profile/book-view'
import type { DiscountCode } from '@/features/copy-qa/check'
import type { Store } from '@/features/email-build/ports'
import { findPatterns } from '@/features/learning/patterns'
import { sentEmail } from '@/features/learning/run'
import {
  listCatalog,
  type CatalogEntry
} from '@/features/onboarding/catalog/read'
import { listFindings } from '@/features/onboarding/findings'
import {
  attributionDays,
  minRecipients
} from '@/features/onboarding/history/facts'
import {
  readKlaviyoHistory,
  type StoredHistory
} from '@/features/onboarding/history/read'
import { listEmailResults, type EmailResult } from '@/features/results/read'
import { numbers } from '@/features/results/read-model'
import type { ClientDesignDb } from './store'

export function rankedCampaignProducts(
  catalog: readonly CatalogEntry[],
  available: ReadonlySet<string>,
  selected: ReadonlySet<string>
) {
  return catalog
    .filter((product) => available.has(product.id) && product.unitsSold90d > 0)
    .sort(
      (a, b) =>
        b.unitsSold90d - a.unitsSold90d ||
        (a.bestsellerRank ?? Infinity) - (b.bestsellerRank ?? Infinity) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id)
    )
    .map((product, index) => ({
      product_id: product.id,
      title: product.title,
      url: product.url,
      rank: index + 1,
      units_sold_90d: product.unitsSold90d,
      units_sold_30d: product.unitsSold30d,
      selected_for_job: selected.has(product.id)
    }))
}

export function measuredCampaignExamples(
  history: StoredHistory | null,
  now: number
) {
  if (!history?.live || !history.history.parts.campaignReport) return []
  const messages = history.history.sent
  const counts = new Map<string, number>()
  for (const email of messages) {
    const id = email.campaignId ?? email.id
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return messages
    .flatMap((email) => {
      const age = (now - Date.parse(email.sentAt)) / 86_400_000
      if (
        !email.subject ||
        !email.recipients ||
        email.recipients < minRecipients ||
        !email.revenue ||
        !Number.isFinite(age) ||
        age < attributionDays ||
        age > 90 ||
        email.collecting ||
        email.abTest ||
        counts.get(email.campaignId ?? email.id) !== 1
      )
        return []
      return [
        {
          campaign_id: email.campaignId ?? email.id,
          subject: email.subject,
          preview_text: email.preview,
          sent_at: email.sentAt,
          recipients: email.recipients,
          revenue: email.revenue,
          revenue_per_recipient: email.revenue / email.recipients
        }
      ]
    })
    .sort((a, b) => b.revenue_per_recipient - a.revenue_per_recipient)
}

export function measuredCampaignAngles(
  results: readonly EmailResult[],
  now: number
) {
  const angles = new Map<
    string,
    { angle: string; sends: number; recipients: number; revenue: number }
  >()
  const campaigns = new Set<string>()
  for (const result of results) {
    const age = (now - Date.parse(result.sentAt ?? '')) / 86_400_000
    const angle =
      typeof result.planned.angle === 'string'
        ? result.planned.angle.trim().slice(0, 300)
        : ''
    if (
      !angle ||
      result.sample ||
      result.status !== 'sent' ||
      !result.final ||
      !result.complete ||
      result.changed ||
      result.designChanged ||
      result.designEvidence ||
      !Number.isFinite(age) ||
      age < attributionDays ||
      age > 90 ||
      campaigns.has(result.campaignId) ||
      result.results.length !== 1
    )
      continue
    const totals = numbers(result.results)
    if (!totals || totals.recipients < minRecipients || totals.revenue === null)
      continue
    campaigns.add(result.campaignId)
    const key = angle.toLowerCase().replace(/\s+/g, ' ')
    const group = angles.get(key) ?? {
      angle,
      sends: 0,
      recipients: 0,
      revenue: 0
    }
    group.sends++
    group.recipients += totals.recipients
    group.revenue += totals.revenue
    angles.set(key, group)
  }
  return [...angles.values()]
    .map((angle) => ({
      ...angle,
      revenue_per_recipient: angle.revenue / angle.recipients,
      repeated: angle.sends >= 3
    }))
    .sort(
      (a, b) =>
        Number(b.repeated) - Number(a.repeated) ||
        b.revenue_per_recipient - a.revenue_per_recipient ||
        b.sends - a.sends
    )
}

export async function readCampaignContext(
  db: ClientDesignDb,
  tenantId: string,
  input: {
    products: Store['products']
    store: Store
    eligibleOffers: DiscountCode[]
    offer: DiscountCode | null
    planningAt: string
    /** GROS-ASK-005: set for an email about no product. */
    ownerMessage?: string
  },
  offerOffset = 0
) {
  const [catalog, findings, observed, book, results] = await Promise.all([
    listCatalog(db, tenantId, { synthetic: false, featurableOnly: true }).catch(
      () => null
    ),
    listFindings(db, tenantId).catch(() => null),
    readKlaviyoHistory(db, tenantId).catch(() => null),
    db
      .from('brand_books')
      .select('version,content,written_by,created_at')
      .eq('tenant_id', tenantId)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
    listEmailResults(db, tenantId, 200).catch(() => null)
  ])
  const now = Date.now()
  const liveHistory = observed?.live ? observed : null
  const offers = brandOfferInventory(
    (findings ?? [])
      .filter((finding) => finding.pass !== 'sample')
      .map((finding) => ({ ...finding, created_at: finding.createdAt })),
    liveHistory,
    now
  )
  const bookView = !book.error && book.data ? brandBookView(book.data) : null
  const bookReading = bookView?.sample ? null : bookView?.reading
  const historyStatus = !liveHistory
    ? 'unavailable'
    : offers.historyPartial
      ? 'partial'
      : 'complete'
  const rankedOffers = offers.offers.map(
    ({ key, label, terms, kind, code, value, campaigns, results }) => ({
      key,
      label: label.slice(0, 300),
      terms: terms.slice(0, 500),
      kind,
      code,
      percent: typeof value.percent === 'number' ? value.percent : null,
      sent_campaigns: campaigns,
      measured_result: results,
      leading_by_revenue_per_recipient: key === offers.leading
    })
  )
  const sent = (results ?? []).flatMap((result) => sentEmail(result) ?? [])
  const learned = findPatterns(sent, now).filter(
    (pattern) => pattern.kind === 'do' && pattern.dimension === 'email_type'
  )
  const none = input.ownerMessage !== undefined
  const selected = none ? [] : input.products.map(({ id }) => id)
  const available = input.store.products.flatMap(({ id, featurable, image }) =>
    featurable && image ? [id] : []
  )
  const end = offerOffset + 30
  return {
    selected_product_ids: selected,
    winning_products: rankedCampaignProducts(
      none ? [] : (catalog ?? []),
      new Set(available),
      new Set(selected)
    ),
    ranked_by: 'units_sold_90d',
    catalog_sales_available: catalog !== null,
    offers: {
      usable_for_this_send: input.offer ? [input.offer] : input.eligibleOffers,
      selected: input.offer,
      confirmed_free_shipping: input.store.facts.freeShipping,
      planned_at: input.planningAt,
      historical_evidence: rankedOffers.slice(offerOffset, end),
      evidence_total: rankedOffers.length,
      reported_at: offers.historyAt,
      history_status: historyStatus,
      currency: offers.currency,
      next_offset: end < rankedOffers.length ? end : null
    },
    angles: {
      positioning: bookReading?.positioning ?? null,
      brand_book:
        bookReading?.parts.find(
          (group) => group.label === 'Reasons to buy to lead with'
        )?.lines ?? [],
      observed_brand_messaging: [
        ...new Set(
          (findings ?? []).flatMap((finding) =>
            finding.topic === 'angle' && finding.pass !== 'sample'
              ? [finding.statement]
              : []
          )
        )
      ].slice(0, 30),
      measured_angles: measuredCampaignAngles(results ?? [], now),
      measured_email_types: learned.map(({ value, why, evidence }) => ({
        email_type: value,
        result: why,
        sends: evidence.length,
        metric: 'click_rate'
      })),
      top_campaign_examples: measuredCampaignExamples(liveHistory, now).slice(
        0,
        10
      )
    }
  }
}
