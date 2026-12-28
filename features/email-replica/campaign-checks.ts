import { withoutFooter } from '@/features/brand-footer/render'
import { assertUnchangedDraft } from '@/lib/providers/klaviyo/unchanged-draft'
import { assertDraftAudience } from '@/lib/providers/klaviyo/draft-audience'
import 'server-only'
import { checkCopy } from '@/features/copy-qa/check'
import {
  hardProblems,
  type HardCheck
} from '@/features/email-build/hard-checks'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { offersAt } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import {
  readCampaignMessages,
  readAudiences
} from '@/lib/providers/klaviyo/history'
import { liveSource } from '@/features/klaviyo-push/live'
import { imageSources } from '@/features/klaviyo-push/html'
import { replicaAssets } from './compile'
import { editedCampaign } from './campaign-content'
import { localDateTime } from '@/lib/local-time'
import { sendInstant, type ReferenceCampaign } from './campaign-contract'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import { onboardedStrategyData } from '@/features/onboarding/strategy-data'
import { emailLinks } from '@/features/release-qa/checks'
import type { CampaignDb } from './campaign-store'
import { brandPhotoAssets, storagePath } from './photo-assets'
import { replicaLinkIssues } from './link-issues'
import {
  designClaimEvidence,
  readBrandSocials,
  readDesignFacts
} from '@/features/client-design/brand-kit'
import { emailAddresses } from '@/features/client-design/qa'
import { registeredAssetUrls } from '@/features/client-design/assets'

/** Until advanced exposure rules are available, retain the safe engaged
 * segments and the conservative occupied-date rule for every new send. */
