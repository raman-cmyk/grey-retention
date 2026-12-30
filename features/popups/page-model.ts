import 'server-only'
import { imageSlotOf } from './photo-pick'
import { headers } from 'next/headers'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import {
  asksFirst,
  prefillPhoto,
  prefillPrivacy,
  type BrandInputs
} from './brand-values'
import { slimDocument } from './bare-document'
import { libraryPreview } from './library-preview'
import { bestFor, popupKind, recommendedStyle } from './autosetup'
import { cleanPhotos, photoFocus } from './photo-check'
import { keptFormStats, readFormStats } from './form-stats'
import { liveKlaviyoClient } from './lists'
import { buildPopup, publishBlockers } from './build'
import { offerCode, offerLabel, type PopupContent } from './content'
import {
  approvedOfferIds,
  liveAsSaved,
  withOffers,
  type OfferInputs
} from './offer-pick'
import { needsDiscount } from './ready'
import {
  approvedCodes,
  listBrandPopups,
  readPopupAnswers,
  readBrandInputs,
  readBrandPopup,
  readGallery,
  readPopupAlerts,
  readPopupStats,
  readPopupTests,
  readVersion,
  type BrandPopup,
  type PopupStats,
  type PopupTests
} from './data'
import { liftWords, testingWords } from './experiment'
import type { GalleryItem, PopupRow, SeesStep } from './gallery'
import { klaviyoGate } from './klaviyo-gate'
import { whereWords } from './details-words'
import { brandFonts } from '@/features/onboarding/brand-fonts'

/**
 * POP-001: what the Popups pages show, read with the member's own client
 * (the row rules decide what they see).
 */

async function db() {
  const client = await createClient()
  if (!client) throw new Error('No database client')
  return client
}

/** A popup's state in the owner's words: published is never "installed". */
export function stateWords(
  p: Pick<BrandPopup, 'status' | 'revision' | 'publishedRevision' | 'klaviyo'>
) {
  const changed =
    p.publishedRevision != null && p.revision > p.publishedRevision
      ? ' · has unpublished changes'
      : ''
  switch (p.status) {
    case 'draft':
      return 'Draft: not on your website'
    case 'paused':
      if (p.klaviyo.formId && p.klaviyo.state !== 'off')
        return `Waiting: pause has not been confirmed in Klaviyo. ${p.klaviyo.note ?? ''}`.trim()
      return `Off: your website does not show it${changed}`
    case 'archived':
      if (p.klaviyo.formId && p.klaviyo.state !== 'off')
        return `Waiting: archived in GROS; Klaviyo has not confirmed it is off. ${p.klaviyo.note ?? ''}`.trim()
      return 'Archived'
    case 'published':
      // The GROS embed shows it (POP-AUTO-102): no Klaviyo form to wait for.
      return `Live: your store shows it${changed}`
  }
}

export function countWords(stats: PopupStats | null) {
  if (!stats || (stats.views === 0 && stats.submissions === 0))
    return 'No visits recorded yet'
  const rate = stats.views
    ? `${Math.round((stats.submissions / stats.views) * 1000) / 10}%`
    : '—'
  return `${stats.views} views · ${stats.submissions} sign-ups · ${rate} converted`
}

/** How many styles the Popups page shows; the rest are one click away. */
export const popupsPageStyles = 4

