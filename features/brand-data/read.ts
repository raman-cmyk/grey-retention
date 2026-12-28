import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { hostOf } from '@/features/brand-profile/mismatch'
import { minConfidence } from '@/features/onboarding/brand-facts'
import { readPages } from '@/lib/db/read-pages'
import {
  codeStanding,
  standingColumns,
  usableNow
} from '@/features/offers/source'
import { logger } from '@/lib/logger'
import type { DesignView } from './design'
import { readDesignPreferences } from './design-store'
import { exampleUses, type ExamplesView } from './examples'
import { readEmailExamples, readSentEmails } from './examples-store'
import type { GuidelinesView } from './guidelines'
import { readGuidelineFiles } from './guidelines-store'
import {
  fromBook,
  hasWords,
  type CoverageInput,
  type OwnerWords,
  type TopicFindings
} from './coverage'
import { isNonProduct } from '@/features/onboarding/catalog/non-product'

/**
 * BDI-001: the reads behind the Brand data checklist (`./coverage`), with
 * the signed-in member's own client, so the row rules decide what is read
 * (every table here is readable by the workspace's active members). Only
 * saved rows count, under the Brand book's own rules (`brand-book.ts`):
 *
 * - a finding counts when it is sure enough (`minConfidence`), and a
 *   sample finding never counts once any reader read the brand for real,
 *   nor at all for a real (not synthetic) brand;
 * - only the Klaviyo catalog's featurable products count, and only the
 *   sample catalog's in a sample workspace (never as found);
 * - a logo, fonts or photos from a website the owner has since changed
 *   are not his;
 * - the owner's positioning and voice count as his once he approved them;
 * - a code counts while it is active and not expired, as the agents read
 *   them (`offersFrom`).
 *
 * Add-ons such as gift cards are not products (ONB-202). Counts are head
 * counts where the rows themselves are not needed. A
 * failed read gives no checklist (logged); the rest of Brand still shows.
 */

type Db = SupabaseClient<Database>

