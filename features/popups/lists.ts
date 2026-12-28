import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { klaviyoMode, revisionOk } from '@/features/connections/live-klaviyo'
import { getServerEnvironment } from '@/lib/env/server'
import { klaviyoData } from '@/features/klaviyo-data/reader'
import { logger } from '@/lib/logger'
import {
  KlaviyoError,
  klaviyoClient,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { readPages } from '@/lib/providers/klaviyo/catalog'
import type { Database } from '@/lib/supabase/database.types'
import type { PopupList } from './content'

/**
 * POP-001: the Klaviyo lists an owner can pick for a popup's sign-ups.
 * Sample lists while Klaviyo is in sample mode; with the owner's switch on
 * (`KLAVIYO_MODE=live`) the workspace's real lists, read with its own stored key by
 * one GET (the write lock lets reads through; nothing is written). Any
 * failure comes back as plain words, never a throw: the editor then asks
 * the owner to type the list ID instead.
 */

export type Db = SupabaseClient<Database>
export type ListsRead = {
  lists: PopupList[]
  /** The lists are GROS's sample lists, not the owner's account. */
  sample: boolean
  /** Why the real lists could not be read, in the owner's words. */
  error?: string
  /** The account has more lists than the ones read here. */
  more?: true
}

/**
 * Popups work with the real store: the owner's switch `KLAVIYO_MODE=live`, or
 * real adapters. The switch alone is enough, as everywhere Klaviyo is read:
 * `ADAPTER_MODE` stays `fake` in production for the sample workspace jobs.
 */
export const popupsAreLive = (env: NodeJS.ProcessEnv = process.env) =>
  klaviyoMode(env) === 'live' || getServerEnvironment().ADAPTER_MODE === 'real'

/** The workspace has no live key: a sample connection, or none. */
const notConnectedLive = 'Klaviyo is not connected live.'

/** One page of lists with their names and opt-in setting; Klaviyo gives 10 at most. */
export const popupListsPath =
  '/api/lists?fields[list]=name,opt_in_process&page[size]=10'
/** The lists shown to choose from: this many pages, while the time allows. */
const listPages = 20
/** After this no next page is asked for: the page is waiting. */
const listsTotalMs = 6_000

/** One list by its id: an answer without it means the account has it not. */
export const listByIdPath = (id: string) => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id))
    throw new KlaviyoError('rejected', { endpoint: '/api/lists' })
  return `/api/lists?${new URLSearchParams({
    'fields[list]': 'name,opt_in_process',
    filter: `equals(id,"${id}")`
  })}`
}

/** One GET at most this long: the editor page should not wait on Klaviyo. */
const listsCallMs = 8_000

const listRecord = z.object({
  type: z.literal('list'),
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  attributes: z.object({
    name: z.string().trim().min(1).max(300),
    opt_in_process: z.string().nullish()
  })
})
const listsAnswer = z.object({ data: z.array(z.unknown()) })

function optInOf(value: string | null | undefined): PopupList['optIn'] {
  if (value === 'single_opt_in') return 'single'
  if (value === 'double_opt_in') return 'double'
  return 'unknown'
}

/** Klaviyo's lists as the editor shows them; records of an unknown shape are skipped. */
export function parseLists(body: unknown): PopupList[] {
  const parsed = listsAnswer.safeParse(body)
  if (!parsed.success)
    throw new KlaviyoError('invalid_response', { endpoint: '/api/lists' })
  return parsed.data.data.flatMap((raw) => {
    const l = listRecord.safeParse(raw)
    return l.success
      ? [
          {
            id: l.data.id,
            name: l.data.attributes.name.slice(0, 120),
            optIn: optInOf(l.data.attributes.opt_in_process)
          }
        ]
      : []
  })
}

/** A Klaviyo failure in the owner's words (never the key, never a status code). */
export function listsErrorWords(error: unknown): string {
  if (!(error instanceof KlaviyoError)) return 'Klaviyo did not answer.'
  switch (error.kind) {
    case 'bad_key':
      return 'Your Klaviyo key no longer works. Connect Klaviyo again.'
    case 'missing_scope':
      return 'Your Klaviyo key cannot read lists. Give it the Lists read permission in Klaviyo.'
    case 'rate_limited':
      return 'Klaviyo asked GROS to wait. Try again in a minute.'
    case 'unavailable':
      return 'Klaviyo did not answer.'
    default:
      return 'Klaviyo answered in a way GROS does not understand.'
  }
}

/**
 * The account's lists through an existing client: `lists:read`, page by page.
 * `keep`: the list chosen before. When not every page was read, it is looked
 * up by its id, so "not in these lists" always means it is gone.
 */
