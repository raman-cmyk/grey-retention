import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { buildPopup } from './build'
import { sendsCodeByEmail, showsSuccessCode } from './content'
import {
  approvedCodes,
  readBrandInputs,
  readBrandPopup,
  readPopupAlerts,
  readPopupTests,
  storeImages,
  untyped,
  type PopupStatus
} from './data'
import { appOrigin } from './page-model'
import { liftWords, testingWords } from './experiment'
import type { Preflight } from './preflight'
import { preflight } from './preflight-server'
import { autoFill, readyChecklist, type ReadyItem } from './ready'
import { embedSnippet, installSteps, readStoreEmbed } from './store-embed'
import { welcomeSendsCode, withDelivery } from './welcome-email'
import { readWelcome } from './welcome-server'
import {
  freshPhotos,
  nowLimits,
  practiceVision,
  visionReady
} from './photo-now'
import {
  imageSlotOf,
  photoAlternatives,
  photosToCheckNow,
  photosToMeasure,
  uncheckedImage
} from './photo-pick'

/**
 * The automatic checks fetch the popup's photo, logo, fonts and privacy
 * link: the Ready screen remembers an answer for ten minutes (per popup
 * and exactly those addresses), so opening the page again fetches nothing.
 * Go live always runs them again.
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
  if (checkCache.size > 500) checkCache.clear()
  checkCache.set(key, { at: Date.now(), checks })
  return checks
}

/**
 * POP-AUTO-101: what the "Ready to go live" screen shows, read with the
 * member's own client (the row rules decide what they see). The preview is
 * the popup as it will go live, with what GROS fills by itself already in.
 */

export type ReadyStep = 'teaser' | 'game' | 'ask' | 'signup' | 'success'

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
  /** The other popup live on this store now, by name. */
  otherLive: string | null
  /** POP-AUTO-104: what needs the owner now (open alerts). */
  alerts: { kind: string; message: string }[]
  /** POP-AUTO-103: what GROS is testing now and what it learned. */
  optimizing: {
    testing: string | null
    lift: string | null
    history: {
      status: 'won' | 'lost' | 'stopped'
      summary: string
      lift: number | null
      reason: string
      endedAt: string
    }[]
  }
  /** The store's one embed line and whether its website has loaded it. */
  install: {
    snippet: string | null
    steps: string[]
    message: string | null
    seenAt: string | null
    origin: string | null
  }
  canEdit: boolean
  /** Only the owner turns on the welcome email. */
  isOwner: boolean
  /**
   * POP-IMG-101: the popup's picture and the best other ones the owner can
   * switch to with one tap (clean ones; unchecked only while none is).
   */
  photo: {
    current: string | null
    checked: boolean
    alternatives: { url: string; checked: boolean }[]
    /** POP-IMG-102: a vision model checks photos for words. */
    visionReady: boolean
    /** POP-IMG-102: only the practice check runs (fake AI provider). */
    visionPractice?: boolean
    /** Pictures whose shape the browser should measure (owner or admin). */
    probe: string[]
  }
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
  const [brand, offers, others, used] = await Promise.all([
    readBrandInputs(client, context.tenantId, context),
    approvedCodes(client, context.tenantId),
    untyped(client)
      .from('brand_popups')
      .select('id,name')
      .eq('tenant_id', context.tenantId)
      .eq('status', 'published')
      .neq('id', popup.id)
      .limit(1),
    storeImages(client, context.tenantId, popup.id)
  ])
  const canEdit =
    context.tenantRole === 'owner' || context.tenantRole === 'admin'
  // POP-IMG-101: for an owner or admin, the popup's top unchecked candidate
  // photos are checked now (only while some are due: a checked photo is
  // never checked again), so the picture and its alternatives are checked
  // ones. No ranking call here (that runs once, when the style is chosen).
  const slot = imageSlotOf(version.compiled)
  const vision = visionReady()
  const practice = !vision && practiceVision()
  // POP-IMG-102: also when a candidate's shape (photo or icon) is unknown.
  const due = canEdit
    ? [
        ...photosToCheckNow(brand.photos, slot),
        ...photosToMeasure(brand.photos, slot, 'server')
      ]
    : []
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
    maxDiscountPercent: offers.maxDiscountPercent,
    lists: inputs.lists,
    listsAreSample: inputs.listsAreSample,
    listsError: inputs.listsError,
    domain: inputs.domain,
    privacyUrl: inputs.privacyUrl,
    photos: inputs.photos,
    usedImages: [...used],
    visionReady: vision,
    visionPractice: practice
  }
  const fill = autoFill(input)
  const content = fill.content
  // The automatic checks (remembered briefly) and the welcome email
  // (POP-AUTO-102), read now. Opening the page writes nothing: the store's
  // embed line is made at Go live (or by Install), and only read here.
  const [checks, welcome, embed, origin, tests, alerts] = await Promise.all([
    cachedPreflight(popup.id, content),
    sendsCodeByEmail(content) &&
    content.list &&
    content.offer.mode === 'code' &&
    !inputs.listsAreSample
      ? readWelcome(
          client,
          context.tenantId,
          content.list.id,
          content.offer.code
        )
      : null,
    readStoreEmbed(client, context.tenantId).catch(() => null),
    appOrigin(),
    readPopupTests(client, context.tenantId),
    readPopupAlerts(client, context.tenantId, popup.id)
  ])
  const own = tests.get(popup.id)
  const snippet = embed ? embedSnippet(origin, embed.publicId) : null
  const guide = snippet ? installSteps(snippet, inputs.domain) : null
  const seenAt = embed?.installedSeenAt ?? popup.installedSeenAt
  // What visitors get: the code on screen until GROS's welcome email is on.
  const delivered = withDelivery(content, welcomeSendsCode(welcome))
  const document = buildPopup(version.compiled, delivered, {
    brandName: inputs.brandName,
    mode: 'preview'
  }).document
  const reveal = version.compiled.interaction.kind === 'reveal'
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
    ...(reveal ? (['game'] as const) : []),
    ...(content.questions.length ? (['ask'] as const) : []),
    'signup',
    'success'
  ]
  const other = others.error ? null : others.data?.[0]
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
    code:
      showsSuccessCode(delivered) && delivered.offer.mode === 'code'
        ? delivered.offer.code
        : null,
    items: readyChecklist({ ...input, preflight: checks, welcome }, fill),
    otherLive: other ? String(other.name) : null,
    alerts: alerts.map((a) => ({ kind: a.kind, message: a.message })),
    optimizing: {
      testing:
        popup.status === 'published' && own?.running
          ? testingWords(own.running)
          : null,
      lift: own ? liftWords(own.lifts) : null,
      history: (own?.history ?? []).slice(0, 5).map((h) => ({
        status: h.status,
        summary: h.summary,
        lift: h.lift,
        reason: h.reason,
        endedAt: h.endedAt
      }))
    },
    install: {
      snippet,
      steps: guide?.steps ?? [],
      message: guide?.message ?? null,
      seenAt,
      origin: embed?.installedSeenAt
        ? embed.installedOrigin
        : popup.installedSeenAt
          ? popup.installedOrigin
          : null
    },
    canEdit,
    isOwner: context.tenantRole === 'owner',
    photo: {
      current: content.values.image || null,
      checked: !!content.values.image && !uncheckedImage(content),
      alternatives: photoAlternatives(
        inputs.photos,
        slot,
        content.values.image,
        { used }
      ),
      visionReady: vision,
      visionPractice: practice,
      probe: canEdit ? photosToMeasure(inputs.photos, slot, 'browser') : []
    }
  }
}
