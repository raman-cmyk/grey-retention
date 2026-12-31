import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { buildPopup } from './build'
import {
  offerCode,
  sendsCodeByEmail,
  showsSuccessCode,
  type DisplayRules
} from './content'
import {
  approvedCodes,
  readPopupTests,
  readBrandInputs,
  readBrandPopup,
  readPopupAlerts,
  storeImages,
  untyped,
  type PopupStatus
} from './data'
import { appOrigin } from './page-model'
import type { Preflight } from './preflight'
import { preflight } from './preflight-server'
import { liveAsSaved } from './offer-pick'
import { autoFill, readyChecklist, type ReadyItem } from './ready'
import { embedSnippet, installSteps, readStoreEmbed } from './store-embed'
import { welcomeSendsCode, withDelivery } from './welcome-email'
import { readWelcome } from './welcome-server'
import { freshPhotos, nowLimits } from './photo-now'
import { imageSlotOf, photosToCheckNow } from './photo-pick'
import { popupSteps, type PopupStep } from './steps'

/**
 * The automatic checks fetch the popup's photo, logo, fonts and privacy
 * link: the Ready screen remembers an answer for ten minutes (per popup
 * and exactly those addresses), so opening the page again fetches nothing.
 * Go live always runs them again. Only an all clear is remembered: what the
 * owner just repaired is looked at again at once.
 */
const checkCache = new Map<string, { at: number; checks: Preflight }>()
const checkCacheMs = 10 * 60_000

async function cachedPreflight(
  popupId: string,
  content: Parameters<typeof preflight>[0]
) {
  const key = JSON.stringify([
    popupId,
    content.values.image,
    content.values.logo,
    content.values.privacyUrl,
    content.fontFaces
  ])
  const hit = checkCache.get(key)
  if (hit && Date.now() - hit.at < checkCacheMs) return hit.checks
  const checks = await preflight(content)
  if (Object.values(checks).some((c) => c === 'broken' || c === 'fallback')) {
    checkCache.delete(key)
    return checks
  }
  if (checkCache.size > 500) checkCache.clear()
  checkCache.set(key, { at: Date.now(), checks })
  return checks
}

/**
 * POP-AUTO-101: what the "Ready to go live" screen shows, read with the
 * member's own client (the row rules decide what they see). The preview is
 * the popup as it will go live, with what GROS fills by itself already in.
 */

export type ReadyStep = 'teaser' | PopupStep

export type ReadyView = {
  popup: {
    id: string
    name: string
    status: PopupStatus
    revision: number
    publishedRevision: number | null
  }
  /** The popup's frame document, as it will go live (code delivery too). */
  document: string
  /** The steps a visitor sees, in order. */
  steps: ReadyStep[]
  teaser: {
    label: string
    primary: string
    onPrimary: string
    position: 'bottom_left' | 'bottom_right'
    shape: 'pill' | 'rectangle'
  } | null
  /** The code a preview sign-up shows on screen (only when shown there). */
  code: string | null
  items: ReadyItem[]
  /** What going live does to a running offer test, in one line. */
  offerTest?: string | null
  /** Who it shows to (POP-VISIT-302). */
  audience: Pick<DisplayRules, 'hideFrom' | 'devices' | 'mode'>
  /** The other popups live on this store now. */
  others: { id: string; name: string }[]
  /** The picture of the first one, when it can be drawn. */
  otherDocument: string | null
  /** The store's website, as the owner knows it. */
  host: string | null
  /** Where new emails go. */
  listName: string | null
  /** POP-AUTO-104: what needs the owner now (open alerts). */
  alerts: { kind: string; message: string }[]
  /** The store's one embed line and whether its website has loaded it. */
  install: {
    snippet: string | null
    steps: string[]
    message: string | null
    seenAt: string | null
    /** The latest time the store's website loaded it, when known. */
    lastSeenAt?: string | null
    origin: string | null
  }
  canEdit: boolean
  /** Only the owner turns on the welcome email. */
  isOwner: boolean
}

