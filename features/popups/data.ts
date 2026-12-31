import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { brandTokens } from '@/features/onboarding/brand-tokens'
import {
  listCorrections,
  ownerTokens
} from '@/features/onboarding/brand-book-corrections'
import { givenTokens, resolveTokens } from '@/features/design-engine/tokens'
import { brandFonts } from '@/features/onboarding/brand-fonts'
import { readPhotoLibrary } from '@/features/onboarding/photo-library'
import { hostOf } from '@/features/onboarding/suggested-competitors'
import { discountCap } from '@/features/offers/cap'
import { SupabaseOfferSource, usableNow } from '@/features/offers/source'
import {
  offerWithinLimit,
  readShopperOffers,
  type ShopperOffer
} from '@/features/offers/plan'
import { logger } from '@/lib/logger'
import type { BrandInputs } from './brand-values'
import {
  COMPILER_VERSION,
  compileTemplate,
  parseSchema,
  type CompiledTemplate,
  type TemplateSchema
} from './compile'
import type { TestOffer, TestOrders } from './offer-test/model'
import { parseContent, type PopupContent } from './content'
import {
  labelIsNotText,
  photoCheckSchema,
  samplesAllowed,
  type PhotoCheck
} from './photo-check'
import type { PhotoCandidate, PhotoLookDetails } from './photo-pick'
import type { Issue } from './issues'
import { readLists, type ListsRead } from './lists'
import type { PopupGroup } from './content'
import { newVisitorFrom, planGroups, type NewVisitor } from './offer-pick'
import { brandPrivacyUrl } from './privacy'

/**
 * POP-001: the popup library's reads. Members and admins read with their
 * own client, so the row rules decide what they see (`popup_*` tables in
 * migration 090137). The new tables are not in the generated types until
 * the next `pnpm supabase:types`, so they are reached through the narrow
 * untyped signature below.
 */

type Db = SupabaseClient<Database>
type Row = Record<string, unknown>
type Result<T> = PromiseLike<{
  data: T | null
  error: { message?: string; code?: string } | null
}>
type Query = Result<Row[]> & {
  eq(column: string, value: unknown): Query
  in(column: string, values: unknown[]): Query
  neq(column: string, value: unknown): Query
  like(column: string, pattern: string): Query
  gt(column: string, value: unknown): Query
  order(column: string, options?: { ascending?: boolean }): Query
  limit(n: number): Query
  maybeSingle(): Result<Row>
}
export type Untyped = {
  from(table: string): { select(columns: string): Query }
  rpc(fn: string, args?: Record<string, unknown>): Result<unknown>
}
export const untyped = (db: unknown) => db as Untyped

export type TemplateStatus = 'draft' | 'published' | 'archived'
export type TemplateSummary = {
  id: string
  slug: string
  title: string
  description: string
  category: string
  tags: string[]
  coverUrl: string | null
  status: TemplateStatus
  latestVersion: number
  publishedVersion: number | null
  updatedAt: string
}
export type TemplateVersion = {
  version: number
  sourceHtml: string
  sourceCss: string
  schema: TemplateSchema
  compiled: CompiledTemplate
  issues: Issue[]
  note: string
  createdAt: string
}

const templateColumns =
  'id,slug,title,description,category,tags,cover_url,status,latest_version,published_version,updated_at'

function toTemplate(r: Row): TemplateSummary {
  return {
    id: String(r.id),
    slug: String(r.slug),
    title: String(r.title),
    description: String(r.description ?? ''),
    category: String(r.category ?? ''),
    tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
    coverUrl: typeof r.cover_url === 'string' ? r.cover_url : null,
    status: r.status as TemplateStatus,
    latestVersion: Number(r.latest_version),
    publishedVersion:
      r.published_version == null ? null : Number(r.published_version),
    updatedAt: String(r.updated_at)
  }
}

/**
 * A stored version, compiled by the current compiler: a version saved by
 * an older compiler is compiled again from its kept source and schema.
 */