export async function readKlaviyoLists(
  client: KlaviyoClient,
  keep?: string | null
): Promise<ListsRead> {
  try {
    const until = Date.now() + listsTotalMs
    const read = await readPages(
      client,
      popupListsPath,
      'lists:read',
      listPages,
      () => Date.now() < until,
      (body) => ({ records: parseLists(body), skipped: 0 })
    )
    let kept: PopupList[] = []
    if (!read.complete && keep && !read.records.some((l) => l.id === keep)) {
      const body = await client.get(listByIdPath(keep), 'lists:read')
      kept = parseLists(body).filter((l) => l.id === keep)
      // Something came back that GROS cannot read: not the same as gone.
      if (!kept.length && (body as { data: unknown[] }).data.length)
        throw new KlaviyoError('invalid_response', { endpoint: '/api/lists' })
    }
    return {
      lists: [...kept, ...read.records],
      sample: false,
      ...(read.complete ? {} : { more: true as const })
    }
  } catch (error) {
    const e = error instanceof KlaviyoError ? error : null
    logger.warn('popups.lists_unavailable', {
      kind: e?.kind ?? 'unknown',
      status: e?.details.status ?? 0
    })
    return { lists: [], sample: false, error: listsErrorWords(error) }
  }
}

/**
 * The workspace's live client, the way the results reader gets one: only
 * while the owner's switch `KLAVIYO_MODE=live` is on and the workspace is
 * connected live with a stored key. Otherwise the reason, in plain words.
 *
 * The stored key is readable only by the server's own role
 * (`klaviyo_api_key`), so it is read with the service client. Before that,
 * a `member` caller (the default) must be signed in as an active member of
 * this workspace, checked here with the caller's own client; only the
 * scheduled workers and the storefront sign-up say `worker`.
 */
export async function liveKlaviyoClient(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = listsCallMs,
  access: 'member' | 'worker' = 'member'
): Promise<{ client: KlaviyoClient } | { error: string }> {
  if (klaviyoMode(env) !== 'live' || !revisionOk(env))
    return { error: 'Klaviyo is not switched on for live reading.' }
  if (access === 'member') {
    const who = await db.auth?.getUser?.().catch(() => null)
    const uid = who?.data?.user?.id
    if (!uid) return { error: 'Please sign in again.' }
    const member = await db
      .from('tenant_memberships')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('profile_id', uid)
      .eq('status', 'active')
      .maybeSingle()
    if (member.error || !member.data)
      return { error: 'You are not a member of this workspace.' }
  }
  const connection = await db
    .from('workspace_connections')
    .select('mode,status')
    .eq('tenant_id', tenantId)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  if (connection.error) return { error: 'Your connections could not be read.' }
  if (
    connection.data?.status !== 'connected' ||
    connection.data.mode !== 'live'
  )
    return { error: notConnectedLive }
  const key = await (createServiceClient() ?? db).rpc('klaviyo_api_key', {
    t: tenantId
  })
  if (key.error) return { error: 'Your Klaviyo key could not be read.' }
  if (!key.data) return { error: 'No Klaviyo key is stored.' }
  return {
    client: klaviyoClient(key.data, { maxWaits: 0, timeoutMs })
  }
}

/** The lists an owner can pick: sample ones in sample mode, else the real ones. */
export async function readLists(
  db: Db,
  tenantId: string,
  timezone: string,
  env: NodeJS.ProcessEnv = process.env,
  keep?: string | null
): Promise<ListsRead> {
  try {
    // The same client the other popup checks use, so they never disagree.
    if (klaviyoMode(env) === 'live') {
      const live = await liveKlaviyoClient(db, tenantId, env)
      if ('client' in live) return await readKlaviyoLists(live.client, keep)
      if (live.error !== notConnectedLive)
        return { lists: [], sample: false, error: live.error }
    }
    const data = await klaviyoData(tenantId, timezone, Date.now())
    if (data.state === 'sample')
      return {
        sample: true,
        lists: data.snapshot.lists.map((l) => ({
          id: l.id,
          name: l.name,
          optIn:
            l.optIn === 'double'
              ? 'double'
              : l.optIn === 'single'
                ? 'single'
                : 'unknown'
        }))
      }
    if (data.state === 'not_connected')
      return { lists: [], sample: false, error: 'Klaviyo is not connected.' }
    const live = await liveKlaviyoClient(db, tenantId, env)
    if ('error' in live) return { lists: [], sample: false, error: live.error }
    return await readKlaviyoLists(live.client, keep)
  } catch {
    return {
      lists: [],
      sample: false,
      error: 'Your Klaviyo lists could not be read.'
    }
  }
}
