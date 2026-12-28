import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { discountCap, type DiscountLimit } from './cap'

/**
 * The owner's offer limits (DSC-001): the max discount any email may offer
 * and the real discount codes. `DiscountCode` is the same shape copy QA and
 * assembly use (features/assembly/inputs.ts). Agents read these through an
 * `OfferSource`; the AI never makes up a code or a percent.
 */
export type DiscountCode = {
  code: string
  /** Whole percent off, 1 to 100. */
  percent: number
  /** ISO time the code stops working; null means it doesn't expire. */
  expiresAt: string | null
  /** The owner typed no end date: `expiresAt` is what Shopify says. */
  storeEnd?: true
}

/**
 * Why the brand's own Shopify store says a code cannot be used as the
 * owner typed it (SHOPIFY-ACCESS, the hourly check): no such code, ended or
 * used up, not a plain percent off, or another percent.
 */
export type StoreProblem = 'missing' | 'ended' | 'other' | 'percent'

export type Offers = {
  /**
   * null: the owner has not set one yet, so emails offer no discount.
   * Already capped by the margin floor (PLN-039), so agents use it as is.
   */
  maxDiscountPercent: number | null
  /**
   * Which owner setting sets `maxDiscountPercent` (PLN-039): their max
   * discount, or the margin floor when that allows less. null or absent
   * when there is no max discount (or the source does not know).
   */
  limitedBy?: DiscountLimit | null
  /** Active codes that still work at the time asked about, sorted by code. */
  codes: DiscountCode[]
}

export interface OfferSource {
  /** `at`: the moment the email sends (codes must still work then). */
  offers(tenantId: string, at?: string): Promise<Offers | null>
}

/** Everything the owner saved about offers, as Settings reads it. */
export type ManagedOffers = {
  maxDiscountPercent: number | null
  /** PLN-039: both set, or both null. */
  grossMarginPercent: number | null
  marginFloorPercent: number | null
  revision: number
  codes: ManagedCode[]
}

/** A code the owner manages in Settings. */
export type ManagedCode = DiscountCode & {
  id: string
  /** Its end date has passed; agents no longer use it. */
  ended: boolean
  /** When it starts working in Shopify, if that says so. */
  startsAt?: string | null
  /** Set when Shopify says agents cannot use it. */
  problem?: StoreProblem | null
  /** The percent it gives in Shopify, when that is another one. */
  storePercent?: number | null
}

/** Whether the store lets the code work at `at` (its end date apart). */
export const worksInStore = (
  code: Pick<ManagedCode, 'startsAt' | 'problem'>,
  at = Date.now()
) => !code.problem && !(code.startsAt && Date.parse(code.startsAt) > at)

/** Whether agents may use the code now. */
export const usableNow = (
  code: Pick<ManagedCode, 'ended' | 'startsAt' | 'problem'>
) => !code.ended && worksInStore(code)