export function toVersion(r: Row): TemplateVersion {
  const schema = parseSchema(r.schema)
  const stored = r.compiled as CompiledTemplate | null
  const fresh =
    Number(r.compiler_version) === COMPILER_VERSION &&
    stored &&
    typeof stored.html === 'string'
      ? {
          compiled: stored,
          issues: (Array.isArray(r.issues) ? r.issues : []) as Issue[]
        }
      : compileTemplate({
          html: String(r.source_html),
          css: String(r.source_css ?? ''),
          schema
        })
  return {
    version: Number(r.version),
    sourceHtml: String(r.source_html),
    sourceCss: String(r.source_css ?? ''),
    schema,
    compiled: fresh.compiled,
    issues: fresh.issues,
    note: String(r.note ?? ''),
    createdAt: String(r.created_at)
  }
}

const versionColumns =
  'version,source_html,source_css,schema,compiled,compiler_version,issues,note,created_at'

/** Every template (platform admins; the row rules refuse anyone else). */
export async function listTemplates(db: Db): Promise<TemplateSummary[]> {
  const { data, error } = await untyped(db)
    .from('popup_templates')
    .select(templateColumns)
    .order('updated_at', { ascending: false })
    .limit(300)
  if (error) throw new Error(error.message ?? 'popup templates')
  return (data ?? []).map(toTemplate)
}

export async function readTemplate(db: Db, id: string) {
  const [t, v] = await Promise.all([
    untyped(db)
      .from('popup_templates')
      .select(templateColumns)
      .eq('id', id)
      .maybeSingle(),
    untyped(db)
      .from('popup_template_versions')
      .select(versionColumns)
      .eq('template_id', id)
      .order('version', { ascending: false })
      .limit(50)
  ])
  if (t.error || v.error)
    throw new Error(t.error?.message ?? v.error?.message ?? 'popup template')
  if (!t.data) return null
  return {
    template: toTemplate(t.data),
    versions: (v.data ?? []).map(toVersion)
  }
}

/** One template version (members see published ones and their own popups'). */
export async function readVersion(db: Db, templateId: string, version: number) {
  const { data, error } = await untyped(db)
    .from('popup_template_versions')
    .select(versionColumns)
    .eq('template_id', templateId)
    .eq('version', version)
    .maybeSingle()
  if (error) throw new Error(error.message ?? 'popup template version')
  return data ? toVersion(data) : null
}

/** The gallery: published templates with the version owners start from. */
export async function readGallery(db: Db) {
  const { data, error } = await untyped(db)
    .from('popup_templates')
    .select(templateColumns)
    .eq('status', 'published')
    .order('updated_at', { ascending: false })
    .limit(300)
  if (error) throw new Error(error.message ?? 'popup gallery')
  return withVersions(db, (data ?? []).map(toTemplate))
}

/**
 * The version each template shows: the published one, or the newest of one
 * that is not. One read for them all, without the pasted source: it is as
 * large as the compiled design, and only a design from an older compiler
 * needs it (POP-LIB-100).
 */
export async function withVersions(db: Db, templates: TemplateSummary[]) {
  if (!templates.length) return []
  const shown = (t: TemplateSummary) => t.publishedVersion ?? t.latestVersion
  const read = async (of: TemplateSummary[], columns: string) => {
    // A hundred at a time: a longer list of ids makes too long an address.
    const parts = Array.from({ length: Math.ceil(of.length / 100) }, (_, i) =>
      of.slice(i * 100, i * 100 + 100)
    )
    const rows = await Promise.all(
      parts.map(async (part) => {
        const { data, error } = await untyped(db)
          .from('popup_template_versions')
          .select(`template_id,${columns}`)
          .in(
            'template_id',
            part.map((t) => t.id)
          )
          .in('version', [...new Set(part.map(shown))])
        if (error) throw new Error(error.message ?? 'popup template versions')
        return (data ?? []) as Row[]
      })
    )
    return rows.flat()
  }
  const rows = await read(
    templates,
    'version,schema,compiled,compiler_version,issues,note,created_at'
  )
  const rowOf = (from: Row[], t: TemplateSummary) =>
    from.find((r) => r.template_id === t.id && Number(r.version) === shown(t))
  const old = templates.filter((t) => {
    const row = rowOf(rows, t)
    return row && Number(row.compiler_version) !== COMPILER_VERSION
  })
  const sources = await read(old, versionColumns)
  return templates.flatMap((template) => {
    const row = rowOf(sources, template) ?? rowOf(rows, template)
    return row
      ? [
          {
            template,
            version: toVersion({ source_html: '', source_css: '', ...row })
          }
        ]
      : []
  })
}

