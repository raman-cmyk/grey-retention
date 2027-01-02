import { ownNumbers } from '@/features/copy-qa/check'
import { localTimeCandidates } from '@/lib/local-time'
import 'server-only'
import { proposedAudienceId } from '@/features/segments/audience-proposal'
import { safeSegment } from '@/features/segments/describe'
import { checkSegment } from '@/features/segments/rules'
import { smallPhoto } from './sequence-cards'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { discountCap } from '@/features/offers/cap'
import { SupabaseOfferSource, usableNow } from '@/features/offers/source'
import { klaviyoReader } from '@/features/connections/klaviyo-reader'
import { readAudiences } from '@/lib/providers/klaviyo/history'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import {
  campaignAudiences,
  sendable
} from '@/features/email-replica/campaign-checks'
import { readReferenceOriginal } from './reference-layout'
import {
  needsProduct,
  setupMessages,
  SetupNeed,
  type SetupInput,
  type SetupPreview
} from './setup-contract'
import type { SetupDb } from './setup-store'

/** Recover missing cached segments with a bounded read; never create or invent a segment. */
export async function setupAudiences(
  db: SetupDb,
  tenant: string,
  service?: () => SetupDb | null
) {
  const cached = await campaignAudiences(db, tenant)
  if (cached.some((a) => /(?:^|[^0-9])90(?![0-9])/.test(a.label))) return cached
  try {
    // The member client cannot decrypt provider credentials. The caller
    // supplies worker access only after authenticating the workspace owner.
    const worker = service?.()
    if (!worker) return cached
    const client = await klaviyoReader(worker, tenant)
    if (!client) return cached
    const deadline = Date.now() + 8000
    const [fresh, saved] = await Promise.all([
      readAudiences(client, 'segment', () => Date.now() < deadline),
      readKlaviyoHistory(db, tenant)
    ])
    if (!fresh.complete || fresh.skipped) return cached
    const excluded = new Set(
      saved?.history.audiences.filter((a) => a.excludedOnly).map((a) => a.id) ??
        []
    )
    return fresh.records
      .filter((a) => a.active && !excluded.has(a.id) && sendable(a, saved))
      .map((a) => ({ id: a.id, label: a.name }))
  } catch {
    return cached
  }
}
/** True only when the saved connection says so (never on a failed read). */
async function klaviyoNotConnected(db: SetupDb, tenant: string) {
  const { data, error } = await db
    .from('workspace_connections')
    .select('status')
    .eq('tenant_id', tenant)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  return !error && data?.status !== 'connected'
}

