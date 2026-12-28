import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readPages } from '@/lib/db/read-pages'
import { createClient } from '@/lib/supabase/server'
import { listCorrections } from '@/features/onboarding/brand-book-corrections'
import { brandBookView, type BookRow, type BrandBookView } from './book-view'
import {
  rewriteState,
  type RewriteRow,
  type RewriteState
} from './rewrite-view'
import { brandProfileData } from './data'
import { readFreshness, type Freshness } from './freshness'
import type { Known } from './known'
import { readKnown } from './known-read'
import { getServerEnvironment } from '@/lib/env/server'
import { brandProfileWriter } from './writer'
import type { Mismatch } from './mismatch'
import { lastUpdated, profileViews, type SectionView } from './view'
import { isNonProduct } from '@/features/onboarding/catalog/non-product'

/**
 * What the Brand page (UI-BRAND, `/brand` since UI-BRAND-2) shows. Since
 * UI-BRAND-4 it is everything GROS has saved about the brand (`known`:
 * logo, colors, fonts, the Klaviyo catalog with units sold, every picture,
 * the findings in words, the discount codes), the profile's six sections,
 * the offers and the brand's history. Every read is the member's own
 * session (row level security); the page's buttons call the existing
 * server actions, which check the owner again.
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
      /** UI-BRAND-4: everything saved about the brand. */
      known: Known
      /**
       * BRAND-FRESH-001: when each source was last read and the newest
       * change; null when it could not be read.
       */
      freshness: Freshness | null
      /**
       * UI-BRAND-6: the Brand book's lines the owner corrects right on
       * Brand; null when there is none yet or it could not be read.
       */
      book: BrandBookView | null
      rewrite: RewriteState | null
      /** The writer behind Redo with AI is switched on. */
      canRedo: boolean
      /** The brand's name and website as saved; empty until saved. */
      name: string
      domain: string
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

/** The newest book with the owner's corrections, and its rewrite. */
async function editableBook(db: Db, tenantId: string, owner: boolean) {
  const [book, corrections, rewrite] = await Promise.all([
    latestBook(db, tenantId),
    listCorrections(db, tenantId),
    latestRewrite(db, tenantId)
  ])
  return {
    view: brandBookView(book.row, corrections, { allParts: owner }),
    rewrite
  }
}

/** The Brand page's data for the signed-in member. */
export async function brandPage(): Promise<BrandPageView> {
  const context = await requireRequestContext('client')
  const owner = context.tenantRole === 'owner'
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return unavailable(owner)
  const t = context.tenantId
  // Brand needs no campaign or audience history. Fetch only the columns its
  // controls display; pagination still preserves the entire saved catalogue.
  const brandRead = Promise.resolve(
    db
      .from('brand_profiles')
      .select(
        'brand_name,domain,positioning,voice,prohibitions,revision,approved_revision'
      )
      .eq('tenant_id', t)
      .maybeSingle()
  )
  const [brand, products, offers, profile, events, known, freshness, book] =
    await Promise.all([
      brandRead,
      readPages((from, to) =>
        db
          .from('products')
          .select('id,title,stock,source,synthetic,stock_observed_at')
          .eq('tenant_id', t)
          .order('title')
          .order('id')
          .range(from, to)
      ),
      readPages((from, to) =>
        db
          .from('offers')
          .select('id,label,conditions,kind,depth_percent,ends_at')
          .eq('tenant_id', t)
          .order('label')
          .order('id')
          .range(from, to)
      ),
      brandRead.then((read) =>
        read.error ? null : brandProfileData(t, read.data)
      ),
      db
        .from('brand_events')
        .select('id,revision,action,created_at')
        .eq('tenant_id', t)
        .order('created_at', { ascending: false })
        .limit(20),
      readKnown(db, t),
      readFreshness(db, t).catch(() => null),
      editableBook(db, t, owner).catch(() => null)
    ])
  if (brand.error || products.error || offers.error) return unavailable(owner)
  const identity = brand.data
  const rows = profile?.sections ?? []
  return {
    state: 'ready',
    owner,
    timezone: context.timezone,
    brand: identity
      ? {
          revision: identity.revision,
          approvedRevision: identity.approved_revision
        }
      : null,
    views: profileViews(identity, rows),
    lastUpdated: lastUpdated(rows),
    mismatches: profile?.mismatches ?? [],
    sectionsUnavailable: !profile || profile.unavailable,
    // Shown as what the brand sells: never an add-on (ONB-202).
    products: (products.data ?? [])
      .filter((p) => !isNonProduct(p))
      .map((p) => ({
        id: p.id,
        title: p.title,
        stock: p.stock,
        source: p.source,
        synthetic: p.synthetic,
        stockCheckedAt: p.stock_observed_at
      })),
    offers: (offers.data ?? []).map((o) => ({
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
    known,
    freshness,
    book: book?.view ?? null,
    rewrite: book?.rewrite ?? null,
    canRedo:
      brandProfileWriter(getServerEnvironment().AI_DEFAULT_PROVIDER) !== null,
    name: identity?.brand_name ?? '',
    domain: identity?.domain ?? ''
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