/** Rechecks the chosen published design at the time of generation. */
export async function readPublishedTemplate(db: Db, id: string) {
  const { data, error } = await untyped(db)
    .from('popup_templates')
    .select(templateColumns)
    .eq('id', id)
    .eq('status', 'published')
    .maybeSingle()
  if (error) throw new Error(error.message ?? 'popup template')
  if (!data) return null
  const template = toTemplate(data)
  const version = template.publishedVersion
    ? await readVersion(db, id, template.publishedVersion)
    : null
  return version ? { template, version } : null
}

export type PopupStatus = 'draft' | 'published' | 'paused' | 'archived'
export type BrandPopup = {
  id: string
  publicId: string
  name: string
  status: PopupStatus
  templateId: string
  templateVersion: number
  content: PopupContent
  revision: number
  publishedRevision: number | null
  publishedAt: string | null
  installedSeenAt: string | null
  installedOrigin: string | null
  updatedAt: string
  /** The Klaviyo form this popup became, and what the last push did. */
  klaviyo: {
    formId: string | null
    state: 'none' | 'live' | 'off' | 'held' | 'failed'
    note: string | null
    syncedAt: string | null
  }
}

const popupColumns =
  'id,public_id,name,status,template_id,template_version,content,revision,published_revision,published_at,installed_seen_at,installed_origin,updated_at,klaviyo_form_id,klaviyo_state,klaviyo_note,klaviyo_synced_at'

function toPopup(r: Row): BrandPopup {
  return {
    id: String(r.id),
    publicId: String(r.public_id),
    name: String(r.name),
    status: r.status as PopupStatus,
    templateId: String(r.template_id),
    templateVersion: Number(r.template_version),
    content: parseContent(r.content).content,
    revision: Number(r.revision),
    publishedRevision:
      r.published_revision == null ? null : Number(r.published_revision),
    publishedAt: (r.published_at as string | null) ?? null,
    installedSeenAt: (r.installed_seen_at as string | null) ?? null,
    installedOrigin: (r.installed_origin as string | null) ?? null,
    updatedAt: String(r.updated_at),
    klaviyo: {
      formId: (r.klaviyo_form_id as string | null) ?? null,
      state: (r.klaviyo_state as BrandPopup['klaviyo']['state']) ?? 'none',
      note: (r.klaviyo_note as string | null) ?? null,
      syncedAt: (r.klaviyo_synced_at as string | null) ?? null
    }
  }
}

export type PopupStats = {
  views: number
  submissions: number
  held: number
  requested: number
  failed: number
}

export async function listBrandPopups(db: Db, tenantId: string) {
  const [rows, stats] = await Promise.all([
    untyped(db)
      .from('brand_popups')
      .select(popupColumns)
      .eq('tenant_id', tenantId)
      .order('updated_at', { ascending: false })
      .limit(100),
    untyped(db).rpc('brand_popup_stats', { t: tenantId })
  ])
  if (rows.error) throw new Error(rows.error.message ?? 'brand popups')
  if (stats.error)
    logger.warn('popups.stats_unavailable', { code: stats.error.code })
  const byId = (stats.data ?? {}) as Record<string, PopupStats>
  return (rows.data ?? []).map((r) => {
    const p = toPopup(r)
    return { popup: p, stats: byId[p.id] ?? null }
  })
}

