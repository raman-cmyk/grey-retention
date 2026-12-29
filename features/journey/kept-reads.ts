import 'server-only'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
import type { Json } from '@/lib/supabase/database.types'
import { keptReadsDb } from './kept-reads-db'

/**
 * FLOW-SPEED-001: the last read of a store's flows, kept in the database.
 * The memory of one server is gone when the next one answers, so every new
 * server made the owner wait for all of Klaviyo again. Only called after the
 * member and the connection were checked. Nothing here fails a page: without
 * the database a read is made as before.
 *
 * Raise `shape` when what is kept changes (JourneyParts, FlowDefinition,
 * flow totals, KlaviyoPopups): an older copy is then not used. Totals from
 * before FLOW-123 lack `messages`; read.ts knows that and reads them again.
 */
const shape = 1
/** A new read that never ended may be started again after this long. */
const claimMs = 2 * 60_000

type Marked = { $map: [unknown, unknown][] } | { $set: unknown[] }
const isMarked = (v: unknown, key: '$map' | '$set'): v is Marked =>
  !!v &&
  typeof v === 'object' &&
  Object.keys(v).length === 1 &&
  Array.isArray((v as Record<string, unknown>)[key])

/** JSON has no Map or Set; a flow's steps are a Map. */
export const pack = (value: unknown): Json =>
  JSON.parse(
    JSON.stringify({ value }, (_key, v: unknown) =>
      v instanceof Map
        ? { $map: [...v] }
        : v instanceof Set
          ? { $set: [...v] }
          : v
    )
  ) as Json
export const unpack = (kept: Json): unknown =>
  (
    JSON.parse(JSON.stringify(kept), (_key, v: unknown) =>
      isMarked(v, '$map')
        ? new Map((v as { $map: [unknown, unknown][] }).$map)
        : isMarked(v, '$set')
          ? new Set((v as { $set: unknown[] }).$set)
          : v
    ) as { value: unknown }
  ).value

const sourceOf = (store: string) => `${shape}:${store}`

/** One question to the database; a failure is logged and is null. */
async function ask<T>(
  what: string,
  run: () => PromiseLike<{ data: T; error: { code?: string } | null }>
): Promise<T | null> {
  try {
    const { data, error } = await run()
    if (!error) return data
    logger.warn('journey.kept_read_failed', { what, code: error.code })
  } catch {
    logger.warn('journey.kept_read_failed', { what, code: 'thrown' })
  }
  return null
}

export type Kept<T> = { value: T; at: number }

export async function keptRead<T>(
  tenantId: string,
  store: string,
  name: string
): Promise<Kept<T> | null> {
  const db = keptReadsDb(createServiceClient())
  if (!db) return null
  const row = await ask('get', () =>
    db
      .from('journey_reads')
      .select('value,read_at')
      .eq('tenant_id', tenantId)
      .eq('name', name)
      .eq('source', sourceOf(store))
      .maybeSingle()
  )
  return row?.value
    ? { value: unpack(row.value) as T, at: Date.parse(row.read_at) }
    : null
}

/**
 * Whether this view may read the copy of `at` again: not when another view
 * is doing it or already kept a newer read.
 */
export async function claimRead(
  tenantId: string,
  store: string,
  name: string,
  at: number
): Promise<boolean> {
  const db = keptReadsDb(createServiceClient())
  if (!db) return false
  const now = Date.now()
  const since = new Date(now).toISOString()
  const rows = await ask('claim', () =>
    db
      .from('journey_reads')
      .update({ reading_since: since })
      .eq('tenant_id', tenantId)
      .eq('name', name)
      .eq('source', sourceOf(store))
      .lte('read_at', new Date(at).toISOString())
      .or(
        `reading_since.is.null,reading_since.lt.${new Date(now - claimMs).toISOString()}`
      )
      .select('reading_since')
  )
  return !!rows?.length
}

/**
 * Keeps a read, or says why not: `older` when a later read or a change of
 * the flows is known, `partial` when it has holes and the kept one is whole.
 * The database decides, as another server may have written meanwhile.
 * `begun`: when the oldest part of it was asked for. Null: it could not say.
 */
export async function keepRead(
  tenantId: string,
  store: string,
  name: string,
  read: { value: unknown; whole: boolean; begun: number }
): Promise<string | null> {
  const db = keptReadsDb(createServiceClient())
  if (!db) return null
  return ask('keep', () =>
    db.rpc('keep_journey_read', {
      t: tenantId,
      read_name: name,
      read_source: sourceOf(store),
      read_value: pack(read.value),
      is_whole: read.whole,
      begun: new Date(read.begun).toISOString()
    })
  )
}

/** Also a read that is under way, on any server, is then not kept. */
export async function forgetRead(tenantId: string, name: string) {
  const db = keptReadsDb(createServiceClient())
  if (!db) return
  await ask('forget', () =>
    db.rpc('forget_journey_read', { t: tenantId, read_name: name })
  )
}