export const safeEngagedName = (name: string) =>
  /\bengaged(?=[\s_(-]|90|180)[^\n]*(?:90|180)(?!\d)|(?:\b90\b|\b180\b)[^\n]*\bengaged\b/i.test(
    name
  )
export async function campaignAudiences(db: CampaignDb, tenant: string) {
  const saved = await readKlaviyoHistory(db, tenant)
  if (
    !saved?.live ||
    !saved.history.parts.segments ||
    !saved.history.parts.audiences
  )
    return []
  return saved.history.audiences
    .filter(
      (a) =>
        a.active &&
        !a.excludedOnly &&
        a.kind === 'segment' &&
        safeEngagedName(a.name)
    )
    .map((a) => ({ id: a.id, label: a.name }))
}
const host = (url: string) => new URL(url).hostname.replace(/^www\./, '')
/** The same rule a passed Claude design meets: HTTPS links on the store, or
 * the brand's saved social profiles. */
function ownLinks(links: string[], site: string, socials: { url: string }[]) {
  return links.every((link) => {
    if (socials.some(({ url }) => url === link)) return true
    try {
      return new URL(link).protocol === 'https:' && host(link) === host(site)
    } catch {
      return false
    }
  })
}
/** Hard checks on looks only. The footer, links, offer, size and spam checks
 * always count. */
const looks = new Set<HardCheck>(['width', 'alt', 'access'])
export async function checkCampaignContent(
  db: CampaignDb,
  row: ReferenceCampaign,
  editing = false
) {
  if (!row.draft || !row.edits)
    throw new Error('Save the subject, preview text and campaign links first.')
  const store = await ownStoreSource(db).read(row.tenant_id, { keep: 'all' })
  if (store.sample)
    throw new Error('Connect your real brand and catalog before scheduling.')
  if (store.timezone !== row.timezone)
    throw new Error(
      'Your store timezone changed. Reopen this design and review the send time.'
    )
  const at = row.edits.date
    ? sendInstant(
        row.edits,
        row.timezone,
        Date.now(),
        ['pushing', 'scheduling'].includes(row.state) ? 60000 : 15 * 60000
      )
    : new Date().toISOString()
  const content = editedCampaign(row.draft, row.edits, store.brand.site)
  const offers = await offersAt(new SupabaseOfferSource(db), row.tenant_id, at)
  const draft = row.draft
  const ownerAccepted = row.checkpoint.ownerAccepted === true
  const claude = row.checkpoint.referenceEngine === 'client_claude'
  // The brand facts a Claude design was checked against are approved here too.
  const approvedClaims = claude
    ? designClaimEvidence(
        store.facts.approvedClaims,
        await readDesignFacts(db, row.tenant_id),
        [],
        []
      )
    : store.facts.approvedClaims
  const copyFailures = (
    email: Pick<typeof content, 'subject' | 'preview' | 'html'>
  ) =>
    checkCopy({
      draft: {
        subject: email.subject,
        preview: email.preview,
        blocks: [{ id: 'email', text: email.html }]
      },
      facts: {
        ...store.facts,
        approvedClaims,
        bannedPhrases: [
          ...store.facts.bannedPhrases,
          ...(store.neverWords ?? [])
        ]
      },
      ...offers,
      productNames: store.products.map((p) => p.title),
      sendAt: at
    }).failures.map((f) => f.reason)
  const approvedHtml = claude ? draft.html : undefined
  // A draft the owner accepted did not pass GROS checks. Before a send, its
  // own links and images are checked here instead of being trusted.
  const verify = !!approvedHtml && ownerAccepted && !editing
  const contentProblems = (
    email: Pick<typeof content, 'subject' | 'preview' | 'html'>
  ) => [
    // GROS wrote the footer itself, with the owner's own links and logo.
    ...replicaLinkIssues(withoutFooter(email.html), store, approvedHtml),
    ...copyFailures(email),
    ...hardProblems(email.html, {
      maxDiscountPercent: offers.maxDiscountPercent,
      known: [...store.products.map((p) => p.title), ...approvedClaims],
      brandName: store.brand.name,
      subject: email.subject,
      preheader: email.preview
    })
      // How it looks is the owner's call once they accepted what they saw.
      .filter((p) => !(ownerAccepted && looks.has(p.check)))
      .map((p) => p.problem)
  ]
  // The owner already saw the accepted draft's open points. Saving an edit
  // must work; it may not add a new problem.
  const known = new Set(editing && ownerAccepted ? contentProblems(draft) : [])
  const problems = contentProblems(content).filter((p) => !known.has(p))
  const addresses = verify
    ? emailAddresses(withoutFooter(draft.html))
    : undefined
  if (addresses === null)
    problems.push(
      'This email uses code that mail apps block. Open it in Claude to fix it.'
    )
  else if (
    addresses &&
    !ownLinks(
      addresses.links,
      store.brand.site,
      await readBrandSocials(db, row.tenant_id)
    )
  )
    problems.push(
      'A link in this email leaves your store. Open it in Claude to change it.'
    )
  const featurable = store.products.filter((p) => p.featurable)
  // PHOTO-TAG-001: the designer may also use tagged gallery and site photos
  // and cut-outs. A cut-out's signed link changes on every read, so it is
  // matched by its stored path.
  const brand = await brandPhotoAssets(db, row.tenant_id, featurable)
  const assets = replicaAssets({
    ...store,
    products: featurable,
    photos: brand.photos
  })
  // Client Claude's successful submission verified the exact hosted artwork
  // against this job. An edit still needs approval for any new image source.
  const approvedImages = verify
    ? await registeredAssetUrls(row.tenant_id, row.id)
    : new Set(approvedHtml ? imageSources(approvedHtml) : [])
  const allowed = (image: string) => {
    if (assets.has(image) || approvedImages.has(image)) return true
    const path = storagePath(image)
    return !!path && brand.cutoutPaths.has(path)
  }
  const images = [
    ...imageSources(withoutFooter(content.html)),
    ...(addresses?.images ?? [])
  ]
  if (images.some((image) => !allowed(image)))
    problems.push(
      'A featured product or image is no longer available in your brand catalog.'
    )
  if (problems.length) throw new Error(problems.slice(0, 3).join(' '))
  return { store, content, at }
}
export async function schedulePreflight(
  db: CampaignDb,
  row: ReferenceCampaign
) {
  if (row.checkpoint.referenceEngine === 'v9_html')
    throw new Error(
      'Review the v9 HTML draft in your inbox before creating a send.'
    )
  const checked = await checkCampaignContent(db, row)
  const { store, content, at } = checked
  // The owner reviews a Claude draft as its live HTML. An accepted draft may
  // have no stored picture.
  const claude = row.checkpoint.referenceEngine === 'client_claude'
  if (
    (!claude && (!row.image_path || !row.phone_path)) ||
    !row.send_at ||
    Date.parse(row.send_at) !== Date.parse(at)
  )
    throw new Error(
      'Review the completed desktop and phone render and the saved send time.'
    )
  const client = await checkSendWindow(
    db,
    row.tenant_id,
    row.timezone,
    at,
    row.edits!.audience,
    (row.checkpoint.delivery as { messageId?: string } | undefined)?.messageId
  )
  const delivery = row.checkpoint.delivery as
    { campaignId?: string; messageId?: string } | undefined
  if (delivery?.messageId) {
    if (!delivery.campaignId)
      throw new Error('The saved provider campaign identity is incomplete.')
    if (row.state === 'scheduling')
      await assertUnchangedDraft(
        client,
        delivery.campaignId,
        delivery.messageId,
        row.checkpoint.delivery as Record<string, unknown>
      )
    await assertDraftAudience(
      client,
      delivery.campaignId,
      delivery.messageId,
      row.edits!.audience
    )
  }
  const socials = claude ? await readBrandSocials(db, row.tenant_id) : []
  await checkCampaignLinks(
    content.html,
    store.brand.site,
    socials.map(({ url }) => url)
  )
  return { ...checked, client }
}

/** Shared current-audience, occupied-date, blackout and exposure checks. */
export async function checkSendWindow(
  db: CampaignDb,
  tenant: string,
  timezone: string,
  at: string,
  audienceId: string,
  ownMessage?: string
) {
  const source = liveSource(db)
  const client = await source.client(tenant)
  if (!client)
    throw new Error('Reconnect Klaviyo before scheduling this campaign.')
  const day = localDateTime(at, timezone).slice(0, 10)
  const deadline = Date.now() + 25000
  const [scheduled, audiences, strategy] = await Promise.all([
    readCampaignMessages(
      client,
      'scheduled',
      null,
      () => Date.now() < deadline
    ),
    readAudiences(client, 'segment', () => Date.now() < deadline),
    onboardedStrategyData(db).load({ tenantId: tenant, start: day })
  ])
  if (
    !scheduled.complete ||
    scheduled.skipped ||
    !audiences.complete ||
    audiences.skipped ||
    strategy.sample
  )
    throw new Error(
      'Current Klaviyo audiences and scheduled campaigns could not be checked completely. Refresh the connection and try again.'
    )
  const audience = audiences.records.find((a) => a.id === audienceId)
  if (!audience || !safeEngagedName(audience.name))
    throw new Error(
      'Choose a current Engaged 90 or 180 day segment for this campaign.'
    )
  if (
    scheduled.records.some(
      (message) =>
        message.id !== ownMessage &&
        (!message.sendAt ||
          localDateTime(message.sendAt, timezone).slice(0, 10) === day)
    )
  )
    throw new Error(
      'Another campaign already sends on that date. Choose a free day.'
    )
  if (strategy.plan.blackouts.includes(day))
    throw new Error('That date is blocked in your campaign rules.')
  const weekStart = Date.parse(`${day}T00:00:00Z`) - 6 * 86400000
  if (
    strategy.plan.existing.filter(
      (s) => Date.parse(`${s.date}T00:00:00Z`) >= weekStart && s.date <= day
    ).length >= strategy.plan.sendsPerWeek
  )
    throw new Error(
      'That week has reached your campaign frequency limit. Choose a later date.'
    )
  return client
}
/** Store links must open. The brand's saved social profiles are skipped:
 * those sites refuse automated requests. */
export async function checkCampaignLinks(
  html: string,
  site: string,
  socials: readonly string[] = []
) {
  const host = new URL(site).hostname.replace(/^www\./, '')
  const fetcher = createImageFetcher({
    types: /^(?:text\/html|application\/xhtml\+xml)/i,
    accept: 'text/html',
    protocols: ['https:'],
    ports: ['443'],
    allowHost: (h) => h.replace(/^www\./, '') === host
  })
  // The footer's profile links leave the store on purpose; GROS checked them
  // when the owner saved them.
  const links = emailLinks(withoutFooter(html)).filter(
    (url) => !socials.includes(url)
  )
  const checks = await Promise.all(
    links.map(async (url) => {
      const got = await fetcher.fetch(url, {
        maxBytes: 3_000_000,
        timeoutMs: 6000
      })
      return (
        got.ok &&
        new URL(got.url ?? url).pathname.replace(/\/$/, '') ===
          new URL(url).pathname.replace(/\/$/, '')
      )
    })
  )
  if (!checks.length || checks.some((ok) => !ok))
    throw new Error(
      'A campaign link is unavailable or redirects away from its intended page. Fix the link before scheduling.'
    )
}
