import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { untyped } from '@/features/popups/data'
import { liveKlaviyoClient } from '@/features/popups/lists'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { readPages } from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  readFlowDefinition,
  readMetricNames
} from '@/lib/providers/klaviyo/flow-definitions'
import {
  flowsStartedByPath,
  journeyFlowNowPath,
  onlyWhoAgreed
} from '@/lib/providers/klaviyo/journey-flow'
import {
  flowsTriggeredPath,
  triggeredFlowsOf
} from '@/lib/providers/klaviyo/popup-setup'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { journeySaveOn, type BuiltFlow } from './built'
import { inTheWay, patiently } from './same-place'
import { ordersOf, signalOf } from './map'
import { needsOrders, ordersFor, recipes } from './recipes'
import { scopeWords } from './save'

/**
 * FLOW-104: the owner's Turn on and Turn off for a flow GROS saved in the
 * store's own Klaviyo. Only that flow, by the id GROS recorded when it
 * made it; never an id from the page.
 *
 * Turn on first reads which flows the same event starts: when another one
 * is already on, GROS stops, so nobody gets two emails for one thing. After
 * the change GROS reads the status back and says "on" or "off" only when
 * Klaviyo does.
 *
 * It runs inside the owner's click. Nothing here retries a write: a change
 * Klaviyo did not confirm is told as that, and the next click reads first.
 * What GROS asked is recorded before it asks, so an unconfirmed change is
 * never without a trace.
 */

/** How long one Klaviyo call of a click may take (the client's timeout). */
export const sendingCallMs = 15_000
/**
 * The reads before a change, and the change itself, end within this. The
 * read-back after a change has its own call on top, so the whole click
 * stays under the page's 60 seconds.
 */
export const sendingBudgetMs = 34_000
/** No Klaviyo call is started with less time left than it may take. */
const callMs = sendingCallMs + 1_000
const flowPages = 5

/** A flow as Klaviyo has it now. */
export type FlowNow = {
  status: 'live' | 'manual' | 'draft' | 'other'
  archived: boolean
}

const flowNow = z.object({
  data: z.object({
    type: z.literal('flow'),
    id: z.string(),
    attributes: z.object({
      status: z.string().nullish(),
      archived: z.boolean().nullish()
    })
  })
})

const kindOf = (error: unknown) =>
  error instanceof KlaviyoError ? error.kind : null
const notThere = (error: unknown) =>
  error instanceof KlaviyoError &&
  error.kind === 'rejected' &&
  error.details.status === 404

/**
 * Reads one flow's status in Klaviyo. `gone`: Klaviyo says it has no such
 * flow. Throws on anything else it cannot read.
 */
export async function readFlowNow(
  client: KlaviyoClient,
  flowId: string
): Promise<FlowNow | 'gone'> {
  let body: unknown
  try {
    body = await client.get(journeyFlowNowPath(flowId), 'flows:read')
  } catch (error) {
    if (notThere(error)) return 'gone'
    throw error
  }
  const read = flowNow.safeParse(body)
  if (!read.success || read.data.data.id !== flowId)
    throw new KlaviyoError('invalid_response', { endpoint: '/api/flows' })
  const status = String(read.data.data.attributes.status ?? '').toLowerCase()
  return {
    status:
      status === 'live' || status === 'manual' || status === 'draft'
        ? status
        : 'other',
    archived: read.data.data.attributes.archived === true
  }
}

/** For a page: the flow's status now, or null when Klaviyo cannot say. */
export async function flowNowQuietly(client: KlaviyoClient, flowId: string) {
  try {
    return await readFlowNow(client, flowId)
  } catch (error) {
    logger.warn('journey.flow_status_not_read', {
      kind: kindOf(error) ?? 'unknown'
    })
    return null
  }
}