export async function popupsPage(
  context: ClientRequestContext,
  /** Only this many styles get a picture, the first ones shown. */
  pictures = Number.POSITIVE_INFINITY
) {
  const client = await db()
  const popupsRead = listBrandPopups(client, context.tenantId)
  // Reports depend only on the saved form IDs, not on the style library.
  const numbersRead = popupsRead.then((popups) =>
    klaviyoNumbers(client, context.tenantId, popups)
  )
  // Library cards are filled with this brand's look: no Klaviyo lists or
  // privacy lookup are needed for a picture.
  const [gallery, popups, brand, fromKlaviyo, tests, alerts, klaviyo] =
    await Promise.all([
      readGallery(client),
      popupsRead,
      libraryBrand(client, context),
      numbersRead,
      // POP-AUTO-103: what GROS is testing and has won, per popup.
      readPopupTests(client, context.tenantId),
      // POP-AUTO-104: what needs the owner, per popup.
      readPopupAlerts(client, context.tenantId),
      // POP-UX-201: nothing is built before Klaviyo is connected.
      klaviyoGate(client, context.tenantId)
    ])
  const alertOf = new Map<string, string>()
  for (const a of alerts)
    if (!alertOf.has(a.popupId)) alertOf.set(a.popupId, a.message)
  const brandName = brand?.brandName ?? context.tenantName
  const titles = new Map(gallery.map((g) => [g.template.id, g.template.title]))
  const versions = new Map(gallery.map((g) => [g.template.id, g.version]))
  const ordered = popups
    .filter((p) => p.popup.status !== 'archived')
    .concat(popups.filter((p) => p.popup.status === 'archived'))
  const rows: PopupRow[] = await Promise.all(
    ordered.map(async ({ popup, stats }) => {
      const current = versions.get(popup.templateId)
      const version =
        current?.version === popup.templateVersion
          ? current
          : await readVersion(client, popup.templateId, popup.templateVersion)
      const content =
        version && brand && popup.status !== 'archived'
          ? withNewVisitorOffer(popup, brand, version.compiled)
          : popup.content
      const own =
        version && version.version === popup.templateVersion
          ? buildPopup(version.compiled, content, {
              brandName,
              mode: 'preview'
            }).document
          : undefined
      return {
        id: popup.id,
        name: popup.name,
        state: stateWords(popup),
        style: `${titles.get(popup.templateId) ?? 'Style'} v${popup.templateVersion}`,
        detail: `${titles.get(popup.templateId) ?? 'Style'} · ${offerLabel(content.offer) ?? 'No offer'} · ${lowerFirst(whereWords(content))}`,
        sees: seesOf(content, version?.compiled ?? null),
        ready:
          !!version &&
          publishBlockers(
            version.compiled,
            content,
            approvedOfferIds(brand ?? { codes: [] })
          ).length === 0,
        counts: countWords(fromKlaviyo.get(popup.id) ?? stats),
        ...optimizingWords(popup.status, tests.get(popup.id)),
        ...(alertOf.has(popup.id) ? { alert: alertOf.get(popup.id) } : {}),
        ...(own ? { preview: slimDocument(own) } : {})
      }
    })
  )
  // POP-AUTO-101: one line each on what a style is best for, and one
  // style recommended by a simple rule (a discount code → the card game).
  const kinds = new Map(
    gallery.map(({ template, version }) => [
      template.id,
      popupKind(template, version.compiled)
    ])
  )
  const recommended = recommendedStyle(
    [...kinds].map(([id, kind]) => ({ id, kind })),
    // The game gives an offer away: only where new visitors get one.
    brand?.newVisitor && brand.newVisitor.state !== 'unset'
      ? brand.newVisitor.state === 'offer'
      : (brand?.codes.length ?? 0) > 0
  )
  // Each card its own photo, while the brand has enough of them.
  const shown = new Set<string>()
  const ranked = [...gallery].sort(
    (a, b) =>
      Number(b.template.id === recommended) -
      Number(a.template.id === recommended)
  )
  const items: GalleryItem[] = ranked.map(({ template, version }, i) => ({
    id: template.id,
    // The owner's own styles each say what they are for.
    bestFor:
      version.compiled.layout === 'split' && template.description
        ? template.description
        : bestFor[kinds.get(template.id)!],
    recommended: template.id === recommended,
    version: version.version,
    title: template.title,
    description: template.description,
    category: template.category,
    tags: template.tags,
    coverUrl: template.coverUrl,
    preview:
      i < pictures
        ? slimDocument(
            libraryPreview(version.compiled, brand, {
              askFirst: asksFirst(template),
              used: shown
            })
          )
        : '',
    code: null,
    missing: []
  }))
  return {
    rows,
    gallery: items,
    canEdit: context.tenantRole === 'owner' || context.tenantRole === 'admin',
    /** What new visitors get was never chosen, or it ended (POP-OFFER-202). */
    askOffer: !brand?.newVisitor
      ? null
      : brand.newVisitor.state === 'unset' || brand.newVisitor.state === 'gone'
        ? brand.newVisitor.state
        : null,
    /** Klaviyo: open the builder, connect it first, or it stopped working. */
    klaviyo:
      klaviyo === 'open'
        ? ('open' as const)
        : rows.some((r) => !r.state.startsWith('Archived'))
          ? ('broken' as const)
          : ('connect' as const),
    /** Sign-ups kept in GROS that Klaviyo does not have yet. */
    waiting: popups.reduce(
      (n, p) => n + (p.stats?.held ?? 0) + (p.stats?.failed ?? 0),
      0
    )
  }
}