/** Findings read at most (one workspace holds a few hundred). */
const maxFindings = 2_000
/** Active codes read at most (to drop the expired ones). */
const maxCodes = 500
const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const fontName = /^[\p{L}\p{N} '-]{1,60}$/u

type FindingRow = {
  source: string
  topic: string
  pass: string
  confidence: number
}

/** The findings that count, per topic, under the Brand book's rules. */
export function countedFindings(
  rows: readonly FindingRow[],
  { catalogLive, synthetic }: { catalogLive: boolean; synthetic: boolean }
) {
  const live = catalogLive || rows.some((f) => f.pass !== 'sample')
  const topics: Record<string, { count: number; sources: string[] }> = {}
  const sources = new Set<string>()
  for (const f of rows) {
    if (Number(f.confidence) < minConfidence) continue
    if (f.pass === 'sample' && (live || !synthetic)) continue
    const t = (topics[f.topic] ??= { count: 0, sources: [] })
    t.count += 1
    if (!t.sources.includes(f.source)) t.sources.push(f.source)
    sources.add(f.source)
  }
  return {
    topics: topics as Record<string, TopicFindings>,
    sources: [...sources].sort()
  }
}

function ownerWords(
  approved: boolean,
  inBook: boolean,
  saved: unknown
): OwnerWords {
  if (inBook || (approved && hasWords(saved))) return 'approved'
  return hasWords(saved) ? 'draft' : 'none'
}

const fail = (r: { error: unknown }) => {
  if (r.error) throw r.error
}

export async function readCoverageInput(
  db: Db,
  tenantId: string,
  bookContent: unknown,
  at = new Date()
): Promise<CoverageInput> {
  const [profile, logos, kit, status, offers, codes, findings, fonts, set] =
    await Promise.all([
      db
        .from('brand_profiles')
        .select('domain,positioning,voice,revision,approved_revision,synthetic')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('brand_logos')
        .select('domain,on_light,on_dark')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('brand_kits')
        .select('colors,fonts')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('catalog_status')
        .select('live')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('brand_offers')
        .select('max_discount_percent')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('discount_codes')
        // The generated types do not know the store's columns yet.
        .select(standingColumns as 'expires_at')
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .limit(maxCodes),
      db
        .from('brand_findings')
        .select('source,topic,pass,confidence')
        .eq('tenant_id', tenantId)
        .is('superseded_at', null)
        .order('confidence', { ascending: false })
        .limit(maxFindings),
      db
        .from('brand_fonts')
        .select('domain,fonts')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('brand_photo_sets')
        .select('domain,run_id')
        .eq('tenant_id', tenantId)
        .maybeSingle()
    ])
  for (const r of [
    profile,
    logos,
    kit,
    status,
    offers,
    codes,
    findings,
    fonts,
    set
  ])
    fail(r)

  const site = hostOf(profile.data?.domain ?? '')
  const sameSite = (domain: string | null | undefined) =>
    !!site && domain === site
  const live = status.data?.live === true

  // The catalog GROS may feature: the real one, or a sample workspace's sample.
  // Add-ons (ONB-202) are told by their title, so the rows are read.
  const products = async () => {
    if (!status.data) return []
    const read = await readPages((from, to) =>
      db
        .from('products')
        .select('title,bestseller_rank,image_url')
        .eq('tenant_id', tenantId)
        .eq('source', 'klaviyo')
        .eq('synthetic', !live)
        .eq('featurable', true)
        .is('retired_at', null)
        .order('id')
        .range(from, to)
    )
    fail(read)
    return (read.data ?? []).filter((p) => !isNonProduct(p))
  }
  const photos = async (kind: 'product' | 'lifestyle') => {
    if (!set.data || !sameSite(set.data.domain))
      return { count: 0, error: null }
    return await db
      .from('brand_photos')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('run_id', set.data.run_id)
      .eq('kind', kind)
  }
  const [featurable, siteProduct, siteLifestyle] = await Promise.all([
    products(),
    photos('product'),
    photos('lifestyle')
  ])
  fail(siteProduct)
  fail(siteLifestyle)
  const bestsellers = featurable.filter((p) => p.bestseller_rank !== null)
  // Sample pictures are never the brand's own.
  const catalogPhotos = live
    ? featurable.filter((p) => p.image_url !== null)
    : []

  const approved =
    profile.data?.approved_revision != null &&
    profile.data.approved_revision === profile.data.revision
  const written = fromBook(bookContent)
  const logo = logos.data && sameSite(logos.data.domain) ? logos.data : null
  const siteFonts =
    fonts.data && sameSite(fonts.data.domain) && Array.isArray(fonts.data.fonts)
      ? fonts.data.fonts.length
      : 0
  const now = at.getTime()
  const { topics, sources } = countedFindings(
    (findings.data ?? []) as FindingRow[],
    { catalogLive: live, synthetic: profile.data?.synthetic === true }
  )
  return {
    logo: { onLight: !!logo?.on_light, onDark: !!logo?.on_dark },
    colors: (kit.data?.colors ?? []).filter((c) => hex.test(c)).length,
    siteFonts,
    kitFonts: (kit.data?.fonts ?? []).filter((f) => fontName.test(f)).length,
    designTokens: written?.tokens ?? { site: 0, owner: 0 },
    photos: {
      site: {
        product: siteProduct.count ?? 0,
        lifestyle: siteLifestyle.count ?? 0
      },
      catalog: catalogPhotos.length
    },
    products: {
      count: featurable.length,
      bestsellers: bestsellers.length,
      live
    },
    maxDiscount: offers.data?.max_discount_percent ?? null,
    codes: (codes.data ?? []).filter((c) => usableNow(codeStanding(c, now)))
      .length,
    topics,
    sources,
    owner: {
      positioning: ownerWords(
        approved,
        !!written?.owner.positioning,
        profile.data?.positioning
      ),
      voice: ownerWords(approved, !!written?.owner.voice, profile.data?.voice)
    },
    book: written
      ? {
          voice: written.lines.voice,
          customersWho: written.lines.customersWho
        }
      : null
  }
}

/**
 * What the checklist needs for the workspace; null when any read failed
 * (logged). `bookContent` is the newest Brand book's content the page
 * already read (null when there is none or it could not be read). The
 * card words it with the assistant's name (`coverage`).
 */
export async function readCoverage(
  db: Db,
  tenantId: string,
  bookContent: Promise<unknown>
): Promise<CoverageInput | null> {
  try {
    return await readCoverageInput(db, tenantId, await bookContent)
  } catch (error) {
    logger.warn('Brand data unreadable', {
      code: String((error as { code?: unknown })?.code ?? 'unknown')
    })
    return null
  }
}

/** BDI-002: the Example emails card's data; null when a read failed (logged). */
export async function readExamples(
  db: Db,
  tenantId: string
): Promise<ExamplesView | null> {
  try {
    const [examples, sent] = await Promise.all([
      readEmailExamples(db, tenantId),
      readSentEmails(db, tenantId)
    ])
    const uses = exampleUses(examples, sent.ids)
    return {
      examples: examples.map((e, i) => ({ ...e, use: uses[i]! })),
      choices: sent.choices
    }
  } catch (error) {
    logger.warn('Example emails unreadable', {
      code: String((error as { code?: unknown })?.code ?? 'unknown')
    })
    return null
  }
}

/** BDI-003: the Design preferences card's data; null when the read failed (logged). */
export async function readDesign(
  db: Db,
  tenantId: string
): Promise<DesignView | null> {
  try {
    return await readDesignPreferences(db, tenantId)
  } catch (error) {
    logger.warn('Design preferences unreadable', {
      code: String((error as { code?: unknown })?.code ?? 'unknown')
    })
    return null
  }
}

/** BDI-004: the Brand guidelines card's data; null when the read failed (logged). */
export async function readGuidelines(
  db: Db,
  tenantId: string
): Promise<GuidelinesView | null> {
  try {
    return await readGuidelineFiles(db, tenantId)
  } catch (error) {
    logger.warn('Brand guidelines unreadable', {
      code: String((error as { code?: unknown })?.code ?? 'unknown')
    })
    return null
  }
}