/** A Klaviyo failure in the owner's words. Nothing was changed. */
export function sendingFailureWords(error: unknown): string {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return 'Klaviyo changes are switched off for this account, so GROS cannot turn this flow on or off. Do it in Klaviyo.'
    case 'bad_key':
      return 'Your Klaviyo key no longer works. Connect Klaviyo again.'
    case 'missing_scope':
      return `Your Klaviyo key is not allowed to do this. ${scopeWords(e.details.scope)}GROS needs read and write permission for Flows, and read permission for Metrics. A flow that starts from a list also needs read permission for Lists.`
    case 'rate_limited':
    case 'unavailable':
      return 'Klaviyo is busy and did not answer. Nothing was changed. Try again in a minute.'
    case 'rejected':
      return 'Klaviyo said no. Nothing was changed. Open the flow in Klaviyo to see what it needs.'
    default:
      return 'GROS could not read Klaviyo’s answer. Nothing was changed. Try again in a minute.'
  }
}
/**
 * Klaviyo's no before it looked at the change (the lock, the key, a
 * permission, too many requests): the change was not made.
 */
const sureNo = new Set([
  'missing_scope',
  'bad_key',
  'write_locked',
  'rate_limited'
])

/** The record of one flow's sending; the database in production. */
export type SendingPorts = {
  /**
   * Records, before Klaviyo is asked, what it is about to be asked; null
   * takes that back after Klaviyo's clear no. False: not recorded.
   */
  ask(asked: 'live' | 'off' | null, klaviyoFlow: string): Promise<boolean>
  /** Records what Klaviyo confirmed. */
  mark(sending: 'live' | 'off' | 'gone', klaviyoFlow: string): Promise<boolean>
}

export type SendingResult =
  /** Klaviyo confirmed it. `changed` is false when it already was so. */
  | { state: 'live' | 'off'; changed: boolean }
  /** Klaviyo no longer has the flow. */
  | { state: 'gone' }
  /** Nothing was changed. */
  | { state: 'refused'; note: string }
  /** Klaviyo was asked and has not confirmed. */
  | { state: 'unsure'; note: string }

class Stop extends Error {
  constructor(readonly note: string) {
    super(note)
  }
}

