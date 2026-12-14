import 'server-only'
import { headers } from 'next/headers'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { asksFirst, prefillPrivacy, type BrandInputs } from './brand-values'
import { libraryPreview } from './library-preview'
import { cleanPhotos, photoFocus, type PhotoCheck } from './photo-check'
import { readFormStats } from './form-stats'
import { liveKlaviyoClient } from './lists'
import { buildPopup, publishBlockers } from './build'
import type { PopupContent } from './content'
import {
  approvedCodes,
  listBrandPopups,
  readPopupAnswers,
  readPhotoChecks,
  readBrandInputs,
  readBrandPopup,
  readGallery,
  readVersion,
  type BrandPopup,
  type PopupStats
} from './data'
import type { GalleryItem, PopupRow } from './gallery'
import { readPhotoLibrary } from '@/features/onboarding/photo-library'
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
      return p.klaviyo.state === 'live'
        ? `Live: Klaviyo shows it on your website${changed}`
        : `Waiting: published in GROS, not in Klaviyo yet. ${p.klaviyo.note ?? ''}`.trim()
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

export async function popupsPage(context: ClientRequestContext) {
  const client = await db()
  const popupsRead = listBrandPopups(client, context.tenantId)
  // Reports depend only on the saved form IDs, not on the style library.
  const numbersRead = popupsRead.then((popups) =>
    klaviyoNumbers(client, context.tenantId, popups)
  )
  // Library cards are filled with this brand's look: no Klaviyo lists or
  // privacy lookup are needed for a picture.
  const [gallery, popups, brand, fromKlaviyo] = await Promise.all([
    readGallery(client),
    popupsRead,
    libraryBrand(client, context),
    numbersRead
  ])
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
      const own =
        version && version.version === popup.templateVersion
          ? buildPopup(version.compiled, popup.content, {
              brandName,
              mode: 'preview'
            }).document
          : undefined
      return {
        id: popup.id,
        name: popup.name,
        state: stateWords(popup),
        style: `${titles.get(popup.templateId) ?? 'Style'} v${popup.templateVersion}`,
        counts: countWords(fromKlaviyo.get(popup.id) ?? stats),
        ...(own ? { preview: own } : {})
      }
    })
  )
  const items: GalleryItem[] = gallery.map(({ template, version }) => ({
    id: template.id,
    version: version.version,
    title: template.title,
    description: template.description,
    category: template.category,
    tags: template.tags,
    coverUrl: template.coverUrl,
    preview: libraryPreview(version.compiled, brand, {
      askFirst: asksFirst(template)
    }),
    code: null,
    missing: []
  }))
  return {
    rows,
    gallery: items,
    canEdit: context.tenantRole === 'owner' || context.tenantRole === 'admin',
    missing: []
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
  popups: Awaited<ReturnType<typeof listBrandPopups>>
): Promise<Map<string, PopupStats>> {
  const out = new Map<string, PopupStats>()
  const withForm = popups.filter((p) => p.popup.klaviyo.formId)
  if (withForm.length === 0) return out
  const live = await liveKlaviyoClient(client, tenantId)
  if ('error' in live) return out
  const stats = await readFormStats(
    live.client,
    withForm.map((p) => p.popup.klaviyo.formId!)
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
async function appOrigin() {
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
  blockers: { field: string; message: string }[]
) {
  const out = blockers.map((b) => ({ field: b.field, message: b.message }))
  if (!content.values.logo)
    out.push({
      field: 'logo',
      message:
        'No logo: the popup shows your brand name instead. Add a logo in Brand assets or paste its https address below.'
    })
  if (!content.values.image)
    out.push({
      field: 'image',
      message:
        'No photo: the popup shows without a picture. Choose one from your photo library below.'
    })
  return out
}

export async function popupEditorPage(
  context: ClientRequestContext,
  id: string
) {
  const client = await db()
  const found = await readBrandPopup(client, context.tenantId, id)
  if (!found || !found.version) return null
  const [inputs, codes, photos, fonts, origin, answers, checks] =
    await Promise.all([
      readBrandInputs(client, context.tenantId, context),
      approvedCodes(client, context.tenantId),
      readPhotoLibrary(client, context.tenantId).catch(() => []),
      brandFonts(client, context.tenantId).catch(() => []),
      appOrigin(),
      readPopupAnswers(client, context.tenantId, id),
      readPhotoChecks(client, context.tenantId).catch(
        () => new Map<string, PhotoCheck>()
      )
    ])
  const nextContent =
    found.popup.status !== 'archived' &&
    ['owner', 'admin'].includes(context.tenantRole)
      ? prefillPrivacy(found.popup.content, inputs.privacyUrl)
      : found.popup.content
  const prefilledPrivacy = nextContent !== found.popup.content
  const popup = prefilledPrivacy
    ? { ...found.popup, content: nextContent }
    : found.popup
  const blockers = publishBlockers(
    found.version.compiled,
    popup.content,
    new Set(codes.codes.map((c) => c.id))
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
    maxDiscountPercent: codes.maxDiscountPercent,
    lists: inputs.lists,
    listsAreSample: inputs.listsAreSample,
    listsError: inputs.listsError,
    // Only checked photos with no words on them (POP-FIX-105).
    photos: cleanPhotos(
      photos.map((p) => ({
        url: p.url,
        alt: p.alt ?? '',
        kind:
          p.kind === 'product' ? ('product' as const) : ('lifestyle' as const),
        check: checks.get(p.url) ?? null
      }))
    )
      .slice(0, 24)
      .map((p) => ({ url: p.url, alt: p.alt, focus: photoFocus(p.check) })),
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
    // The editor no longer displays counters. Reports belong to the gallery.
    counts: countWords(null),
    stats: null as PopupStats | null,
    answers,
    attention: attention(popup.content, blockers),
    canEdit: context.tenantRole === 'owner' || context.tenantRole === 'admin',
    embedSrc: `${origin}/api/popups/v1/embed`
  }
}

export type PopupEditorView = NonNullable<
  Awaited<ReturnType<typeof popupEditorPage>>
>
