import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { campaignWorkspace } from '@/features/campaigns/data'
import { createClient } from '@/lib/supabase/server'
import { listCorrections } from '@/features/onboarding/brand-book-corrections'
import type { CoverageInput } from '@/features/brand-data/coverage'
import type { DesignView } from '@/features/brand-data/design'
import type { ExamplesView } from '@/features/brand-data/examples'
import type { GuidelinesView } from '@/features/brand-data/guidelines'
import {
  readCoverage,
  readDesign,
  readExamples,
  readGuidelines
} from '@/features/brand-data/read'
import { brandBookView, type BookRow, type BrandBookView } from './book-view'
import {
  rewriteState,
  type RewriteRow,
  type RewriteState
} from './rewrite-view'
import { brandProfileData } from './data'
import type { Mismatch } from './mismatch'
import { lastUpdated, profileViews, type SectionView } from './view'

/**
 * What the Brand page (UI-BRAND, `/brand` since UI-BRAND-2) shows: the brand
 * version and its approval, the profile's six sections, the catalog and
 * the permitted offers, the brand's history and the latest Brand book's
 * version. Every read is the member's own session (row level security);
 * the page's buttons call the existing server actions, which check the
 * owner again.
 */
export type BrandVersion = {
  revision: number
  approvedRevision: number | null
}

export type CatalogProduct = {
  id: string
  title: string
  stock: number
  source: string
  synthetic: boolean
  stockCheckedAt: string
}

export type PermittedOffer = {
  id: string
  label: string
  conditions: string
  kind: string
  depthPercent: number
  endsAt: string
}

export type BrandHistoryEvent = {
  id: string
  revision: number
  action: string
  at: string
}

export type BrandPageView =
  | { state: 'error'; owner: boolean; reason: string }
  | {
      state: 'ready'
      owner: boolean
      timezone: string
      /** null until the owner saves the Brand identity once. */
      brand: BrandVersion | null
      views: SectionView[]
      lastUpdated: string | null
      mismatches: Mismatch[]
      /** The editable sections need a database update (older database). */
      sectionsUnavailable: boolean
      products: CatalogProduct[]
      offers: PermittedOffer[]
      /** null when the history could not be read. */
      history: BrandHistoryEvent[] | null
      /**
       * The latest Brand book's version and when it was written; null when
       * none is written yet, `unreadable` when it could not be read.
       */
      book: { version: number; writtenAt: string } | 'unreadable' | null
      /** UI-BRAND-2: the Brand book's rewrite while it is not done. */
      rewrite: RewriteState | null
      /** BDI-001: what the Brand data checklist shows; null when unreadable. */
      coverage: CoverageInput | null
      /** BDI-002: the Example emails card; null when unreadable. */
      examples: ExamplesView | null
      /** BDI-002: the owner or an admin marks examples (as the command). */
      brandEditor: boolean
      /** BDI-003: the Design preferences card; null when unreadable. */
      design: DesignView | null
      /** BDI-004: the Brand guidelines card; null when unreadable. */
      guidelines: GuidelinesView | null
    }

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>

/** The newest Brand book, or null (none yet, or it could not be read). */
async function latestBook(db: Db, tenantId: string) {
  const { data, error } = await db
    .from('brand_books')
    .select('version,content,written_by,created_at')
    .eq('tenant_id', tenantId)
    .order('version', { ascending: false })
    .limit(1)
  if (error) return { error: true, row: null } as const
  return { error: false, row: (data?.[0] as BookRow | undefined) ?? null }
}

/**
 * Where the newest Brand book rewrite stands (UI-BRAND-2); null when it is
 * done, or when its job cannot be read (the page still shows the book).
 */
async function latestRewrite(db: Db, tenantId: string) {
  const { data, error } = await db
    .from('job_runs')
    .select('status,updated_at,lease_until')
    .eq('tenant_id', tenantId)
    .eq('kind', 'brand.write_book')
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) return null
  return rewriteState((data?.[0] as RewriteRow | undefined) ?? null)
}

const unavailable = (owner: boolean) =>
  ({
    state: 'error',
    owner,
    reason:
      'We could not read your brand just now. Your brand details are safe. Open this page again in a minute.'
  }) as const