type Row = Record<string, unknown>
type Query = PromiseLike<{ data: Row[] | null; error: unknown }>
type Untyped = {
  from(table: 'brand_offers' | 'discount_codes'): {
    select(columns: string): {
      eq(
        column: string,
        value: string
      ): Query & { eq(column: string, value: string): Query }
    }
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const time = (value: unknown) =>
  value ? new Date(String(value)).toISOString() : null

/** The columns `codeStanding` reads. */
export const standingColumns =
  'percent,expires_at,store_state,store_percent,store_starts_at,store_ends_at,store_checked_at'

/** How long Shopify's no to a code counts without a new check. */
const storeSaidMs = 2 * 86_400_000

/**
 * Whether a saved code still works: its end date, and what Shopify last
 * said about it when the store is connected. The store is asked every hour;
 * a no older than two days (checks switched off, a key refused and not
 * replaced) no longer keeps a code out. Its dates stay.
 */
export function codeStanding(
  row: Row,
  now = Date.now()
): Pick<
  ManagedCode,
  'expiresAt' | 'storeEnd' | 'ended' | 'startsAt' | 'problem' | 'storePercent'
> {
  // The earlier of the owner's end date and the store's.
  const expiresAt =
    [time(row.expires_at), time(row.store_ends_at)]
      .filter((t) => t !== null)
      .sort()[0] ?? null
  const startsAt = time(row.store_starts_at)
  const checked = time(row.store_checked_at)
  const old = checked !== null && now - Date.parse(checked) > storeSaidMs
  const gives =
    old || row.store_percent == null ? null : Number(row.store_percent)
  const state = old ? null : row.store_state
  const problem: StoreProblem | null =
    state === 'missing' || state === 'ended' || state === 'other'
      ? state
      : gives !== null && gives !== Number(row.percent)
        ? 'percent'
        : null
  return {
    expiresAt,
    ...(expiresAt && !row.expires_at ? { storeEnd: true } : {}),
    ended: expiresAt !== null && Date.parse(expiresAt) <= now,
    ...(startsAt && Date.parse(startsAt) > now ? { startsAt } : {}),
    ...(problem ? { problem } : {}),
    ...(problem === 'percent' ? { storePercent: gives } : {})
  }
}

function toCode(row: Row, now: number): ManagedCode | null {
  const percent = Number(row.percent)
  if (
    typeof row.id !== 'string' ||
    typeof row.code !== 'string' ||
    !Number.isInteger(percent) ||
    percent < 1 ||
    percent > 100
  )
    return null
  return {
    id: row.id,
    code: row.code,
    percent,
    ...codeStanding(row, now)
  }
}

/**
 * Reads offer limits with the caller's client: a signed-in member reads
 * their own workspace through RLS; the worker passes a service-role client.
 * Until the next `pnpm supabase:types`, the new tables are reached through
 * the narrow typed signature above.
 */
export class SupabaseOfferSource implements OfferSource {
  private readonly db: Untyped
  constructor(db: SupabaseClient<Database>) {
    this.db = db as unknown as Untyped
  }

  /** Everything Settings shows, or null when it cannot be read. */
  async managed(tenantId: string): Promise<ManagedOffers | null> {
    if (!uuid.test(tenantId)) return null
    const [offers, codes] = await Promise.all([
      this.db
        .from('brand_offers')
        .select(
          'max_discount_percent,gross_margin_percent,margin_floor_percent,revision'
        )
        .eq('tenant_id', tenantId),
      this.db
        .from('discount_codes')
        .select(`id,code,${standingColumns}`)
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
    ])
    if (offers.error || codes.error || !offers.data || !codes.data) return null
    const row = offers.data[0]
    return {
      maxDiscountPercent: row ? Number(row.max_discount_percent) : null,
      grossMarginPercent: wholeOrNull(row?.gross_margin_percent),
      marginFloorPercent: wholeOrNull(row?.margin_floor_percent),
      revision: row ? Number(row.revision) : 0,
      codes: codes.data
        .map((r) => toCode(r, Date.now()))
        .filter((c): c is ManagedCode => c !== null)
        .sort((a, b) => a.code.localeCompare(b.code))
    }
  }

  async offers(tenantId: string, at = new Date().toISOString()) {
    const managed = await this.managed(tenantId)
    return managed ? offersFrom(managed, at) : null
  }
}

const wholeOrNull = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) ? value : null

/**
 * What agents read from what the owner saved: the max discount capped by
 * the margin floor (PLN-039), and the codes that still work at `at`, in
 * the store too when it is connected.
 */
export function offersFrom(
  managed: Pick<ManagedOffers, 'maxDiscountPercent' | 'codes'> &
    Partial<Pick<ManagedOffers, 'grossMarginPercent' | 'marginFloorPercent'>>,
  at = new Date().toISOString()
): Offers {
  const when = Date.parse(at)
  return {
    ...discountCap(managed),
    codes: managed.codes
      .filter(
        (c) =>
          (c.expiresAt === null || Date.parse(c.expiresAt) > when) &&
          worksInStore(c, when)
      )
      .map(({ code, percent, expiresAt, storeEnd }) => ({
        code,
        percent,
        expiresAt,
        ...(storeEnd ? { storeEnd } : {})
      }))
  }
}