/** The popup's content with the offer it gives now (`withOffers`). */
function withNewVisitorOffer(
  popup: BrandPopup,
  offers: OfferInputs,
  template: Parameters<typeof needsDiscount>[0]
): PopupContent {
  return withOffers(popup.content, offers, {
    needs: needsDiscount(template),
    live: liveAsSaved(popup)
  })
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** What a shopper goes through with this popup, in order. */
function seesOf(
  content: PopupContent,
  compiled: Parameters<typeof buildPopup>[0] | null
): SeesStep[] {
  return [
    ...(content.display.teaser ? (['open'] as const) : []),
    ...(compiled?.interaction?.kind === 'reveal' ? (['game'] as const) : []),
    ...(content.questions.length ? (['ask'] as const) : []),
    'email',
    ...(compiled?.layout === 'split' && content.sms.enabled
      ? (['phone'] as const)
      : []),
    ...(offerCode(content.offer) ? (['reward'] as const) : [])
  ]
}

/** "Testing now: Headline, 40% done" and "+12% since launch" (live popups). */
export function optimizingWords(
  status: BrandPopup['status'],
  tests: PopupTests | undefined,
  now = new Date()
): { testing?: string; lift?: string } {
  if (status !== 'published' || !tests) return {}
  const lift = liftWords(tests.lifts)
  return {
    ...(tests.running ? { testing: testingWords(tests.running, now) } : {}),
    ...(lift ? { lift } : {})
  }
}

/** The brand's look for library cards, or null for the sample store. */
async function libraryBrand(
  client: Parameters<typeof listBrandPopups>[0],
  context: ClientRequestContext
): Promise<BrandInputs | null> {
  try {
    return await readBrandInputs(client, context.tenantId, context, {
      lists: false,
      privacy: false
    })
  } catch {
    return null
  }
}

/**
 * Views and sign-ups from Klaviyo's form report for the popups that live
 * there, as GROS stats (held/requested/failed stay GROS's own counts).
 * Nothing when Klaviyo is not connected live or does not answer.
 */
async function klaviyoNumbers(
  client: Parameters<typeof listBrandPopups>[0],
  tenantId: string,
  popups: { popup: BrandPopup; stats: PopupStats | null }[]
): Promise<Map<string, PopupStats>> {
  const out = new Map<string, PopupStats>()
  const withForm = popups.filter((p) => p.popup.klaviyo.formId)
  if (withForm.length === 0) return out
  const stats = await keptFormStats(
    tenantId,
    withForm.map((p) => p.popup.klaviyo.formId!),
    async (ids) => {
      const live = await liveKlaviyoClient(client, tenantId)
      return 'error' in live ? new Map() : readFormStats(live.client, ids)
    }
  )
  for (const p of withForm) {
    const s = stats.get(p.popup.klaviyo.formId!)
    if (s)
      out.set(p.popup.id, {
        views: s.views,
        submissions: s.submissions,
        held: p.stats?.held ?? 0,
        requested: p.stats?.requested ?? 0,
        failed: p.stats?.failed ?? 0
      })
  }
  return out
}

/** Where the embed script is served from (this deployment). */
export async function appOrigin() {
  // The configured app address wins; the request's host is the fallback.
  if (process.env.NEXT_PUBLIC_APP_URL)
    return new URL(process.env.NEXT_PUBLIC_APP_URL).origin
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto =
    h.get('x-forwarded-proto') ??
    (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https')
  return `${proto}://${host}`
}

/** What still needs the owner, from the popup as saved now. */
export function attention(
  content: PopupContent,
  blockers: { field: string; message: string }[],
  photosChecking = 0
) {
  const out = blockers.map((b) => ({ field: b.field, message: b.message }))
  if (!content.values.logo)
    out.push({
      field: 'logo',
      message:
        'No logo: the popup shows your brand name instead. Add a logo in Brand, under Look, or paste its https address below.'
    })
  if (!content.values.image)
    out.push({
      field: 'image',
      message: photosChecking
        ? 'No photo yet: your photos are still being checked for words and badges. A clean one is added here when the check is done, or paste an https image address below.'
        : 'No photo: the popup shows without a picture. Choose one from your photo library below.'
    })
  return out
}

/** Who counted: Klaviyo the last 30 days, GROS everything so far. */
export type PopupNumbers = {
  stats: PopupStats | null
  from: 'klaviyo' | 'gros'
}

/** One popup's numbers: Klaviyo's report for a popup that lives there. */
export async function popupNumbers(
  client: Parameters<typeof listBrandPopups>[0],
  tenantId: string,
  popup: BrandPopup
): Promise<PopupNumbers> {
  const stats = await readPopupStats(client, tenantId, popup.id)
  const reported = popup.klaviyo.formId
    ? (await klaviyoNumbers(client, tenantId, [{ popup, stats }])).get(popup.id)
    : null
  return reported
    ? { stats: reported, from: 'klaviyo' }
    : { stats, from: 'gros' }
}

export async function popupEditorPage(
  context: ClientRequestContext,
  id: string
) {
  const client = await db()
  const found = await readBrandPopup(client, context.tenantId, id)
  if (!found || !found.version) return null
  // The brand inputs carry the photo library with each photo's one-time
  // check (POP-FIX-105), read once.
  const [inputs, codes, fonts, origin, answers, stats, tests, alerts] =
    await Promise.all([
      readBrandInputs(client, context.tenantId, context, {
        listId: found.popup.content.list?.id
      }),
      approvedCodes(client, context.tenantId),
      brandFonts(client, context.tenantId).catch(() => []),
      appOrigin(),
      readPopupAnswers(client, context.tenantId, id),
      popupNumbers(client, context.tenantId, found.popup).then((n) => n.stats),
      readPopupTests(client, context.tenantId),
      readPopupAlerts(client, context.tenantId, id)
    ])
  const own = tests.get(id)
  // Untouched blanks the brand can now fill (the privacy link; a clean photo
  // for a popup made while its photos were still being checked). They join
  // the next save; the editor still opens as "Saved".
  // The new visitor's offer joins the same way (POP-OFFER-202).
  const nextContent =
    found.popup.status !== 'archived' &&
    ['owner', 'admin'].includes(context.tenantRole)
      ? prefillPhoto(
          prefillPrivacy(
            withNewVisitorOffer(found.popup, codes, found.version.compiled),
            inputs.privacyUrl
          ),
          inputs.photos,
          imageSlotOf(found.version.compiled)
        )
      : found.popup.content
  const prefilledPrivacy = nextContent !== found.popup.content
  const popup = prefilledPrivacy
    ? { ...found.popup, content: nextContent }
    : found.popup
  const blockers = publishBlockers(
    found.version.compiled,
    popup.content,
    approvedOfferIds(codes)
  )
  return {
    popup,
    prefilledPrivacy,
    template: {
      title: found.template?.title ?? 'Style',
      version: found.popup.templateVersion,
      newer:
        found.template?.status === 'published' &&
        found.template.publishedVersion &&
        found.template.publishedVersion > found.popup.templateVersion
          ? found.template.publishedVersion
          : null,
      compiled: found.version.compiled
    },
    brandName: inputs.brandName,
    brandLogo: inputs.logo,
    codes: codes.codes,
    offers: codes.offers,
    newVisitor: codes.newVisitor,
    groups: codes.groups,
    maxDiscountPercent: codes.maxDiscountPercent,
    lists: inputs.lists,
    listsAreSample: inputs.listsAreSample,
    listsError: inputs.listsError,
    listsPartial: inputs.listsPartial,
    // Only checked photos with no words on them (POP-FIX-105).
    photos: cleanPhotos(inputs.photos)
      .slice(0, 24)
      .map((p) => ({
        url: p.url,
        alt: p.alt ?? '',
        focus: photoFocus(p.check)
      })),
    /** Library photos still waiting for their check (not offered yet). */
    photosChecking: inputs.photosChecking ?? 0,
    fonts: fonts.map((f) => ({
      family: f.family,
      faces: f.faces.map((x) => ({
        family: x.family,
        url: x.url,
        weight: x.weight ?? 400,
        italic: x.italic ?? false
      }))
    })),
    stateWords: stateWords(found.popup),
    counts: countWords(stats),
    stats,
    answers,
    alerts: alerts.map((a) => ({ kind: a.kind, message: a.message })),
    /** "Testing now: Headline, 40% done" and "+12% since launch". */
    testing: optimizingWords(found.popup.status, own).testing ?? null,
    lift: optimizingWords(found.popup.status, own).lift ?? null,
    /** How many tests are done. */
    tested: own?.history.length ?? 0,
    attention: attention(popup.content, blockers, inputs.photosChecking ?? 0),
    canEdit: context.tenantRole === 'owner' || context.tenantRole === 'admin',
    embedSrc: `${origin}/api/popups/v1/embed`
  }
}

export type PopupEditorView = NonNullable<
  Awaited<ReturnType<typeof popupEditorPage>>
>

/** POP-UX-201: one popup's tests, for "What GROS tested". */
export async function popupTestsPage(
  context: ClientRequestContext,
  id: string
) {
  const client = await db()
  const [found, tests] = await Promise.all([
    readBrandPopup(client, context.tenantId, id),
    readPopupTests(client, context.tenantId)
  ])
  if (!found) return null
  const own = tests.get(id) ?? null
  return {
    popup: { id: found.popup.id, name: found.popup.name },
    tests: own,
    lift: own ? liftWords(own.lifts) : null
  }
}
