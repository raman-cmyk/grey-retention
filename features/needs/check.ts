import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import type { Database, Json } from '@/lib/supabase/database.types'
import { readNeeds } from './read'
import type { Need, NeedKey } from './registry'

/**
 * ONB-201: one check of a workspace's needs, saved by `record_needs`, which
 * tells the owner once when something that was ready stops; and the daily
 * run over every active workspace. Reads saved records only.
 */
type Db = SupabaseClient<Database>

const coded = (code: string) => Object.assign(new Error(code), { code })
const codeOf = (error: unknown, fallback: string) =>
  String((error as { code?: unknown } | null)?.code ?? fallback)

type Words = Partial<Record<'needs_you' | 'stand_in', string>>
const words: Record<NeedKey, Words> = {
  klaviyo: {
    needs_you: 'Your Klaviyo key stopped working',
    stand_in: 'GROS chat lost its Klaviyo sign-in. Your key still works'
  },
  website: { needs_you: 'GROS no longer has your website' },
  offer_limit: { needs_you: 'Your biggest discount is no longer set' },
  product: {
    needs_you: 'GROS can’t find a product with a photo any more'
  },
  logo: { stand_in: 'Your logo is on a stand-in' },
  colors: { stand_in: 'Your brand colors are on a stand-in' },
  photos: { stand_in: 'Your clean product photos are on a stand-in' },
  voice: { stand_in: 'Your brand voice is on a stand-in' },
  customers: { stand_in: 'GROS no longer knows who your customers are' },
  angles: {
    needs_you: 'No approved angle is left. New ones wait for you',
    stand_in: 'No approved angle is left'
  },
  claims: { stand_in: 'No claim with proof is left' },
  rivals: { stand_in: 'You no longer follow a rival' },
  store_line: { needs_you: 'The GROS line is gone from your store' },
  stock: { stand_in: 'Klaviyo no longer shares your stock' },
  codes: { stand_in: 'No discount code works any more' },
  claude: { needs_you: 'Your Claude sign-in ended' }
}
/** The same need stopped in another way: told apart by its next step. */
const otherWords: Partial<Record<NeedKey, Record<string, string>>> = {
  klaviyo: { Connect: 'Klaviyo is no longer connected' },
  website: { 'Check it': 'Your website changed. Check it’s yours' },
  store_line: { 'Check it': 'GROS stopped hearing from your store' },
  claude: { Connect: 'Claude is no longer connected' }
}

/** One plain line for the notice when a need stops. Pure. */
export function breakWords(need: Need): string {
  if (need.state === 'ready') return `${need.label}: ready`
  if (need.state === 'checking') return `${need.label}: GROS is checking it`
  return (
    otherWords[need.key]?.[need.fix?.label ?? ''] ??
    words[need.key][need.state] ??
    `${need.label}: stopped working`
  )
}

export type NeedCheck = {
  needs: Need[]
  /** The needs the owner was told about now. */
  told: string[]
}

/**
 * Checks one workspace with the service client and saves the result. A need
 * that could not be read is left out, so it keeps its last state. Throws
 * when nothing could be read or the result was not saved; the workspace is
 * then not marked checked and the next run takes it again.
 */
export async function checkNeeds(
  service: Db,
  tenantId: string,
  options: { now?: number } = {}
): Promise<NeedCheck> {
  // Read before the facts: a check saved meanwhile is newer than this one.
  const last = await untyped(service)
    .from('brand_need_checks')
    .select('checked_at')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (last.error) throw coded(last.error.code ?? 'checks_unread')
  const needs = await readNeeds(service, tenantId, {
    service,
    now: options.now
  })
  const read = needs.filter((need) => !need.unread)
  if (!read.length) throw coded('needs_unread')
  const results: Json = read.map((need) => ({
    need: need.key,
    state: need.state,
    words: breakWords(need)
  }))
  const { data, error } = await untyped(service).rpc('record_needs', {
    t: tenantId,
    results,
    seen: last.data?.checked_at ?? null
  })
  if (error) throw coded(error.code ?? 'record_failed')
  return { needs, told: Array.isArray(data) ? data.map(String) : [] }
}

/** Workspaces claimed and checked side by side. */
export const needsBatch = 3
/** One workspace's check at most, so a slow one never holds up the rest. */
export const needsCheckMs = 12_000

export type NeedsRun = {
  checked: number
  failed: number
  /** Breaks told to owners. */
  told: number
  /** Needs that could not be read (they keep their last state). */
  unread: number
}

async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(coded('needs_timeout')), ms)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Checks the workspaces that are due (once a day each) until none is left
 * or no whole check fits before `deadline`. One workspace that fails is
 * logged and counted, and never stops the others. Answers with counts only.
 */
export async function runDailyNeeds(
  service: Db,
  options: { deadline: number; now?: () => number }
): Promise<NeedsRun> {
  const now = options.now ?? Date.now
  const run: NeedsRun = { checked: 0, failed: 0, told: 0, unread: 0 }
  while (now() + needsCheckMs <= options.deadline) {
    const claimed = await untyped(service).rpc('claim_need_checks', {
      max_rows: needsBatch
    })
    if (claimed.error) throw coded(claimed.error.code ?? 'claim_failed')
    const tenants = Array.isArray(claimed.data)
      ? claimed.data.filter((id): id is string => typeof id === 'string')
      : []
    await Promise.all(
      tenants.map(async (tenantId) => {
        try {
          const { needs, told } = await within(
            checkNeeds(service, tenantId, { now: now() }),
            needsCheckMs
          )
          run.checked++
          run.told += told.length
          run.unread += needs.filter((need) => need.unread).length
        } catch (error) {
          run.failed++
          logger.warn('needs.check_failed', {
            tenantId,
            code: codeOf(error, 'check_failed')
          })
        }
      })
    )
    if (tenants.length < needsBatch) break
  }
  return run
}
