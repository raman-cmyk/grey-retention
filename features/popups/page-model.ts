import 'server-only'
import { headers } from 'next/headers'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { generateContent, type Missing } from './brand-values'
import { buildPopup, publishBlockers } from './build'
import type { PopupContent } from './content'
import {
  approvedCodes,
  listBrandPopups,
  readPopupAnswers,
  readBrandInputs,
  readBrandPopup,
  readGallery,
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
  p: Pick<
    BrandPopup,
    | 'status'
    | 'installedSeenAt'
    | 'installedOrigin'
    | 'revision'
    | 'publishedRevision'
  >
) {
  const changed =
    p.publishedRevision != null && p.revision > p.publishedRevision
      ? ' · has unpublished changes'
      : ''
  switch (p.status) {
    case 'draft':
      return 'Draft: not on your website'
    case 'paused':
      return `Paused: your website does not show it${changed}`
    case 'archived':
      return 'Archived'
    case 'published':
      return p.installedSeenAt
        ? `Live: last seen on ${p.installedOrigin ?? 'your website'}${changed}`
        : `Published: waiting for the install code on your website${changed}`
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
  const [gallery, popups, inputs] = await Promise.all([
    readGallery(client),
    listBrandPopups(client, context.tenantId),
    readBrandInputs(client, context.tenantId, context)
  ])
  const titles = new Map(gallery.map((g) => [g.template.id, g.template.title]))
  const rows: PopupRow[] = popups
    .filter((p) => p.popup.status !== 'archived')
    .concat(popups.filter((p) => p.popup.status === 'archived'))
    .map(({ popup, stats }) => ({
      id: popup.id,
      name: popup.name,
      state: stateWords(popup),
      style: `${titles.get(popup.templateId) ?? 'Style'} v${popup.templateVersion}`,
      counts: countWords(stats)
    }))
  // What the owner still has to add: shown once above the styles (from the
  // first style) and per style, since a style with a game needs an offer
  // and a plain sign-up does not.
  const hidden = ['privacyUrl', 'list', 'origins']
  const needs = (list: Missing[]) =>
    list.filter((m) => !hidden.includes(m.field)).map((m) => m.label)
  let missing: Missing[] = []
  const items: GalleryItem[] = gallery.map(({ template, version }, i) => {
    const made = generateContent(version.compiled, inputs)
    if (i === 0) missing = made.missing
    const built = buildPopup(version.compiled, made.content, {
      brandName: inputs.brandName,
      mode: 'preview'
    })
    return {
      id: template.id,
      title: template.title,
      description: template.description,
      category: template.category,
      tags: template.tags,
      coverUrl: template.coverUrl,
      preview: built.document,
      code: made.content.offer.mode === 'code' ? made.content.offer.code : null,
      missing: needs(made.missing)
    }
  })
  return {
    rows,
    gallery: items,
    canEdit: context.tenantRole === 'owner' || context.tenantRole === 'admin',
    missing: needs(missing)
  }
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
  const [inputs, codes, photos, fonts, stats, origin, answers] =
    await Promise.all([
      readBrandInputs(client, context.tenantId, context),
      approvedCodes(client, context.tenantId),
      readPhotoLibrary(client, context.tenantId).catch(() => []),
      brandFonts(client, context.tenantId).catch(() => []),
      listBrandPopups(client, context.tenantId).then(
        (all) => all.find((p) => p.popup.id === id)?.stats ?? null
      ),
      appOrigin(),
      readPopupAnswers(client, context.tenantId, id)
    ])
  const blockers = publishBlockers(
    found.version.compiled,
    found.popup.content,
    new Set(codes.codes.map((c) => c.id))
  )
  return {
    popup: found.popup,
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
    photos: photos.slice(0, 24).map((p) => ({ url: p.url, alt: p.alt ?? '' })),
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
    attention: attention(found.popup.content, blockers),
    canEdit: context.tenantRole === 'owner' || context.tenantRole === 'admin',
    embedSrc: `${origin}/api/popups/v1/embed`
  }
}

export type PopupEditorView = NonNullable<
  Awaited<ReturnType<typeof popupEditorPage>>
>
