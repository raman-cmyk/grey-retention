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
import {
  readKlaviyoHistory,
  weeklySendLimit
} from '@/features/onboarding/history/read'
import { sendParts } from '@/features/onboarding/history/facts'
import { readMirrorCampaigns } from '@/features/klaviyo-mirror/read'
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
import { emailLinks } from '@/features/release-qa/checks'
import type { CampaignDb } from './campaign-store'
import { referencePictures } from './own-reference'
import { brandPhotoAssets, storagePath } from './photo-assets'
import {
  ownMessageOf,
  setupReference
} from '@/features/campaign-workspace/setup-reference'
import { ownLinksIn } from '@/features/letter/own-links'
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
/** Also every email segment the owner described in GROS (SEG-DESCRIBE-001):
 * GROS wrote its rules, buyers or people who still read emails. */
export function sendable(
  segment: { id: string; name: string },
  saved: Awaited<ReturnType<typeof readKlaviyoHistory>>
) {
  const made = saved?.history.audiences.find((a) => a.id === segment.id)?.made
  return made ? made === 'email' : safeEngagedName(segment.name)
}
export async function campaignAudiences(db: CampaignDb, tenant: string) {
  return engagedAudiences(await readKlaviyoHistory(db, tenant))
}
/** The segments GROS may send to, from the saved Klaviyo history. */
export function engagedAudiences(
  saved: Awaited<ReturnType<typeof readKlaviyoHistory>>
) {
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
        sendable(a, saved)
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
  // GROS-ASK-005: an email about no product says what he wrote himself.
  const ownerMessage = ownMessageOf(setupReference(row.checkpoint))
  const ownPages = ownLinksIn(ownerMessage)
  const content = editedCampaign(
    row.draft,
    row.edits,
    store.brand.site,
    ownPages
  )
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
      ownerMessage,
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
    ? emailAddresses(withoutFooter(draft.html), true)
    : undefined
  if (addresses === null)
    problems.push(
      'This email uses code that mail apps block. Open it in Claude to fix it.'
    )
  else if (
    addresses &&
    !ownLinks(addresses.links, store.brand.site, [
      ...(await readBrandSocials(db, row.tenant_id)),
      ...ownPages.map((url) => ({ url }))
    ])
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
  // CAMP-PICTURE-001: a picture from the store's own earlier email, which he
  // chose in the chat. Another brand's email never counts.
  const placed = new Set(row.edits.images?.map(({ to }) => to))
  if (images.some((image) => placed.has(image) && !allowed(image))) {
    const reference = await referencePictures(
      row.tenant_id,
      row.reference_id,
      store.brand.name
    )
    if (reference.own)
      for (const { src } of reference.pictures) approvedImages.add(src)
  }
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
      row.edits!.audience,
      setupReference(row.checkpoint)?.audience.excluded
    )
  }
  const socials = claude ? await readBrandSocials(db, row.tenant_id) : []
  await checkCampaignLinks(content.html, store.brand.site, [
    ...socials.map(({ url }) => url),
    ...ownLinksIn(ownMessageOf(setupReference(row.checkpoint)))
  ])
  return { ...checked, client }
}

/** Sent campaigns are asked for by when they were made, not sent: one made
 * this long before the week still counts. Older ones come from the mirror. */
const sentLeadDays = 30
const dayMs = 86400000

/**
 * SEND-CHECK-001: the audience, occupied-date and weekly-limit checks of
 * every send. Scheduled and recently sent campaigns and the segments are
 * asked from Klaviyo now. The saved history gives only the store's usual
 * pace, so one that is days old or was cut short never stops a send.
 */
export async function checkSendWindow(
  db: CampaignDb,
  tenant: string,
  timezone: string,
  at: string,
  /** Null when only the day changes: who gets it stays as it was. */
  audienceId: string | null,
  ownMessage?: string
) {
  const source = liveSource(db)
  const client = await source.client(tenant)
  if (!client)
    throw new Error('Reconnect Klaviyo before scheduling this campaign.')
  const day = localDateTime(at, timezone).slice(0, 10)
  // The seven days that end on the send day.
  const weekStart = Date.parse(`${day}T00:00:00Z`) - 6 * dayMs
  const firstDay = new Date(weekStart).toISOString().slice(0, 10)
  const deadline = Date.now() + 25000
  const more = () => Date.now() < deadline
  const [scheduled, audiences, sent, mirrored, saved] = await Promise.all([
    readCampaignMessages(client, 'scheduled', null, more),
    readAudiences(client, 'segment', more),
    readCampaignMessages(
      client,
      'sent',
      new Date(weekStart - sentLeadDays * dayMs),
      more
    ),
    readMirrorCampaigns(db, tenant, ['sent', 'sending']),
    readKlaviyoHistory(db, tenant)
  ])
  if (!audiences.complete || audiences.skipped)
    throw new Error(
      'Klaviyo did not give GROS all your segments. Nothing was scheduled. Try again in a minute.'
    )
  if (!scheduled.complete || scheduled.skipped)
    throw new Error(
      'Klaviyo did not give GROS all your scheduled campaigns. Nothing was scheduled. Try again in a minute.'
    )
  if (!sent.complete || sent.skipped)
    throw new Error(
      'Klaviyo did not give GROS all your recent campaigns. Nothing was scheduled. Try again in a minute.'
    )
  if (!saved?.live)
    throw new Error(
      'GROS has not read your past campaigns yet. Open Brand, choose Refresh brand, then try again.'
    )
  const audience = audiences.records.find((a) => a.id === audienceId)
  if (audienceId !== null && (!audience || !sendable(audience, saved)))
    throw new Error(
      'Choose an Engaged 90 or 180 day segment, or one you described in GROS.'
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
  // One entry per message: Klaviyo's answer now wins over the mirror's.
  const sends = new Map<string, string>()
  const count = (
    id: string,
    m: {
      sendAt: string | null
      strategy: 'static' | 'local' | 'optimized'
      channel: string | null
    }
  ) => {
    // An unknown channel counts as an email: never one send too many.
    if (!m.sendAt || (m.channel !== null && m.channel !== 'email')) return
    sends.set(id, sendParts(m.sendAt, m.strategy, timezone).date)
  }
  for (const r of mirrored)
    count(r.message_id, {
      sendAt: r.send_at,
      strategy: r.strategy,
      channel: r.channel
    })
  for (const m of sent.records) count(m.id, m)
  for (const m of scheduled.records) if (!m.archived) count(m.id, m)
  if (ownMessage) sends.delete(ownMessage)
  const limit = weeklySendLimit(saved.history)
  const inWeek = [...sends.values()].filter(
    (date) => date >= firstDay && date <= day
  ).length
  if (inWeek >= limit)
    throw new Error(
      `That week already has ${inWeek} campaigns and your limit is ${limit}. Choose a later date.`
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
  // His own pages may be on another site, which is never opened from here.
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