/** One popup's counts, or null when they cannot be read. */
export async function readPopupStats(
  db: Db,
  tenantId: string,
  id: string
): Promise<PopupStats | null> {
  const { data, error } = await untyped(db).rpc('brand_popup_stats', {
    t: tenantId
  })
  if (error) {
    logger.warn('popups.stats_unavailable', { code: error.code })
    return null
  }
  return ((data ?? {}) as Record<string, PopupStats>)[id] ?? null
}

/** What visitors answered in a popup's questions: counts per answer. */
export type AnswerCounts = {
  question: string
  answers: { answer: string; count: number }[]
}
export async function readPopupAnswers(
  db: Db,
  tenantId: string,
  id: string,
  /** Throws when it cannot be read; the page shows nothing instead. */
  strict = false
): Promise<AnswerCounts[]> {
  const { data, error } = await untyped(db).rpc('brand_popup_answers', {
    t: tenantId,
    popup: id
  })
  if (error) {
    logger.warn('popups.answers_unavailable', { code: error.code })
    if (strict) throw new Error('answers_unavailable')
    return []
  }
  return Array.isArray(data) ? (data as AnswerCounts[]) : []
}

export async function readBrandPopup(db: Db, tenantId: string, id: string) {
  const { data, error } = await untyped(db)
    .from('brand_popups')
    .select(popupColumns)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message ?? 'brand popup')
  if (!data) return null
  const popup = toPopup(data)
  const [version, template] = await Promise.all([
    readVersion(db, popup.templateId, popup.templateVersion),
    untyped(db)
      .from('popup_templates')
      .select(templateColumns)
      .eq('id', popup.templateId)
      .maybeSingle()
  ])
  return {
    popup,
    version,
    template: template.data ? toTemplate(template.data) : null
  }
}

/** Active, unexpired codes within the owner's max discount (and margin floor). */
export type ApprovedCode = {
  id: string
  code: string
  percent: number
  /** When it stops working, ISO; null when it has no end date. */
  expiresAt: string | null
}

export async function approvedCodes(
  db: Db,
  tenantId: string
): Promise<ApprovedOffers> {
  return (await approvedCodesOrNull(db, tenantId)) ?? noOffers
}

/**
 * What a popup may offer: the approved codes, the other offers within the
 * cost limit, and what a new visitor gets (POP-OFFER-202).
 */
export type ApprovedOffers = {
  codes: ApprovedCode[]
  offers: ShopperOffer[]
  newVisitor: NewVisitor
  /** What the other groups of shoppers get. */
  groups: PopupGroup[]
  maxDiscountPercent: number | null
}

const noOffers: ApprovedOffers = {
  codes: [],
  offers: [],
  newVisitor: { state: 'unset' },
  groups: [],
  maxDiscountPercent: null
}

/**
 * The approved codes, or null when they could not be read (POP-AUTO-104:
 * the monitor never takes "could not read" for "no longer approved").
 */
export async function approvedCodesOrNull(
  db: Db,
  tenantId: string
): Promise<ApprovedOffers | null> {
  const [managed, shopper] = await Promise.all([
    new SupabaseOfferSource(db).managed(tenantId),
    readShopperOffers(db, tenantId)
  ])
  if (!managed || !shopper) return null
  const { maxDiscountPercent } = discountCap(managed)
  const codes =
    maxDiscountPercent == null
      ? []
      : managed.codes
          .filter((c) => usableNow(c) && c.percent <= maxDiscountPercent)
          .map((c) => ({
            id: c.id,
            code: c.code,
            percent: c.percent,
            expiresAt: c.expiresAt
          }))
  return {
    maxDiscountPercent,
    codes,
    offers: shopper.offers.filter((o) =>
      offerWithinLimit(o, shopper.plan?.maxCost ?? null)
    ),
    newVisitor: newVisitorFrom(codes, shopper.offers, shopper.plan),
    groups: planGroups(codes, shopper.offers, shopper.plan)
  }
}