export async function setFlowSending(input: {
  flow: BuiltFlow
  want: 'live' | 'off'
  client: KlaviyoClient
  ports: SendingPorts
  now?: () => number
  budgetMs?: number
}): Promise<SendingResult> {
  const { flow, want, client, ports } = input
  const now = input.now ?? Date.now
  const recipe = recipes[flow.kind]
  const refused = (note: string): SendingResult => ({ state: 'refused', note })
  const id = flow.save?.state === 'saved' ? flow.save.klaviyoFlow : null
  if (!id) return refused('Save this flow in Klaviyo first.')
  const set = client.setJourneyFlowStatus?.bind(client)
  if (!set) return refused('Klaviyo is not connected live.')
  // Locked: nothing of the store is read for a change that cannot be made.
  if (!klaviyoWritesUnlocked())
    return refused(
      sendingFailureWords(
        new KlaviyoError('write_locked', { endpoint: '/api/flows' })
      )
    )
  const target = want === 'live' ? 'live' : 'draft'
  const until = now() + (input.budgetMs ?? sendingBudgetMs)
  // A next page is asked for only while a whole call still fits.
  const more = () => until - now() >= callMs
  const fits = () => {
    if (until - now() < callMs)
      throw new Stop(
        'Klaviyo is taking a while. Nothing was changed. Try again.'
      )
  }
  const mark = async (sending: 'live' | 'off' | 'gone') => {
    const recorded = await ports.mark(sending, id).catch(() => false)
    // The screens ask Klaviyo itself, so a missing record only costs the
    // fallback.
    if (!recorded)
      logger.warn('journey.flow_sending_not_recorded', {
        flow: flow.id,
        sending
      })
  }
  const gone = async (): Promise<SendingResult> => {
    await mark('gone')
    return { state: 'gone' }
  }

  try {
    fits()
    const before = await readFlowNow(client, id)
    if (before === 'gone') return gone()
    if (before.archived)
      return refused(
        'This flow is archived in Klaviyo, so it sends nothing. Restore it there first.'
      )
    if (before.status === target) {
      await mark(want)
      return { state: want, changed: false }
    }
    // Manual is the owner's own choice in Klaviyo, and it is already on.
    if (want === 'live' && before.status === 'manual')
      return refused(
        'This flow is set to manual in Klaviyo: each email waits there until you send it. Change that in Klaviyo. Nothing was changed.'
      )

    if (want === 'live') {
      // Right before turning on: every flow the same event starts, read in
      // full. An answer GROS cannot read in full is never "there is none".
      fits()
      let starts: string[] = []
      let startIds: string[] = []
      let orders: string[] = []
      if (recipe.starts !== null || needsOrders(flow.kind)) {
        const metrics = await readMetricNames(client, more)
        if (!metrics.complete || metrics.skipped)
          throw new Stop(
            'GROS could not read all of your store’s events from Klaviyo. Nothing was changed. Try again in a minute.'
          )
        orders = metrics.records
          .filter((m) => signalOf(m) === 'order')
          .map((m) => m.id)
        startIds = metrics.records
          .filter((m) => signalOf(m) === recipe.starts)
          .map((m) => m.id)
        starts = startIds.map(flowsStartedByPath)
        fits()
      }
      if (recipe.starts === null) {
        // FLOW-109: the list this flow starts from is in the flow itself.
        const { triggers } = await readFlowDefinition(client, id)
        // Nothing readable is never "it starts from something else".
        if (!triggers.length || triggers.some((t) => !t.id))
          throw new Stop(
            'GROS could not read in Klaviyo what starts this flow. Nothing was changed. Check the flow in Klaviyo.'
          )
        const list = triggers.length === 1 ? triggers[0]! : null
        if (
          list?.type === 'list' &&
          flow.save?.list &&
          list.id !== flow.save.list
        )
          return refused(
            'In Klaviyo this flow now starts from another list than the one you chose, so GROS did not turn it on. Turn it on in Klaviyo if you changed it on purpose.'
          )
        starts = list?.type === 'list' ? [flowsTriggeredPath(list.id!)] : []
      }
      // With orders from two places, which of them this flow counts.
      const metric =
        ordersFor(flow.kind) && recipe.starts !== null && starts.length > 1
          ? ((await readFlowDefinition(client, id)).triggers[0]?.id ?? null)
          : (startIds[0] ?? null)
      let mine = false
      for (const path of starts) {
        fits()
        const read = await readPages(
          client,
          path,
          // The flow itself was read above, so a "no" here is about lists.
          recipe.starts === null ? 'lists:read' : 'flows:read',
          flowPages,
          more,
          (body) => {
            const records = triggeredFlowsOf(body)
            return { records, skipped: body.data.length - records.length }
          }
        )
        if (!read.complete || read.skipped)
          throw new Stop(
            'GROS could not read all of your Klaviyo flows. Nothing was changed. Try again in a minute.'
          )
        mine ||= read.records.some((f) => f.id === id)
        const others = read.records.filter((f) => f.id !== id && !f.archived)
        // An order starts several flows that belong together: only one with
        // the same job is in the way (FLOW-110). A draft sends nothing.
        const on = others.filter((o) => o.status !== 'draft')
        const known = on.filter(
          (f) => f.status === 'live' || f.status === 'manual'
        )
        const there = await inTheWay(client, flow.kind, known, metric, fits)
        const other = there.same
        if (other)
          return refused(
            `Your Klaviyo already has a flow that is on and starts when ${recipe.startWords}: “${other.name.slice(0, 80)}”. Turn that one off first, or people would get both. Nothing was changed.`
          )
        if (there.unread)
          throw new Stop(
            `GROS could not read everything your Klaviyo flow “${there.unread.name.slice(0, 80)}” does. It is on and starts when ${recipe.startWords} too, so people could get both. Nothing was changed. Check it in Klaviyo.`
          )
        // A status GROS does not know is never read as "off".
        const unclear = on.filter((f) => !known.includes(f))
        const also = await inTheWay(client, flow.kind, unclear, metric, fits)
        const unread = also.same ?? also.unread
        if (unread)
          throw new Stop(
            `GROS could not read whether your Klaviyo flow “${unread.name.slice(0, 80)}” is on. It starts when ${recipe.startWords} too. Nothing was changed. Check it in Klaviyo.`
          )
      }
      // Changed in Klaviyo since GROS made it: not GROS's to turn on.
      if (!mine)
        return refused(
          `In Klaviyo this flow no longer starts when ${recipe.startWords}, so GROS did not turn it on. Turn it on in Klaviyo if you changed it on purpose.`
        )
      // Nor a flow that would go on writing to people who bought: one made
      // when the store sent no orders, or whose filter was taken out since.
      fits()
      // Right after the store's other flows, so Klaviyo may ask to wait.
      const flowNow = await patiently(
        () => readFlowDefinition(client, id),
        fits
      )
      if (
        recipe.stops.includes('order') &&
        !flowNow.filters
          .flat()
          .some((c) => orders.includes(String(c.metric_id)))
      )
        return refused(
          'In Klaviyo this flow does not stop when someone places an order, so GROS did not turn it on. People who bought would get it too. Nothing was changed.'
        )
      // FLOW-114: nor one that lost whose orders it is for.
      const range = ordersFor(flow.kind)
      const counted =
        recipe.starts === null
          ? orders
          : flowNow.triggers.flatMap((t) => t.id ?? [])
      if (
        range &&
        (!counted.length ||
          !counted.every((metric) => {
            const now = ordersOf(flowNow, (id) => id === metric)
            return (
              now.least >= range.least &&
              (range.most === null ||
                (now.most !== null && now.most <= range.most))
            )
          }))
      )
        return refused(
          recipe.starts === null
            ? 'In Klaviyo this flow is no longer only for people without an order, so GROS did not turn it on. People who bought would get it too. Nothing was changed.'
            : `In Klaviyo this flow no longer checks that ${recipe.startWords}, so GROS did not turn it on. People could get two thank yous for one order. Nothing was changed.`
        )
      // Without its first wait it would say "it is back" right away.
      const first = flowNow.actions.get(flowNow.entry ?? '')
      if (recipe.restock && !(first?.kind === 'wait' && first.backInStock))
        return refused(
          'In Klaviyo this flow no longer waits until the product is back in stock, so GROS did not turn it on. Nothing was changed.'
        )
      // FLOW-113: nor one that writes to people who never signed up.
      // The owner can have added a text in Klaviyo to a flow of emails.
      const hasTexts = [...flowNow.actions.values()].some(
        (a) => a.kind === 'message' && a.channel === 'text'
      )
      if (!onlyWhoAgreed(flowNow))
        return refused(
          `In Klaviyo, not every email of this flow is only for people who agreed to marketing emails${hasTexts ? ' (or not every text only for people who agreed to texts)' : ''}, or one of them is in a test, so GROS did not turn it on. Nothing was changed. Set each of its ${hasTexts ? 'messages' : 'emails'} in Klaviyo to people who are subscribed, then turn it on again.`
        )
    }

    fits()
    // Recorded before Klaviyo is asked, so a change that is never confirmed
    // still leaves a trace of what was asked, when and by whom.
    if (!(await ports.ask(want, id).catch(() => false)))
      throw new Stop(
        'GROS could not record this change, so it did not ask Klaviyo. Nothing was changed. Try again.'
      )
    let answer: unknown = null
    let failure: unknown = null
    try {
      answer = await set(id, target)
    } catch (error) {
      failure = error
      const details = error instanceof KlaviyoError ? error.details : null
      logger.warn('journey.flow_sending_change_failed', {
        flow: flow.id,
        want,
        kind: kindOf(error) ?? 'unknown',
        status: details?.status ?? null,
        code: details?.code ?? null,
        pointer: details?.pointer ?? null
      })
    }
    if (failure && sureNo.has(kindOf(failure) ?? '')) {
      await ports.ask(null, id).catch(() => false)
      throw failure
    }
    // Any other answer, or none, is not "no": what Klaviyo says now decides.
    const said = flowNow.safeParse(answer)
    const saidSo =
      said.success &&
      said.data.data.id === id &&
      String(said.data.data.attributes.status ?? '').toLowerCase() === target
    const after = await readFlowNow(client, id).catch((error: unknown) => {
      logger.warn('journey.flow_sending_not_read_back', {
        flow: flow.id,
        want,
        kind: kindOf(error) ?? 'unknown'
      })
      return null
    })
    if (after === 'gone') return gone()
    if (after ? after.status === target : saidSo) {
      await mark(want)
      return { state: want, changed: true }
    }
    // Klaviyo refused the change and still shows the flow as it was.
    if (after && kindOf(failure) === 'rejected') {
      await ports.ask(null, id).catch(() => false)
      return refused(sendingFailureWords(failure))
    }
    logger.warn('journey.flow_sending_unsure', {
      flow: flow.id,
      want,
      kind: failure ? (kindOf(failure) ?? 'unknown') : 'answered',
      now: after ? after.status : 'not_read'
    })
    return {
      state: 'unsure',
      note:
        want === 'live'
          ? 'Klaviyo has not confirmed that the flow is on. It may be on and sending: check it in Klaviyo.'
          : 'Klaviyo has not confirmed that the flow is off. It may still be sending: check it in Klaviyo.'
    }
  } catch (error) {
    if (error instanceof Stop) return refused(error.note)
    logger.warn('journey.flow_sending_failed', {
      flow: flow.id,
      want,
      kind: kindOf(error) ?? 'unknown'
    })
    return refused(sendingFailureWords(error))
  }
}