export async function readyPage(
  context: ClientRequestContext,
  id: string
): Promise<ReadyView | null> {
  const client = await createClient()
  if (!client) throw new Error('No database client')
  const found = await readBrandPopup(client, context.tenantId, id)
  if (!found?.version) return null
  const { popup, version } = found
  const changed =
    popup.status === 'published' && popup.revision !== popup.publishedRevision
  const [brand, offers, others, used, tests] = await Promise.all([
    readBrandInputs(client, context.tenantId, context, {
      listId: popup.content.list?.id
    }),
    approvedCodes(client, context.tenantId),
    untyped(client)
      .from('brand_popups')
      .select('id,name')
      .eq('tenant_id', context.tenantId)
      .eq('status', 'published')
      .neq('id', popup.id)
      .order('id')
      .limit(20),
    storeImages(client, context.tenantId, popup.id),
    // Going live with a change ends the test of two offers.
    changed ? readPopupTests(client, context.tenantId) : null
  ])
  const canEdit =
    context.tenantRole === 'owner' || context.tenantRole === 'admin'
  // POP-IMG-101: for an owner or admin, the popup's top unchecked candidate
  // photos are checked now (only while some are due: a checked photo is
  // never checked again), so the picture and its alternatives are checked
  // ones. No ranking call here (that runs once, when the style is chosen).
  const slot = imageSlotOf(version.compiled)
  const due = canEdit ? photosToCheckNow(brand.photos, slot) : []
  const inputs = due.length
    ? {
        ...brand,
        photos: (
          await freshPhotos(
            context.tenantId,
            brand.photos,
            version.compiled,
            { brandName: brand.brandName, colors: brand.colors, used },
            // The page waits at most five seconds: it renders with what is
            // checked by then (or the fallback); the rest finish after.
            { rank: false, budgetMs: nowLimits.readyMs }
          )
        ).photos
      }
    : brand
  const input = {
    popupId: popup.id,
    template: version.compiled,
    content: popup.content,
    codes: offers.codes,
    offers: offers.offers,
    newVisitor: offers.newVisitor,
    groups: offers.groups,
    live: liveAsSaved(popup),
    maxDiscountPercent: offers.maxDiscountPercent,
    lists: inputs.lists,
    listsAreSample: inputs.listsAreSample,
    listsError: inputs.listsError,
    listsPartial: inputs.listsPartial,
    domain: inputs.domain,
    privacyUrl: inputs.privacyUrl,
    photos: inputs.photos,
    usedImages: [...used]
  }
  const fill = autoFill(input)
  const content = fill.content
  const code = offerCode(content.offer)
  // The automatic checks (remembered briefly) and the welcome email
  // (POP-AUTO-102), read now. Opening the page writes nothing: the store's
  // embed line is made at Go live (or by Install), and only read here.
  const [checks, welcome, embed, origin, alerts] = await Promise.all([
    cachedPreflight(popup.id, content),
    sendsCodeByEmail(content) && content.list && code && !inputs.listsAreSample
      ? readWelcome(client, context.tenantId, content.list.id, code)
      : null,
    readStoreEmbed(client, context.tenantId).catch(() => null),
    appOrigin(),
    readPopupAlerts(client, context.tenantId, popup.id)
  ])
  const snippet = embed ? embedSnippet(origin, embed.publicId) : null
  const guide = snippet ? installSteps(snippet, inputs.domain) : null
  const seenAt = embed?.installedSeenAt ?? popup.installedSeenAt
  // What visitors get: the code on screen until GROS's welcome email is on.
  const delivered = withDelivery(content, welcomeSendsCode(welcome))
  const document = buildPopup(version.compiled, delivered, {
    brandName: inputs.brandName,
    mode: 'preview'
  }).document
  const teaser =
    content.display.teaser && content.values.teaserLabel
      ? {
          label: content.values.teaserLabel,
          primary: content.values.primary,
          onPrimary: content.values.onPrimary,
          position: content.display.teaserPosition ?? 'bottom_left',
          shape: content.display.teaserShape ?? 'pill'
        }
      : null
  const steps: ReadyStep[] = [
    ...(teaser ? (['teaser'] as const) : []),
    ...popupSteps(version.compiled, content)
  ]
  const live = (others.error ? [] : (others.data ?? [])).map((o) => ({
    id: String(o.id),
    name: String(o.name)
  }))
  const shown = live[0]
    ? await readBrandPopup(client, context.tenantId, live[0].id).catch(
        () => null
      )
    : null
  return {
    popup: {
      id: popup.id,
      name: popup.name,
      status: popup.status,
      revision: popup.revision,
      publishedRevision: popup.publishedRevision
    },
    document,
    steps,
    teaser,
    code: showsSuccessCode(delivered) ? offerCode(delivered.offer) : null,
    items: readyChecklist({ ...input, preflight: checks, welcome }, fill),
    offerTest: tests?.get(popup.id)?.running?.offers
      ? 'Going live with these changes ends your offer test.'
      : null,
    audience: {
      hideFrom: content.display.hideFrom,
      devices: content.display.devices,
      mode: content.display.mode
    },
    others: live,
    otherDocument: shown?.version
      ? buildPopup(shown.version.compiled, shown.popup.content, {
          brandName: inputs.brandName,
          mode: 'preview'
        }).document
      : null,
    host: inputs.domain,
    listName: content.list?.name ?? null,
    alerts: alerts.map((a) => ({ kind: a.kind, message: a.message })),
    install: {
      snippet,
      steps: guide?.steps ?? [],
      message: guide?.message ?? null,
      seenAt,
      lastSeenAt: embed?.lastSeenAt ?? null,
      origin: embed?.installedSeenAt
        ? embed.installedOrigin
        : popup.installedSeenAt
          ? popup.installedOrigin
          : null
    },
    canEdit,
    isOwner: context.tenantRole === 'owner'
  }
}