/**
 * Everything the generator needs, read with the member's own client
 * through GROS's existing brand readers (no second intake). A part that
 * cannot be read counts as missing rather than failing the whole popup.
 */
export async function readBrandInputs(
  db: Db,
  tenantId: string,
  context: { tenantName: string; timezone: string },
  /** Library previews need neither Klaviyo lists nor the privacy lookup. */
  options: {
    lists?: boolean
    privacy?: boolean
    /** The popup's saved list: always looked up when not every list is read. */
    listId?: string | null
  } = {}
): Promise<
  BrandInputs & {
    listsAreSample: boolean
    listsError: string | null
    /** The account has more lists than these. */
    listsPartial: boolean
  }
> {
  const withLists = options.lists ?? true
  const withPrivacy = options.privacy ?? true
  const soft = async <T>(
    what: string,
    read: () => Promise<T>,
    fallback: T
  ): Promise<T> => {
    try {
      return await read()
    } catch (e) {
      logger.warn('popups.brand_input_unavailable', {
        what,
        error: e instanceof Error ? e.message : 'unknown'
      })
      return fallback
    }
  }
  const [
    profile,
    logo,
    kit,
    fonts,
    photos,
    offers,
    lists,
    tokens,
    corrections
  ] = await Promise.all([
    soft(
      'profile',
      async () =>
        (
          await db
            .from('brand_profiles')
            .select('brand_name,domain')
            .eq('tenant_id', tenantId)
            .maybeSingle()
        ).data,
      null
    ),
    soft(
      'logo',
      async () =>
        (
          await db
            .from('brand_logos')
            .select('domain,on_light')
            .eq('tenant_id', tenantId)
            .maybeSingle()
        ).data,
      null
    ),
    soft(
      'kit',
      async () =>
        (
          await db
            .from('brand_kits')
            .select('colors')
            .eq('tenant_id', tenantId)
            .maybeSingle()
        ).data,
      null
    ),
    soft('fonts', () => brandFonts(db, tenantId), []),
    soft('photos', () => readPhotoLibrary(db, tenantId), []),
    soft('offers', () => approvedCodes(db, tenantId), noOffers),
    withLists
      ? soft<ListsRead>(
          'lists',
          () =>
            readLists(
              db,
              tenantId,
              context.timezone,
              process.env,
              options.listId
            ),
          {
            lists: [],
            sample: false,
            error: 'Your Klaviyo lists could not be read.'
          }
        )
      : ({ lists: [], sample: false } as ListsRead),
    soft('design', () => brandTokens(db, tenantId), null),
    soft('design corrections', () => listCorrections(db, tenantId), [])
  ])
  const checks = await soft(
    'photo checks',
    () =>
      readPhotoChecks(
        db,
        tenantId,
        photos.map((p) => p.url)
      ),
    {
      done: new Map<string, PhotoCheck>(),
      waiting: 0,
      looks: new Map<string, PhotoLookDetails>()
    }
  )
  const site = hostOf(profile?.domain ?? '')
  const privacyUrl = withPrivacy
    ? await soft(
        'privacy policy',
        () => brandPrivacyUrl(db, tenantId, site),
        null
      )
    : null
  return {
    brandName: profile?.brand_name?.trim() || context.tenantName,
    domain: site || null,
    privacyUrl,
    // A logo read from a website the owner has since changed is not theirs.
    logo: logo && site && logo.domain === site ? logo.on_light : null,
    colors: kit?.colors ?? [],
    fonts: fonts.map((f) => ({
      family: f.family,
      roles: f.roles,
      faces: f.faces.map((x) => ({
        family: x.family,
        url: x.url,
        weight: x.weight ?? 400,
        italic: x.italic ?? false
      }))
    })),
    photos: photos.map((p) => ({
      url: p.url,
      kind: p.kind === 'product' ? 'product' : 'lifestyle',
      source: p.source,
      alt: p.alt,
      check: checks.done.get(p.url) ?? null,
      look: checks.looks?.get(p.url) ?? null,
      // The catalog lists its products best sellers first.
      bestseller:
        p.source === 'catalog'
          ? photos.filter((x) => x.source === 'catalog').indexOf(p) + 1
          : null
    })),
    photosChecking: checks.waiting,
    codes: offers.codes,
    offers: offers.offers,
    newVisitor: offers.newVisitor,
    groups: offers.groups,
    maxDiscountPercent: offers.maxDiscountPercent,
    design: givenTokens(
      resolveTokens({ site: tokens, owner: ownerTokens(corrections) })
    ),
    lists: lists.lists,
    listsAreSample: lists.sample,
    listsError: lists.error ?? null,
    listsPartial: lists.more ?? false
  }
}