type Db = SupabaseClient<Database>
type Rpc = (
  name: string,
  args: Record<string, unknown>
) => Promise<{ data: unknown; error: { code?: string } | null }>
const rpc = (db: Db) => db.rpc.bind(db) as unknown as Rpc

/** The record in the database: only the server writes it. */
export function sendingPorts(
  service: Db,
  tenantId: string,
  flowId: string,
  actor: string
): SendingPorts {
  return {
    async ask(asked, klaviyoFlow) {
      const done = await rpc(service)('ask_journey_flow_sending', {
        t: tenantId,
        flow: flowId,
        klaviyo_flow: klaviyoFlow,
        asked,
        actor
      })
      if (done.error)
        logger.warn('journey.flow_sending_record_failed', {
          tenant: tenantId,
          flow: flowId,
          code: done.error.code ?? 'unknown'
        })
      return !done.error && done.data === true
    },
    async mark(sending, klaviyoFlow) {
      const done = await rpc(service)('mark_journey_flow_sending', {
        t: tenantId,
        flow: flowId,
        klaviyo_flow: klaviyoFlow,
        sending,
        actor
      })
      if (done.error)
        logger.warn('journey.flow_sending_record_failed', {
          tenant: tenantId,
          flow: flowId,
          code: done.error.code ?? 'unknown'
        })
      return !done.error && done.data === true
    }
  }
}