/** The Brand page's data for the signed-in member. */
export async function brandPage(): Promise<BrandPageView> {
  const { context, data } = await campaignWorkspace()
  const owner = context.tenantRole === 'owner'
  const db = await createClient()
  if (!data || !db) return unavailable(owner)
  const t = context.tenantId
  const bookRead = latestBook(db, t)
  const [
    profile,
    events,
    book,
    rewrite,
    coverage,
    examples,
    design,
    guidelines
  ] = await Promise.all([
    brandProfileData(t, data.brand),
    db
      .from('brand_events')
      .select('id,revision,action,created_at')
      .eq('tenant_id', t)
      .order('created_at', { ascending: false })
      .limit(20),
    bookRead,
    latestRewrite(db, t),
    readCoverage(
      db,
      t,
      bookRead.then((b) => b.row?.content ?? null)
    ),
    readExamples(db, t),
    readDesign(db, t),
    readGuidelines(db, t)
  ])
  const rows = profile?.sections ?? []
  return {
    state: 'ready',
    owner,
    timezone: context.timezone,
    brand: data.brand
      ? {
          revision: data.brand.revision,
          approvedRevision: data.brand.approved_revision
        }
      : null,
    views: profileViews(data.brand, rows),
    lastUpdated: lastUpdated(rows),
    mismatches: profile?.mismatches ?? [],
    sectionsUnavailable: !profile || profile.unavailable,
    products: data.products.map((p) => ({
      id: p.id,
      title: p.title,
      stock: p.stock,
      source: p.source,
      synthetic: p.synthetic,
      stockCheckedAt: p.stock_observed_at
    })),
    offers: data.offers.map((o) => ({
      id: o.id,
      label: o.label,
      conditions: o.conditions,
      kind: o.kind,
      depthPercent: o.depth_percent,
      endsAt: o.ends_at
    })),
    history: events.error
      ? null
      : (events.data ?? []).map((e) => ({
          id: e.id,
          revision: e.revision,
          action: e.action,
          at: e.created_at
        })),
    book: book.error
      ? 'unreadable'
      : book.row
        ? { version: book.row.version, writtenAt: book.row.created_at }
        : null,
    rewrite,
    coverage: coverage && {
      ...coverage,
      examples: examples && {
        // Only the ones the writers read count as collected.
        likes: examples.examples.filter(
          (e) => e.verdict === 'like' && e.use === 'used'
        ).length,
        never: examples.examples.filter(
          (e) => e.verdict === 'never' && e.use === 'used'
        ).length
      },
      design,
      guidelines: guidelines && {
        files: guidelines.files.length,
        read:
          guidelines.reading?.state === 'read' &&
          guidelines.reading.files >= guidelines.files.length,
        waiting: guidelines.reading?.state === 'waiting'
      }
    },
    examples,
    design,
    guidelines,
    brandEditor: ['owner', 'admin'].includes(context.tenantRole)
  }
}

export type BrandBookPageView =
  | { state: 'error'; owner: boolean; reason: string }
  | {
      state: 'ready'
      owner: boolean
      timezone: string
      brand: BrandVersion | null
      /** null: no Brand book yet. */
      book: BrandBookView | null
      /** UI-BRAND-2: the Brand book's rewrite while it is not done. */
      rewrite: RewriteState | null
    }

/** The Brand book review page's data for the signed-in member. */
export async function brandBookPage(
  context: ClientRequestContext
): Promise<BrandBookPageView> {
  const owner = context.tenantRole === 'owner'
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return unavailable(owner)
  const [brand, book, corrections, rewrite] = await Promise.all([
    db
      .from('brand_profiles')
      .select('revision,approved_revision')
      .eq('tenant_id', context.tenantId)
      .maybeSingle(),
    latestBook(db, context.tenantId),
    // The owner's live corrections (UI-BRAND-2), read by the member's own
    // session (members read them; RLS keeps them to the workspace).
    listCorrections(db, context.tenantId).catch(() => null),
    latestRewrite(db, context.tenantId)
  ])
  if (brand.error || book.error || corrections === null)
    return {
      state: 'error',
      owner,
      reason:
        'We could not read your Brand book just now. Nothing was changed. Open this page again in a minute.'
    }
  return {
    state: 'ready',
    owner,
    timezone: context.timezone,
    brand: brand.data
      ? {
          revision: brand.data.revision,
          approvedRevision: brand.data.approved_revision
        }
      : null,
    book: brandBookView(book.row, corrections, { allParts: owner }),
    rewrite
  }
}