/**
 * POP-FIX-105: the one-time checks of these photos (the workspace's photo
 * library), by address: the finished ones, and how many are still waiting
 * for their check (pending, being checked, a failed try with tries left, or
 * a sample answer in production).
 * Photos that are not finished are never used. Read in small groups of
 * addresses, so a large library never makes an over-long request.
 */
export async function readPhotoChecks(
  db: Db,
  tenantId: string,
  urls: readonly string[]
): Promise<{
  done: Map<string, PhotoCheck>
  waiting: number
  /** POP-IMG-101: the checks' design details, for picking the right one. */
  looks?: Map<string, PhotoLookDetails>
}> {
  const wanted = [...new Set(urls)].filter((u) => u.length <= 2000)
  const groups: string[][] = []
  for (let i = 0; i < wanted.length; i += 40)
    groups.push(wanted.slice(i, i + 40))
  const pages = await Promise.all(
    groups.map(async (group) => {
      const { data, error } = await untyped(db)
        .from('brand_photo_checks')
        .select(
          'url,status,attempts,checked_by,has_text,text_coverage,photo_type,has_badges_or_arrows,has_watermark,focal_x,focal_y,kind,people,plain_background,crop_safe,width,height,promotional:catalog_label->promotionalWords'
        )
        .eq('tenant_id', tenantId)
        .in('url', group)
      if (error) throw new Error(error.message ?? 'photo checks')
      return (data ?? []) as Record<string, unknown>[]
    })
  )
  const done = new Map<string, PhotoCheck>()
  const looks = new Map<string, PhotoLookDetails>()
  let waiting = 0
  const samples = samplesAllowed()
  for (const row of pages.flat()) {
    if (typeof row.url !== 'string') continue
    if (row.status !== 'done') {
      if (row.status !== 'failed' || Number(row.attempts) < 4) waiting++
      continue
    }
    // A sample answer is never used in production; a real model redoes it.
    if (row.checked_by === 'sample' && !samples) {
      waiting++
      continue
    }
    const check = photoCheckSchema.safeParse({
      hasText: row.has_text,
      textCoverage: Number(row.text_coverage),
      type: row.photo_type,
      hasBadgesOrArrows: row.has_badges_or_arrows,
      hasWatermark: row.has_watermark,
      focalX: Number(row.focal_x),
      focalY: Number(row.focal_y)
    })
    if (check.success) {
      done.set(
        row.url,
        labelIsNotText(check.data, {
          kind: typeof row.kind === 'string' ? row.kind : null,
          // From the label: members may not read `promotional_words` itself,
          // and one refused column fails the whole read (POP-PHOTO-304).
          promotionalWords: Array.isArray(row.promotional)
            ? row.promotional
            : null
        })
      )
      const n = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
      looks.set(row.url, {
        kind: typeof row.kind === 'string' ? row.kind : null,
        people: typeof row.people === 'boolean' ? row.people : null,
        plainBackground:
          typeof row.plain_background === 'boolean'
            ? row.plain_background
            : null,
        cropSafe: typeof row.crop_safe === 'boolean' ? row.crop_safe : null,
        width: n(row.width),
        height: n(row.height)
      })
    }
  }
  return { done, waiting, looks }
}

