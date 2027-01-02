import { assertUnchangedDraft } from '@/lib/providers/klaviyo/unchanged-draft'
import { assertDraftAudience } from '@/lib/providers/klaviyo/draft-audience'
import 'server-only'
import { builtEmail, codeWorksNow } from '@/features/email-build/build'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { SupabaseOfferSource } from '@/features/offers/source'
import { checkCopy } from '@/features/copy-qa/check'
import { hardProblems } from '@/features/email-build/hard-checks'
import {
  checkCampaignLinks,
  checkSendWindow
} from '@/features/email-replica/campaign-checks'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import type { DeliveryDb, DeliveryJob } from './delivery-store'
/** Both owner clicks and autopilot pass exactly the same fresh checks. */
export async function buildDeliveryPreflight(
  db: DeliveryDb,
  job: DeliveryJob,
  client: KlaviyoClient,
  /** CAMP-MOVE-001: still scheduled in Klaviyo, and only its day changes. */
  moving = false
) {
  const email = builtEmail.parse(job.snapshot_email)
  if (email.sample) throw new Error('Sample emails cannot be scheduled.')
  if (Date.parse(job.send_at) < Date.now() + 15 * 60000)
    throw new Error('Review a future send time at least 15 minutes away.')
  const [source, store] = await Promise.all([
    db
      .from('email_builds')
      .select('email,state,sample_draft,klaviyo_campaign_id')
      .eq('tenant_id', job.tenant_id)
      .eq('id', job.build_id)
      .maybeSingle(),
    ownStoreSource(db).read(job.tenant_id, { keep: email.productIds })
  ])
  if (
    source.error ||
    !source.data ||
    source.data.state !== 'drafted' ||
    source.data.sample_draft ||
    source.data.klaviyo_campaign_id !== job.campaign_id ||
    JSON.stringify(builtEmail.parse(source.data.email)) !==
      JSON.stringify(email)
  )
    throw new Error('The saved draft changed. Review the current version.')
  if (store.sample)
    throw new Error('Your real brand and catalog must be available.')
  if (store.timezone !== job.timezone)
    throw new Error(
      'Your store timezone changed. Review the campaign send date again.'
    )
  const products = store.products.filter((p) => p.featurable)
  if (email.productIds.some((id) => !products.some((p) => p.id === id)))
    throw new Error('A selected product is no longer available to feature.')
  const offers = new SupabaseOfferSource(db)
  if (
    email.code &&
    (await codeWorksNow(
      email.code ?? '',
      offers,
      job.tenant_id,
      job.send_at,
      email.offer
    )) !== 'ok'
  )
    throw new Error(
      'The approved offer changed or expired. Regenerate the draft.'
    )
  const rules = await offers.offers(job.tenant_id, job.send_at)
  if (!rules) throw new Error('Current offer rules could not be read.')
  const layouts = [
    ...new Set([email.html, ...(email.designA ? [email.designA] : [])])
  ]
  const subjects = [
    ...new Set([email.subject, ...(email.subjectB ? [email.subjectB] : [])])
  ]
  for (const html of layouts)
    for (const subject of subjects) {
      const qa = checkCopy({
        draft: {
          subject,
          preview: email.preheader,
          blocks: [{ id: 'email', text: html }]
        },
        facts: {
          ...store.facts,
          bannedPhrases: [
            ...store.facts.bannedPhrases,
            ...(store.neverWords ?? [])
          ]
        },
        maxDiscountPercent: rules.maxDiscountPercent ?? 0,
        codes: rules.codes,
        productNames: products.map((p) => p.title),
        sendAt: job.send_at,
        ownerMessage: email.ownerMessage
      })
      if (
        !qa.pass ||
        hardProblems(html, {
          maxDiscountPercent: rules.maxDiscountPercent ?? 0,
          known: products.map((p) => p.title),
          brandName: store.brand.name,
          letter: email.format === 'text',
          subject,
          preheader: email.preheader
        }).length
      )
        throw new Error(
          'The draft no longer passes the current brand and content checks.'
        )
    }
  if (!moving)
    await assertUnchangedDraft(
      client,
      job.campaign_id,
      job.message_id,
      job.snapshot_push
    )
  const checks = job.snapshot_push.checks
  if (
    !Array.isArray(checks) ||
    !checks.length ||
    checks.some(
      (c) => !c || typeof c !== 'object' || !('pass' in c) || c.pass !== true
    )
  )
    throw new Error(
      'The saved provider draft has no complete passing delivery checks.'
    )
  await assertDraftAudience(
    client,
    job.campaign_id,
    job.message_id,
    email.audienceId,
    email.excludedAudienceIds
  )
  await checkSendWindow(
    db,
    job.tenant_id,
    store.timezone,
    job.send_at,
    email.audienceId,
    job.message_id
  )
  for (const html of layouts) await checkCampaignLinks(html, store.brand.site)
  return email
}