export async function setupOptions(
  db: SetupDb,
  tenant: string,
  service?: () => SetupDb | null,
  /** Products a saved setup already has: an add-on among them stays (ONB-202). */
  keep?: readonly string[]
) {
  const [store, offers, audiences, catalog] = await Promise.all([
    ownStoreSource(db).read(tenant, { keep }),
    new SupabaseOfferSource(db).managed(tenant),
    setupAudiences(db, tenant, service),
    listCatalog(db, tenant, { synthetic: false, featurableOnly: true }).catch(
      () => []
    )
  ]).catch(async (error: unknown) => {
    // No catalog was ever read: say so when Klaviyo is not connected.
    if (
      (error as { code?: unknown } | null)?.code === 'plan_store_changed' &&
      (await klaviyoNotConnected(db, tenant))
    )
      throw new SetupNeed('Klaviyo is not connected yet', 'klaviyo')
    throw new Error(
      'Your brand sources could not be read. Refresh and try again.'
    )
  })
  if (store.sample)
    throw new SetupNeed(
      'Connect your real brand and Klaviyo catalog before creating campaigns.',
      'klaviyo'
    )
  // What the server allows too: the margin floor can be lower (PLN-039).
  const most = offers ? discountCap(offers).maxDiscountPercent : null
  const listed = new Map(catalog.map((product) => [product.id, product]))
  return {
    timezone: store.timezone,
    products: store.products
      .filter((p) => p.featurable)
      .map((p) => {
        const { unitsSold90d, image, pushedFirst } = listed.get(p.id) ?? {}
        const photo = image ? smallPhoto(image) : null
        return {
          id: p.id,
          title: p.title,
          ...(unitsSold90d ? { unitsSold90d } : {}),
          ...(pushedFirst ? { pushedFirst } : {}),
          ...(photo ? { image: photo } : {})
        }
      }),
    /** Offers that could not be read are not "no offers". */
    offersUnread: !offers,
    maxDiscountPercent: most,
    offers: (offers?.codes ?? [])
      .filter((c) => usableNow(c) && most !== null && c.percent <= most)
      .map((c) => ({
        id: c.id,
        code: c.code,
        percent: c.percent,
        expiresAt: c.expiresAt
      })),
    audiences
  }
}
/** GROS-ASK-004: no email could say it and pass, so he hears why. */
export function refuseOverMax(message: string | undefined, max: number) {
  const over = [...ownNumbers(message).discounts].find(
    (percent) => percent > max
  )
  if (over !== undefined)
    throw new SetupNeed(
      max > 0
        ? `Your email says ${over}% off, but the most you allow is ${max}%. Tell me another percent, or change your max discount.`
        : `Your email says ${over}% off, but you allow no discounts yet. Tell me to leave it out, or set your max discount.`,
      'codes'
    )
}
/** Reads current sources again for both preview and submission. Nothing here calls AI or writes to Klaviyo. */
export async function prepareSetup(
  db: SetupDb,
  tenant: string,
  timezone: string,
  input: SetupInput,
  now = Date.now(),
  service?: () => SetupDb | null
): Promise<SetupPreview> {
  if (input.brief.length < 2) throw new Error('Add a brief before reviewing.')
  if (input.mode === 'steal' && !input.reference)
    throw new Error('Choose a reference design before reviewing.')
  const options = await setupOptions(db, tenant, service, input.productIds)
  if (options.timezone !== timezone)
    throw new Error(
      'Your brand timezone changed. Reopen the setup and review its dates.'
    )
  const messages = setupMessages(input, timezone, now)
  if (!messages.some((m) => !m.skipped))
    throw new Error('Keep at least one message.')
  const hasEmail = messages.some((m) => !m.skipped && m.channel !== 'sms')
  if (hasEmail && !input.productIds.length) {
    if (needsProduct(input))
      throw new Error('Choose at least one product for your email.')
    if (input.channel === 'email_design') {
      if (!input.reference) throw new Error('Choose a design for your email.')
      // His own discount is the offer here: Claude could not pass one over his
      // max, so he hears it now.
      if (!options.offersUnread)
        refuseOverMax(input.brief, options.maxDiscountPercent ?? 0)
    }
  }
  if (hasEmail && !input.audience)
    throw new Error('Choose an audience for your email.')
  if (
    messages.some(
      (m) =>
        !m.skipped &&
        m.channel !== 'sms' &&
        !m.reference &&
        localTimeCandidates(`${m.date}T${m.time}`, timezone).length > 1
    )
  )
    throw new Error(
      'Choose an unambiguous send time for this email. Its draft builder cannot retain a repeated clock hour.'
    )
  const products = input.productIds.map((id) => {
    const product = options.products.find((p) => p.id === id)
    if (!product)
      throw new SetupNeed(
        'A selected product is no longer available to feature. Choose another product.',
        'product'
      )
    return product
  })
  const proposed = input.audienceProposal
  if (proposed && !checkSegment(safeSegment(proposed.segment, 'email')).ok)
    throw new Error('Describe the campaign audience again before continuing.')
  const audience = hasEmail
    ? proposed
      ? { id: proposedAudienceId, label: proposed.segment.name }
      : options.audiences.find((a) => a.id === input.audience)
    : { id: '', label: 'Choose a verified SMS segment before Klaviyo export' }
  if (!audience)
    throw new Error(
      'Choose a verified engaged audience. Other segments need eligibility and exposure checks before delivery.'
    )
  const offer =
    input.offerCode === null
      ? null
      : options.offers.find((o) => o.code === input.offerCode)
  if (offer === undefined && options.offersUnread)
    throw new Error(
      'Your offers could not be read just now. Refresh and try again.'
    )
  if (offer === undefined)
    throw new SetupNeed(
      'This offer is no longer approved or exceeds your discount limit.',
      'codes'
    )
  for (const message of messages.filter((m) => !m.skipped)) {
    if (
      offer?.expiresAt &&
      Date.parse(offer.expiresAt) <= Date.parse(message.instant)
    )
      throw new SetupNeed(
        `The selected offer expires before ${message.title}. Choose a different offer or date.`,
        'codes'
      )
  }
  const references = [
    ...new Set(
      messages
        .filter((m) => !m.skipped)
        .map((m) => m.reference)
        .filter((r): r is string => !!r)
    )
  ]
  const reads = await Promise.all(
    references.map((id) => readReferenceOriginal(db, tenant, id))
  ).catch(() => {
    throw new Error(
      'Reference designs could not be read. Refresh and try again.'
    )
  })
  if (reads.some((r) => !r))
    throw new Error(
      'A selected reference is no longer available. Pick another design from Competitors.'
    )
  return {
    timezone,
    messages,
    products,
    audience,
    offer: offer
      ? { id: offer.id, code: offer.code, percent: offer.percent }
      : null,
    warnings: [
      ...(messages.some((m) => !m.skipped && m.channel === 'sms')
        ? [
            'Save SMS copy and an opted-in segment, then review and schedule in Klaviyo.'
          ]
        : []),
      'Emails are created as drafts. Scheduling requires the finished content, current audience and calendar checks.'
    ]
  }
}