/** POP-OFFER-TEST-001: what only a test of two offers has. */
type OfferTestParts = {
  id?: string
  offers?: { a: TestOffer; b: TestOffer } | null
  /** Null: not read from Klaviyo yet. */
  orders?: TestOrders | null
}
const offerParts = (r: Record<string, unknown>): OfferTestParts => ({
  id: String(r.id ?? ''),
  offers: (r.offers as OfferTestParts['offers']) ?? null,
  orders: (r.orders as TestOrders | null) ?? null
})

/** POP-AUTO-103: a popup's tests, as the owner sees them. */
export type PopupTests = {
  running:
    | ({
        area: string
        summary: string
        startedAt: string
        viewsA: number
        viewsB: number
        signupsA?: number
        signupsB?: number
      } & OfferTestParts)
    | null
  history: ({
    area: string
    status: 'won' | 'lost' | 'stopped'
    summary: string
    lift: number | null
    reason: string
    endedAt: string
    /** The final counts the database kept (visitors and sign-ups per arm). */
    viewsA: number
    signupsA: number
    viewsB: number
    signupsB: number
    startedAt?: string
    probability?: number | null
  } & OfferTestParts)[]
  lifts: number[]
}

/** Every popup's running test and finished tests (members; never throws). */
export async function readPopupTests(
  db: Db,
  tenantId: string,
  strict = false
): Promise<Map<string, PopupTests>> {
  const { data, error } = await untyped(db).rpc('brand_popup_tests', {
    t: tenantId
  })
  const out = new Map<string, PopupTests>()
  if (error || !data || typeof data !== 'object') {
    if (error) logger.warn('popups.tests_unavailable', { code: error.code })
    if (error && strict) throw new Error('tests_unavailable')
    return out
  }
  for (const [id, raw] of Object.entries(data as Record<string, unknown>)) {
    const r = (raw ?? {}) as Record<string, unknown>
    const running = r.running as Record<string, unknown> | null
    out.set(id, {
      running: running
        ? {
            area: String(running.area),
            summary: String(running.summary ?? ''),
            startedAt: String(running.startedAt),
            viewsA: Number(running.viewsA ?? 0),
            viewsB: Number(running.viewsB ?? 0),
            signupsA: Number(running.signupsA ?? 0),
            signupsB: Number(running.signupsB ?? 0),
            ...offerParts(running)
          }
        : null,
      history: (Array.isArray(r.history) ? r.history : []).map((h) => {
        const x = h as Record<string, unknown>
        return {
          area: String(x.area),
          status: x.status as 'won' | 'lost' | 'stopped',
          summary: String(x.summary ?? ''),
          lift: x.lift == null ? null : Number(x.lift),
          reason: String(x.reason ?? ''),
          endedAt: String(x.endedAt ?? ''),
          viewsA: Number(x.viewsA ?? 0),
          signupsA: Number(x.signupsA ?? 0),
          viewsB: Number(x.viewsB ?? 0),
          signupsB: Number(x.signupsB ?? 0),
          startedAt: String(x.startedAt ?? ''),
          probability: x.probability == null ? null : Number(x.probability),
          ...offerParts(x)
        }
      }),
      lifts: (Array.isArray(r.lifts) ? r.lifts : [])
        .map(Number)
        .filter(Number.isFinite)
    })
  }
  return out
}

/** POP-AUTO-104: a live popup's open alert, as the owner reads it. */
export type PopupAlert = { popupId: string; kind: string; message: string }

/** The store's open popup alerts, newest first (members; never throws). */
export async function readPopupAlerts(
  db: Db,
  tenantId: string,
  popupId?: string,
  strict = false
): Promise<PopupAlert[]> {
  let query = untyped(db)
    .from('popup_alerts')
    .select('popup_id,kind,message,created_at')
    .eq('tenant_id', tenantId)
    .eq('open', true)
  if (popupId) query = query.eq('popup_id', popupId)
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) {
    logger.warn('popups.alerts_unavailable', { code: error.code })
    if (strict) throw new Error('alerts_unavailable')
    return []
  }
  return (data ?? []).map((r) => ({
    popupId: String(r.popup_id),
    kind: String(r.kind),
    message: String(r.message)
  }))
}

