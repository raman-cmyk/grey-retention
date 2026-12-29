import 'server-only'
import { logger } from '@/lib/logger'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import { readMessageBodies } from '@/lib/providers/klaviyo/history'
import type { Message } from '../sequence'
import { liveChanges, type LiveChange } from './draft'
import { pushItems, type PushItem, type PushPorts } from './push'

/** FLOW-EDIT-001: the draft and the pushes of a live flow in the database. */
type Answer = Promise<{
  data: unknown
  error: { code?: string; details?: string | null } | null
}>
type Query = PromiseLike<Awaited<Answer>> & {
  eq(column: string, value: string): Query
  neq(column: string, value: string): Query
  order(column: string, how: { ascending: boolean }): Query
  limit(n: number): Query
  maybeSingle(): Answer
}
/** These tables are not in the generated types of every branch yet. */
type Db = {
  from(table: string): { select(columns: string): Query }
  rpc(name: string, args: Record<string, unknown>): Answer
}
const plain = (db: unknown) => db as Db

export type LiveDraft = { version: number; changes: LiveChange[] }
export type LivePush = {
  id: string
  kind: 'push' | 'restore'
  state: 'pushing' | 'done' | 'partly' | 'refused'
  items: PushItem[]
  note: string
  restores: string | null
  at: string
}

/** Null: it could not be read, which is not the same as no draft. */
export async function readDraft(
  db: unknown,
  tenantId: string,
  flowId: string
): Promise<LiveDraft | null> {
  const { data, error } = await plain(db)
    .from('live_flow_drafts')
    .select('version,changes')
    .eq('tenant_id', tenantId)
    .eq('klaviyo_flow', flowId)
    .maybeSingle()
  if (error) return null
  if (!data) return { version: 0, changes: [] }
  const row = data as { version: number; changes: unknown }
  const changes = liveChanges.safeParse(row.changes)
  return changes.success
    ? { version: row.version, changes: changes.data }
    : null
}

/** The server stopped before the push ended; the database agrees. */
const stoppedMs = 3 * 60_000
export type Pushes = {
  /** The last one that changed anything, or is under way. */
  last: LivePush | null
  /** What can still be put back: the newest push that is not yet back. */
  back: { push: LivePush; items: PushItem[] } | null
}
export function pushesOf(all: LivePush[]): Pushes {
  const back = all
    .filter((p) => p.kind === 'push' && p.state !== 'pushing')
    .map((push) => {
      const there = new Set(
        all
          .filter((r) => r.restores === push.id)
          .flatMap((r) =>
            r.items.flatMap((i) => (i.state === 'done' ? [i.step] : []))
          )
      )
      return {
        push,
        items: push.items.filter(
          (i) =>
            (i.state === 'done' || i.state === 'asked') && !there.has(i.step)
        )
      }
    })
    .find((p) => p.items.length)
  return { last: all[0] ?? null, back: back ?? null }
}

export async function readPushes(
  db: unknown,
  tenantId: string,
  flowId: string
): Promise<Pushes> {
  const { data, error } = await plain(db)
    .from('live_flow_pushes')
    .select('id,kind,state,items,note,restores,created_at,finished_at')
    .eq('tenant_id', tenantId)
    .eq('klaviyo_flow', flowId)
    .neq('state', 'refused')
    .order('seq', { ascending: false })
    .limit(20)
  if (error || !Array.isArray(data)) return { last: null, back: null }
  return pushesOf(
    (
      data as (Omit<LivePush, 'at' | 'items'> & {
        items: unknown
        created_at: string
        finished_at: string | null
      })[]
    ).flatMap((row) => {
      const items = pushItems.safeParse(row.items)
      if (!items.success) return []
      const stopped =
        row.state === 'pushing' &&
        Date.now() - Date.parse(row.created_at) > stoppedMs
      // It stopped before it asked Klaviyo for anything.
      if (stopped && !items.data.length) return []
      return [
        {
          id: row.id,
          kind: row.kind,
          state: stopped ? ('partly' as const) : row.state,
          items: items.data,
          note: row.note,
          restores: row.restores,
          at: row.finished_at ?? row.created_at
        }
      ]
    })
  )
}

export type Refused = 'pushing' | 'moved' | 'failed'
const why = (error: { details?: string | null }): Refused =>
  error.details === 'pushing' || error.details === 'moved'
    ? error.details
    : 'failed'

export async function saveDraft(
  db: unknown,
  tenantId: string,
  flowId: string,
  seen: number,
  changes: LiveChange[]
): Promise<Refused | null> {
  const { error } = await plain(db).rpc('save_live_flow_draft', {
    t: tenantId,
    flow: flowId,
    seen,
    changes: liveChanges.parse(changes)
  })
  return error ? why(error) : null
}

export async function beginPush(
  db: unknown,
  tenantId: string,
  flowId: string,
  seen: number,
  restores: string | null
): Promise<{ id: string } | { refused: Refused }> {
  const { data, error } = await plain(db).rpc('begin_live_flow_push', {
    t: tenantId,
    flow: flowId,
    seen,
    restores
  })
  return error || typeof data !== 'string'
    ? { refused: error ? why(error) : 'failed' }
    : { id: data }
}

export const pushPorts = (
  service: unknown,
  tenantId: string,
  push: string,
  actor: string
): PushPorts => ({
  async record(state, items, left, note) {
    const { data, error } = await plain(service).rpc('record_live_flow_push', {
      t: tenantId,
      push,
      actor,
      state,
      items,
      left_over: left,
      note
    })
    if (error)
      logger.warn('journey.live_push_record_failed', {
        push,
        code: error.code ?? 'unknown'
      })
    return !error && data === true
  }
})

export type RawEmail =
  | { html: string; dragAndDrop: boolean }
  /** `html`: it can be shown, not changed. */
  | { missing: string; html?: string }

/** An email's own design as Klaviyo keeps it, never to be shown as it is. */
export async function rawEmail(
  client: KlaviyoClient,
  message: Message
): Promise<RawEmail> {
  try {
    const read = await readMessageBodies(
      client,
      [{ id: message.id, templateId: message.templateId, channel: 'email' }],
      () => true
    )
    const body = read.records[0]
    if (!body)
      return {
        missing: read.scopeMissing
          ? 'Your Klaviyo key cannot read templates. Give it read access to Templates in Klaviyo.'
          : 'Klaviyo did not give us this design.'
      }
    if (!body.html.trim())
      return { missing: 'This email is plain text, so it has no design.' }
    return body.truncated
      ? {
          missing: 'This email is too long to change its design here.',
          html: body.html
        }
      : {
          html: body.html,
          dragAndDrop:
            body.editor === 'drag_and_drop' || body.editor === 'hybrid'
        }
  } catch {
    return { missing: 'Klaviyo did not give us this design. Try again soon.' }
  }
}