/** FLOW-104: the store's choices for the flows GROS makes. */
export type JourneySettings = {
  smartSending: boolean
  /** Klaviyo counts texts apart from emails (FLOW-115). */
  textSmartSending: boolean
}

/** Null when they could not be read; on by default when never set. */
export async function journeySettings(
  db: Db,
  tenantId: string
): Promise<JourneySettings | null> {
  const read = await untyped(db)
    .from('journey_settings')
    .select('smart_sending,text_smart_sending')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (read.error) return null
  return {
    smartSending: read.data?.smart_sending !== false,
    textSmartSending: read.data?.text_smart_sending !== false
  }
}

/**
 * For the flow's page: a saved flow as Klaviyo has it now. Null when
 * Klaviyo is not connected or cannot say; the page then says so.
 */
export async function savedFlowNow(
  db: Db,
  tenantId: string,
  flow: BuiltFlow
): Promise<FlowNow | 'gone' | null> {
  if (flow.save?.state !== 'saved' || !flow.save.klaviyoFlow) return null
  const live = await liveKlaviyoClient(db, tenantId, process.env, 6_000)
  if ('error' in live) return null
  return flowNowQuietly(live.client, flow.save.klaviyoFlow)
}

/**
 * For Settings: the Smart Sending card. Null until GROS saves flows in
 * Klaviyo (the owner's switch), so the page is as it was before.
 */
export async function flowSendingView(
  tenantId: string,
  owner: boolean
): Promise<{ sending: JourneySettings | null; owner: boolean } | null> {
  if (!journeySaveOn()) return null
  const db = await createClient()
  if (!db) return null
  return {
    sending: await journeySettings(db, tenantId),
    owner
  }
}