/**
 * POP-AUTO-103/104: the scheduled workers' reads. The popup tables are
 * closed to the service role (20260914090137), so the optimizer and the
 * monitor read through service-only database functions.
 */
export type WorkerPopupRow = {
  id: string
  tenant_id: string
  name: string
  status: string
  revision: number
  published_revision: number | null
  published_at: string | null
  content: unknown
  published_payload: Record<string, unknown> | null
  template_id: string
  template_version: number
}

/** The same popup in the shape the pages use. */
export const asBrandPopup = (row: WorkerPopupRow): BrandPopup =>
  toPopup(row as unknown as Row)

export type WorkerPopup = {
  popup: WorkerPopupRow
  version: TemplateVersion | null
  /** Test areas resting after GROS could not make a usable change. */
  resting: Record<string, string>
}

/** Live popups of active stores, by id after `after` (a cursor). Throws. */
export async function listLivePopups(
  db: Db,
  after: string | null,
  max = 50
): Promise<{ id: string; tenant: string }[]> {
  const { data, error } = await untyped(db).rpc('popup_worker_live', {
    after,
    max
  })
  if (error) throw new Error(error.message ?? 'live popups')
  return (Array.isArray(data) ? data : []).map((r) => ({
    id: String((r as { id: unknown }).id),
    tenant: String((r as { tenant: unknown }).tenant)
  }))
}

/** One popup with its template version; null when it does not exist. Throws. */
export async function readWorkerPopup(
  db: Db,
  tenantId: string,
  popupId: string
): Promise<WorkerPopup | null> {
  const { data, error } = await untyped(db).rpc('popup_worker_read', {
    t: tenantId,
    popup: popupId
  })
  if (error) throw new Error(error.message ?? 'popup')
  if (!data || typeof data !== 'object') return null
  const r = data as { popup?: unknown; version?: unknown; resting?: unknown }
  if (!r.popup || typeof r.popup !== 'object') return null
  return {
    popup: r.popup as WorkerPopupRow,
    version:
      r.version && typeof r.version === 'object'
        ? toVersion(r.version as Row)
        : null,
    resting:
      r.resting && typeof r.resting === 'object'
        ? (r.resting as Record<string, string>)
        : {}
  }
}

/**
 * POP-IMG-101: the pictures the store's other popups show (not archived),
 * so a new popup can show a different one. Empty when they can't be read.
 */
export async function storeImages(
  db: Db,
  tenantId: string,
  except?: string
): Promise<Set<string>> {
  const { data, error } = await untyped(db)
    .from('brand_popups')
    .select('id,content')
    .eq('tenant_id', tenantId)
    .neq('status', 'archived')
    .limit(50)
  if (error) return new Set()
  return new Set(
    ((data ?? []) as { id: string; content: unknown }[])
      .filter((r) => r.id !== except)
      .map(
        (r) =>
          (r.content as { values?: { image?: unknown } } | null)?.values?.image
      )
      .filter((u): u is string => typeof u === 'string' && u.length > 0)
  )
}

/**
 * POP-IMG-101: the photo library with each photo's check, for a worker
 * (the server's own client, after the caller chose the workspace). Throws
 * when the library cannot be read.
 */
export async function readPhotoCandidates(
  db: Db,
  tenantId: string
): Promise<PhotoCandidate[]> {
  const photos = await readPhotoLibrary(db, tenantId)
  const checks = await readPhotoChecks(
    db,
    tenantId,
    photos.map((p) => p.url)
  )
  const catalog = photos.filter((p) => p.source === 'catalog')
  return photos.map((p) => ({
    url: p.url,
    kind: p.kind === 'product' ? 'product' : 'lifestyle',
    source: p.source,
    alt: p.alt,
    check: checks.done.get(p.url) ?? null,
    look: checks.looks?.get(p.url) ?? null,
    bestseller: p.source === 'catalog' ? catalog.indexOf(p) + 1 : null
  }))
}
