import 'server-only'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { emailAddresses } from '@/features/client-design/qa'
import {
  footerProblems,
  hasUnquotedSrc,
  importable,
  maxPictures,
  withBackgrounds,
  withImages
} from '@/features/klaviyo-push/html'
import { versionB, type FlowChangeB } from '@/features/ab-tests/change'
import { gmailClipBytes } from '@/features/release-qa/checks'
import { logger } from '@/lib/logger'
import { readEvents, readPages } from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  mayWrite,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  createTemplate,
  findTemplate,
  importImage
} from '@/lib/providers/klaviyo/drafts'
import {
  readFlowDefinition,
  readLastEvent,
  readMetricNames
} from '@/lib/providers/klaviyo/flow-definitions'
import {
  flowTextBody,
  flowsStartedByPath,
  journeyFlowByNamePath,
  journeyFlowName,
  journeyFlowPath
} from '@/lib/providers/klaviyo/journey-flow'
import {
  accountSenderOf,
  accountSenderPath,
  flowIdOf,
  flowsTriggeredPath,
  triggeredFlowsOf
} from '@/lib/providers/klaviyo/popup-setup'
import { listByIdPath, parseLists } from '@/features/popups/lists'
import {
  readSmsReadiness,
  type SmsReadiness
} from '@/lib/providers/klaviyo/sms-readiness'
import type { Database } from '@/lib/supabase/database.types'
import { builtFlow, messageName, type BuiltFlow } from './built'
import { inTheWay } from './same-place'
import {
  isEventKey,
  scanCart,
  strangeTags,
  tagCartBlock,
  tagLink,
  textLinkTag,
  type CartTags
} from './cart-block'
import { cartEventFields, cartSample } from './cart-fields'
import { signalOf, type SignalKey } from './map'
import { needsOrders, ordersFor, recipes } from './recipes'
import { fallbackName } from './step'
import { plainText } from './text-step'
import { minutesOf, timesProblem } from './times'

/**
 * FLOW-103: the owner's "Save in Klaviyo". One complete draft flow in the
 * store's own Klaviyo, made once: a claim lets one click do it, every thing
 * made there is recorded before the next is asked for, and a try after a
 * lost answer first looks in Klaviyo for what GROS already made under its
 * exact names. Nothing is turned on and nothing is sent.
 *
 * Order: claim, read again which flows this event already starts, the
 * pictures, one template per email, the flow, record its id.
 *
 * It runs inside the owner's click (the popup welcome flow's way), not as a
 * background job: each step is recorded, so a click that runs out of time
 * pauses and the next one goes on. Once Klaviyo was asked for the flow, a
 * save never ends "failed" unless Klaviyo clearly said no: a flow that may
 * exist there keeps its row in GROS.
 */

/** A person comes into the flow again only after this many days. */
export const reentryDays = 30
/** One save works at most this long, then goes on with the next click. */
export const saveBudgetMs = 40_000
/** A Klaviyo call may take this long; none is started with less time left. */
const callMs = 16_000
/** After asking for the flow, Klaviyo gets this long before GROS asks again. */
const settleMs = 2 * 60_000
const recentDays = 30
/** Pages of flows one event may start before GROS stops reading. */
const flowPages = 5

const made = z.object({
  images: z.record(z.string(), z.url()).default({}),
  templates: z.record(z.string(), z.string()).default({}),
  /**
   * When GROS asked Klaviyo for a thing whose answer it has not recorded.
   * `flow` is emptied once Klaviyo clearly said no, or GROS looked and it
   * is not there: while it is set, the flow may exist in Klaviyo.
   */
  asked: z.record(z.string(), z.string()).default({}),
  /** The starting event's fields, chosen once so every email uses the same. */
  fields: z
    .partialRecord(
      z.enum(['image', 'name', 'price', 'priceText', 'link']),
      z.string()
    )
    .optional(),
  /** The event that starts the flow, chosen once. */
  event: z.object({ metric: z.string() }).optional(),
  /** The list that starts the flow instead (FLOW-109), as the owner chose it. */
  list: z.object({ id: z.string() }).optional()
})
export type SaveProgress = z.infer<typeof made>

/** How the save row is claimed and written; the database in production. */
export type SavePorts = {
  /** A token when this click should save now; null when another is, or it is saved. */
  claim(): Promise<
    { token: string; progress: unknown } | null | { error: string }
  >
  /**
   * The flow's emails now that the claim holds them: the owner may have
   * changed or undone one after this click read the flow (FLOW-107).
   */
  current(): Promise<
    | Pick<
        BuiltFlow['emails'][number],
        | 'position'
        | 'state'
        | 'subject'
        | 'preview'
        | 'html'
        | 'text'
        | 'waitHours'
        | 'waitMinutes'
      >[]
    | null
  >
  /**
   * ABT-001: version B of this flow, read while the claim holds it, or why
   * there cannot be one now. Null: the flow has no A/B test.
   */
  test?(): Promise<FlowChangeB | null | { problem: string }>
  /** False when the claim was lost: nothing more may be made. */
  note(token: string, step: Partial<SaveProgress>): Promise<boolean>
  finish(
    token: string,
    outcome: 'saved' | 'paused' | 'failed',
    flowId: string | null,
    note: string
  ): Promise<boolean>
}

export type SaveResult =
  | { state: 'saved'; flowId: string; note: string }
  /** Another click is saving it right now, or it is saved already. */
  | { state: 'busy' }
  /** Not finished; the next click goes on. */
  | { state: 'paused'; note: string }
  | { state: 'failed'; note: string }
  /** Not started: nothing was claimed or asked of Klaviyo. */
  | { state: 'refused'; note: string }

const scopeNames: Record<string, string> = {
  flows: 'Flows',
  templates: 'Templates',
  images: 'Images',
  events: 'Events',
  metrics: 'Metrics',
  accounts: 'Accounts',
  lists: 'Lists',
  'sender-config': 'Text messaging'
}
export function scopeWords(scope: string | undefined) {
  const [what, how] = (scope ?? '').split(':')
  const name = scopeNames[what ?? '']
  return name && (how === 'read' || how === 'write')
    ? `It lacks ${how} permission for ${name}. `
    : ''
}

/** Why this store cannot send a text yet, in the owner's words (FLOW-115). */
const noAnswer = ['rate_limited', 'unavailable', 'bad_key']
export const textsNotReady = (
  ready: Pick<SmsReadiness, 'configured' | 'complete' | 'failure'>,
  /** What the owner clicked, and what else they can do. */
  click: string,
  instead: string
) => {
  if (ready.configured) return null
  // Not about texts at all: never a reason to give up a flow with texts.
  if (ready.failure && noAnswer.includes(ready.failure))
    return ready.failure === 'bad_key'
      ? 'Your Klaviyo key no longer works. Connect Klaviyo again.'
      : `Klaviyo is busy and did not answer. Click ${click} again in a minute.`
  const why = ready.complete
    ? 'Your Klaviyo is not set up to send texts yet. Set up text messaging there first.'
    : 'GROS could not see in Klaviyo that your store can send texts. Check that text messaging is set up there, and that your Klaviyo key has read permission for Accounts and Text messaging.'
  return `${why} Then click ${click} again. ${instead}`
}

/** A Klaviyo failure in the owner's words. */
export function saveFailureWords(error: unknown): string {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return 'Klaviyo changes are switched off for this account, so GROS cannot save the flow there yet. Your emails stay saved in GROS.'
    case 'bad_key':
      return 'Your Klaviyo key no longer works. Connect Klaviyo again.'
    case 'missing_scope':
      return `Your Klaviyo key may not do this. ${scopeWords(e.details.scope)}GROS needs write permission for Flows, Templates and Images, and read permission for Events, Metrics and Accounts. A flow that starts from a list also needs read permission for Lists.`
    case 'rate_limited':
    case 'unavailable':
      return 'Klaviyo is busy and did not answer. Click Save again in a minute.'
    case 'rejected':
      return 'Klaviyo refused this flow. Nothing was turned on. Try again.'
    default:
      return 'GROS could not read Klaviyo’s answer. Nothing was turned on. Click Save again in a minute.'
  }
}
const kindOf = (error: unknown) =>
  error instanceof KlaviyoError ? error.kind : null
const busy = (error: unknown) =>
  kindOf(error) === 'rate_limited' || kindOf(error) === 'unavailable'
/** Klaviyo's clear no to making the flow: it was not made. */
const clearNo = new Set([
  'rejected',
  'missing_scope',
  'bad_key',
  'write_locked',
  'rate_limited'
])
const inDoubtWords =
  'Klaviyo may still be making this flow. Click Save again in a minute: GROS checks first, so it is never made twice.'

/**
 * The pictures GROS moves: every one the email shows, a background too,
 * except the reader's own product. Null: code GROS does not allow.
 */
function fixedPictures(html: string) {
  const swapped = new Set(
    scanCart(html)
      .parts.filter((p) => p.field === 'image' && p.tag === 'img')
      .map((p) => p.attrs.src?.value)
  )
  const all = emailAddresses(html, true)?.images
  return all ? all.filter((src) => !swapped.has(src)) : null
}

/**
 * How far back a recent stop counts: Klaviyo asks again before each message,
 * so the days must reach past the last one, a text too (FLOW-115).
 */
const recentDaysFor = (days: number, lastWaitHours: number) =>
  Math.max(days, Math.min(30, Math.floor(lastWaitHours / 24) + 1))

/** What stops a save before anything is claimed, in the owner's words. */
export function saveProblem(
  flow: BuiltFlow,
  store: { site: string | null }
): string | null {
  if (!flow.emails.length || flow.ready !== flow.emails.length)
    return flow.texts
      ? 'Not every email and text is ready yet.'
      : 'Not every email is ready yet.'
  const times = timesProblem(flow.kind, flow.emails)
  if (times) return times
  if (!store.site || !tagLink(store.site))
    return 'Add your store’s website in your brand settings first. The emails link back to it.'
  for (const e of flow.emails) {
    if (e.channel === 'text') {
      // Written by Claude and checked then; read again before it is code.
      if (!plainText(e.text ?? null))
        return `${messageName(e, flow.emails)} cannot be saved in Klaviyo: ${e.text ? 'it holds a character Klaviyo reads as code, or is too long.' : 'it has no words.'}`
      continue
    }
    const cannot = `${messageName(e, flow.emails)} cannot be saved in Klaviyo`
    if (!e.html || !e.subject?.trim()) return `${cannot}: it has no design.`
    if (/[{}<>\r\n]/.test(`${e.subject}${e.preview ?? ''}`))
      return `${cannot}: its subject or preview holds a character Klaviyo reads as code.`
    const pictures = fixedPictures(e.html)
    if (!pictures) return `${cannot}: it holds code GROS does not allow.`
    if (footerProblems(e.html).length)
      return `${cannot}: ${footerProblems(e.html)[0]}`
    if (Buffer.byteLength(e.html, 'utf8') > gmailClipBytes)
      return `${cannot}: it is too big for Gmail.`
    if (
      hasUnquotedSrc(e.html) ||
      pictures.length > maxPictures ||
      pictures.some((s) => !importable(s))
    )
      return `${cannot}: Klaviyo cannot take one of its pictures.`
  }
  return null
}

class Lost extends Error {}
class Pause extends Error {
  constructor(readonly note: string) {
    super(note)
  }
}
type Ending = {
  outcome: 'saved' | 'paused' | 'failed'
  flowId: string | null
  words: string
}

export async function saveFlowToKlaviyo(input: {
  flow: BuiltFlow
  store: { site: string | null }
  client: KlaviyoClient
  ports: SavePorts
  /** The list the owner chose, for a flow that starts from one (FLOW-109). */
  list?: string | null
  /** Smart Sending for the emails and for the texts, from brand settings. */
  smartSending?: boolean
  textSmartSending?: boolean
  now?: () => number
  budgetMs?: number
}): Promise<SaveResult> {
  const { flow, client, ports } = input
  const now = input.now ?? Date.now
  const recipe = recipes[flow.kind]
  const refused = (note: string): SaveResult => ({ state: 'refused', note })
  const problem = saveProblem(flow, input.store)
  if (problem) return refused(problem)
  if (recipe.starts === null && !input.list)
    return refused('Choose the list that starts this flow.')
  const site = input.store.site!
  const create = client.createJourneyFlow?.bind(client)
  if (!create) return refused('Klaviyo is not connected live.')
  // Locked: nothing is claimed and nothing of the store is read for a save
  // that cannot be made.
  if (!mayWrite(client))
    return refused(
      saveFailureWords(
        new KlaviyoError('write_locked', { endpoint: journeyFlowPath })
      )
    )
  let name: string
  try {
    name = journeyFlowName(recipe.name, flow.id)
  } catch {
    return refused('This flow cannot be saved in Klaviyo.')
  }
  const mark = name.slice(-9, -1)

  const claim = await ports.claim()
  if (claim && 'error' in claim) return refused(claim.error)
  if (!claim) return { state: 'busy' }
  const { token } = claim
  const end = async (ending: Ending): Promise<SaveResult> => {
    const { outcome, flowId, words } = ending
    const recorded = await ports
      .finish(token, outcome, flowId, words)
      .catch(() => false)
    if (!recorded) {
      // A flow made but not recorded is found by its name at the next click.
      logger.warn('journey.flow_save_not_recorded', {
        flow: flow.id,
        outcome
      })
      return { state: 'busy' }
    }
    return outcome === 'saved'
      ? { state: 'saved', flowId: flowId!, note: words }
      : { state: outcome, note: words }
  }
  const stored = made.safeParse(claim.progress)
  // What was made so far cannot be read: making it again could make a
  // second flow, so nothing is made.
  if (!stored.success)
    return end({
      outcome: 'paused',
      flowId: null,
      words:
        'GROS could not read what it already made for this flow. Tell us: this is ours to fix.'
    })
  const progress = stored.data
  const held = await ports.current().catch(() => null)
  if (!held)
    return end({
      outcome: 'paused',
      flowId: null,
      words: 'GROS could not read the emails just now. Click Save again.'
    })
  if (
    held.length !== flow.emails.length ||
    flow.emails.some((e) => {
      const now = held.find((h) => h.position === e.position)
      // Not ready: a change was asked for in the same moment.
      return (
        now?.state !== 'ready' ||
        now.subject !== e.subject ||
        now.preview !== e.preview ||
        now.html !== e.html ||
        (now.text ?? null) !== (e.text ?? null) ||
        // Moved to another time in the same moment (FLOW-118).
        minutesOf(now) !== minutesOf(e)
      )
    })
  )
    return end({
      outcome: 'paused',
      flowId: null,
      words: `${flow.texts ? 'A message' : 'An email'} changed while you clicked. Click Save again.`
    })

  let lettersB: BuiltFlow['emails'] = []
  let textsB: BuiltFlow['emails'] = []
  const letters = flow.emails.filter((e) => e.channel !== 'text')
  const texts = flow.emails.filter((e) => e.channel === 'text')
  const lastWait = flow.emails.at(-1)?.waitHours ?? 0
  const until = now() + (input.budgetMs ?? saveBudgetMs)
  const more = () => now() < until
  /** Stops before a call that may not end in time; what is made stays. */
  const fits = () => {
    if (until - now() < callMs)
      throw new Pause('Klaviyo is taking a while. Click Save again to finish.')
  }
  const note = async (step: Partial<SaveProgress>) => {
    if (!(await ports.note(token, step))) throw new Lost()
    Object.assign(progress.images, step.images)
    Object.assign(progress.templates, step.templates)
    Object.assign(progress.asked, step.asked)
    if (step.fields) progress.fields = step.fields
    if (step.event) progress.event = step.event
    if (step.list) progress.list = step.list
  }
  /**
   * The flows these events or lists start, read in full: GROS's own under
   * its exact name, and everyone else's. An answer GROS cannot read in full pauses the
   * save; it is never taken as "there is none".
   */
  const startedBy = async (paths: string[]) => {
    const others: { id: string; name: string }[] = []
    let own: string | null = null
    for (const path of paths) {
      fits()
      const read = await readPages(
        client,
        path,
        'flows:read',
        flowPages,
        more,
        (body) => {
          const records = triggeredFlowsOf(body)
          return { records, skipped: body.data.length - records.length }
        }
      )
      if (!read.complete || read.skipped)
        throw new Pause(
          'GROS could not read all of your Klaviyo flows. Click Save again in a minute.'
        )
      const flows = read.records.filter((f) => !f.archived)
      own ??= flows.find((f) => f.name === name)?.id ?? null
      others.push(...flows.filter((f) => f.name !== name))
    }
    return { own, others }
  }
  /** GROS's own flow, asked for by its exact name. Null: none, or Klaviyo cannot say. */
  const byName = async () => {
    fits()
    let body: unknown
    try {
      body = await client.get(journeyFlowByNamePath(name), 'flows:read')
    } catch (error) {
      // A filter Klaviyo does not take says nothing; the read above stands.
      if (kindOf(error) === 'rejected') return null
      throw error
    }
    if (!Array.isArray((body as { data?: unknown } | null)?.data))
      throw new KlaviyoError('invalid_response', { endpoint: journeyFlowPath })
    return (
      triggeredFlowsOf(body).find((f) => f.name === name && !f.archived)?.id ??
      null
    )
  }

  /** One list, as Klaviyo has it now. Null: it is not there. */
  const listOf = async (id: string) => {
    fits()
    const body = await client.get(listByIdPath(id), 'lists:read')
    const list = parseLists(body).find((l) => l.id === id)
    // Something came back that GROS cannot read: not the same as nothing.
    if (!list && (body as { data: unknown[] }).data.length)
      throw new Pause(
        'GROS could not read your Klaviyo list. Click Save again in a minute.'
      )
    return list ?? null
  }
  const startsFrom = (list: { name: string }) =>
    `It starts when someone joins “${list.name.slice(0, 80)}”.`
  /**
   * What the owner reads when the flow was there already: it keeps the list
   * it was made with, which is not always the one chosen now.
   */
  const adopted = async (id: string) => {
    if (recipe.starts !== null) return ''
    try {
      fits()
      const { triggers } = await readFlowDefinition(client, id)
      const [trigger] = triggers
      if (triggers.length !== 1 || trigger?.type !== 'list' || !trigger.id)
        return 'GROS had already made this flow. Check in Klaviyo what starts it.'
      await note({ list: { id: trigger.id } })
      const list = await listOf(trigger.id)
      if (!list)
        return 'GROS had already made this flow, but the list that starts it is no longer in your Klaviyo. Choose another list for it there.'
      return trigger.id === input.list
        ? startsFrom(list)
        : `GROS had already made this flow with another list. ${startsFrom(list)} To use the list you chose now, change it in Klaviyo.`
    } catch (error) {
      if (error instanceof Lost) throw error
      return 'GROS had already made this flow. Check in Klaviyo which list starts it.'
    }
  }

  const run = async (): Promise<Ending> => {
    // 1. The store's events, read in full: what starts and what stops it.
    fits()
    const metrics = await readMetricNames(client, more)
    if (!metrics.complete || metrics.skipped)
      throw new Pause(
        'GROS could not read all of your store’s events from Klaviyo. Click Save again in a minute.'
      )
    const list = recipe.starts === null ? await listOf(input.list!) : null
    const starts =
      recipe.starts === null
        ? []
        : metrics.records.filter((m) => signalOf(m) === recipe.starts)
    const idsOf = (signals: SignalKey[]) =>
      metrics.records
        .filter((m) => signals.some((s) => signalOf(m) === s))
        .map((m) => m.id)
    const extra = (recipe.stopEvents ?? []).map(({ names, missing }) => ({
      ids: metrics.records
        // What starts the flow cannot take a person out as well.
        .filter((m) => names.test(m.name) && !starts.includes(m))
        .map((m) => m.id),
      missing
    }))
    const stops = [
      ...new Set([...idsOf(recipe.stops), ...extra.flatMap((e) => e.ids)])
    ]
    const recent = idsOf(recipe.recentStops.signals)
    const subscription = {
      started: recipe.noSubscribers ? idsOf(['subStarted']) : [],
      cancelled: recipe.noSubscribers ? idsOf(['subCancelled']) : [],
      upcoming: recipe.noSubscribers ? idsOf(['subUpcoming']) : []
    }

    // 2. Again: a flow this event already starts. GROS's own (an answer
    //    lost on the way back) is adopted; anyone else's stops the save.
    const found = await startedBy(
      list
        ? [flowsTriggeredPath(list.id)]
        : starts.map((m) => flowsStartedByPath(m.id))
    )
    // Asked for with another list before: it may be there.
    const before = progress.asked.flow ? progress.list?.id : undefined
    if (before && before !== list?.id)
      found.own ??= await startedBy([flowsTriggeredPath(before)]).then(
        (old) => old.own,
        (error) => {
          // That list was deleted since, so it starts nothing.
          if (error instanceof KlaviyoError && error.details.status === 404)
            return null
          throw error
        }
      )
    // After a create whose answer never came, also ask for it by name:
    // Klaviyo may list a new flow under its event a little later.
    // With a list also later: the flow may be under a list chosen before.
    const own =
      found.own ??
      (progress.asked.flow || progress.list ? await byName() : null)
    if (own) return { outcome: 'saved', flowId: own, words: await adopted(own) }
    const asked = Date.parse(progress.asked.flow ?? '')
    if (Number.isFinite(asked) && now() - asked < settleMs)
      throw new Pause(inDoubtWords)
    // Asked long enough ago and not there: it was not made.
    if (progress.asked.flow) await note({ asked: { flow: '' } })

    // ABT-001: version B is made from the emails as they are now. Only here:
    // a flow Klaviyo made already was adopted above, whatever its codes do.
    const test = ports.test
      ? await ports.test().catch(() => ({
          problem:
            'GROS could not read the A/B test just now. Click Save again.'
        }))
      : null
    if (test && 'problem' in test) throw new Pause(test.problem)
    if (test) {
      const other = versionB(flow.emails, test)
      const cannot =
        'problem' in other
          ? other.problem
          : saveProblem({ ...flow, emails: other.messages }, input.store)
      if ('problem' in other || cannot)
        throw new Pause(
          `Version B of the A/B test cannot be made. ${cannot}`.slice(0, 300)
        )
      lettersB = other.messages.filter((e) => e.channel !== 'text')
      textsB = other.messages.filter((e) => e.channel === 'text')
    }
    if (!list && !starts.length)
      return {
        outcome: 'failed',
        flowId: null,
        words:
          recipe.starts === null
            ? 'The list you chose is no longer in your Klaviyo. Choose another one.'
            : 'Your store does not send this signal to Klaviyo yet. Connect it first.'
      }
    // The event that arrives: the latest one starts the flow. Chosen once,
    // so every try builds the same flow.
    let start = starts.find((m) => m.id === progress.event?.metric)
    if (!start && !list) {
      // The whole order before a part of it, a cancel before an end, a
      // skipped box before a paused one: the other comes along with it, or
      // much less often.
      const [whole, part] = [false, true].map((lesser) =>
        starts.filter(
          (m) =>
            /\b(?:partial|confirmed shipment|paused|expired)\b/i.test(
              m.name
            ) === lesser
        )
      ) as [typeof starts, typeof starts]
      const inOrder = [...whole, ...part]
      start = inOrder[0]!
      let latest = ''
      for (const m of starts.length > 1 ? inOrder : []) {
        if (latest && part.includes(m)) break
        fits()
        const at = await readLastEvent(client, m.id).catch((error) => {
          // Without leave to read events the first one starts the flow.
          if (kindOf(error) === 'missing_scope') return null
          throw error
        })
        if (at && at > latest) [start, latest] = [m, at]
      }
      await note({ event: { metric: start.id } })
    }
    // An order starts several flows that belong together: only one with the
    // same job is in the way (FLOW-110).
    const there = await inTheWay(
      client,
      flow.kind,
      found.others,
      start?.id ?? null,
      fits
    )
    // Without it a buyer would still be told that they left something.
    if (needsOrders(flow.kind) && !idsOf(['order']).length)
      return {
        outcome: 'failed',
        flowId: null,
        words:
          'Your store does not send orders to Klaviyo yet, so this flow would not stop for people who buy. Connect your store platform to Klaviyo first.'
      }
    if (there.same)
      return {
        outcome: 'failed',
        flowId: null,
        words: `Your Klaviyo already has a flow that starts when ${list ? 'someone joins this list' : recipe.startWords}: “${there.same.name.slice(0, 80)}”. GROS did not make a second one.`
      }

    if (there.unread)
      throw new Pause(
        `GROS could not read everything your Klaviyo flow “${there.unread.name.slice(0, 80)}” does. It starts when ${recipe.startWords} too, so people could get both. Nothing was made. Check that flow in Klaviyo, then click Save again.`
      )

    // FLOW-115: a text Klaviyo cannot send would leave a gap in the flow.
    if (texts.length) {
      fits()
      const cannot = textsNotReady(
        await readSmsReadiness(client),
        'Save',
        'Or take the texts out of this flow in its chat.'
      )
      if (cannot) throw new Pause(cannot)
    }

    // 3. The event's newest ones say which product fields this store sends,
    //    also chosen once. A list carries no event, so no fields either.
    if (list && progress.list?.id !== list.id)
      await note({ list: { id: list.id } })
    // An email about the brand has no part to fill in from the event.
    if (start && recipe.reader.product !== null && !progress.fields) {
      fits()
      const events = await readEvents(
        client,
        start.id,
        // A product seldom sells out, so these are few: look back further.
        new Date(now() - (recipe.restock ? 365 : recentDays) * 86_400_000),
        more,
        1,
        { pageSize: cartSample }
      ).catch((error) => {
        // Without leave to read events the emails use their plain version.
        if (kindOf(error) === 'missing_scope') return null
        throw error
      })
      // "It is back" has to say what is back, and links to it.
      if (recipe.restock && events && !events.records.length)
        return {
          outcome: 'failed',
          flowId: null,
          words:
            'GROS found nobody who asked for a sold-out product in the last year, so it cannot see how your store names the product. Ask for a sold-out product in your own store once, then click Save again.'
        }
      await note({ fields: cartEventFields(events?.records ?? [], flow.kind) })
    }
    const fields: CartTags = Object.fromEntries(
      Object.entries(progress.fields ?? {}).filter(([, key]) => isEventKey(key))
    )

    // 4. The pictures, into Klaviyo's library.
    let n = Object.keys(progress.images).length
    for (const src of new Set(
      letters.flatMap((e) => fixedPictures(e.html!) ?? [])
    )) {
      if (progress.images[src]) continue
      fits()
      const url = await importImage(client, src, `GROS flow ${mark} ${++n}`)
      await note({ images: { [src]: url } })
    }

    // 5. One template per email: the design with the reader's own product.
    //    A template belongs to exactly this HTML, so a changed email never
    //    goes out under an older template.
    const moved = new Set(Object.values(progress.images))
    const templates: string[] = []
    for (const e of [...letters, ...lettersB]) {
      const inKlaviyo = withBackgrounds(
        withImages(e.html!, progress.images),
        progress.images
      )
      // Every picture left is in Klaviyo's library; the reader's own
      // product is filled in, or taken out, below.
      const left = fixedPictures(inKlaviyo)
      const html = tagCartBlock(inKlaviyo, {
        fields,
        name: fallbackName,
        link: site
      })
      const print = createHash('sha256')
        .update(html ?? '')
        .digest('hex')
        .slice(0, 12)
      const title = `GROS ${recipe.name} ${mark} email ${e.position} ${print}`
      if (
        html === null ||
        !left ||
        strangeTags(html, fields).length ||
        left.some((src) => !moved.has(src)) ||
        hasUnquotedSrc(html) ||
        // Klaviyo is asked for a lost template by this exact name.
        /[^A-Za-z0-9 ]/.test(title)
      )
        return {
          outcome: 'failed',
          flowId: null,
          words: `${messageName(e, flow.emails)} could not be prepared for Klaviyo. Tell us: this is ours to fix.`
        }
      const key = `${e.position}:${print}`
      let id: string | null = progress.templates[key] ?? null
      if (!id) {
        const before = Date.parse(progress.asked[`template:${key}`] ?? '')
        if (Number.isFinite(before)) {
          fits()
          id = await findTemplate(
            client,
            title,
            new Date(before - 60_000)
          ).catch((error) => {
            // Without template read access a lost template stays behind.
            if (kindOf(error) === 'missing_scope') return null
            throw error
          })
        }
        if (!id) {
          fits()
          await note({
            asked: { [`template:${key}`]: new Date(now()).toISOString() }
          })
          id = await createTemplate(client, title, html)
        }
        await note({ templates: { [key]: id } })
      }
      templates.push(id)
    }

    // The words of each text, with the reader's own link under them.
    const link = textLinkTag(fields, site)
    if (texts.length && !link)
      return {
        outcome: 'failed',
        flowId: null,
        words:
          'The link of a text could not be prepared for Klaviyo. Tell us: this is ours to fix.'
      }

    // 6. The flow, as a draft, with the account's own sender.
    fits()
    const sender = await client
      .get(accountSenderPath, 'accounts:read')
      .then(accountSenderOf)
      .catch((error) => {
        // Without leave to read the account Klaviyo uses its own default.
        if (kindOf(error) === 'missing_scope')
          return { fromEmail: null, fromLabel: null }
        throw error
      })
    fits()
    const range = ordersFor(flow.kind)
    /** After a create with no clear answer: is it there? Else wait. */
    const lookAgain = async () => {
      const id = await startedBy([
        list ? flowsTriggeredPath(list.id) : flowsStartedByPath(start!.id)
      ])
        .then((again) => again.own ?? byName())
        .catch(() => null)
      if (!id) throw new Pause(inDoubtWords)
      return id
    }
    await note({ asked: { flow: new Date(now()).toISOString() } })
    let flowId: string | null
    try {
      flowId = flowIdOf(
        await create({
          name,
          start: list
            ? { type: 'list', id: list.id }
            : { type: 'metric', id: start!.id },
          stopMetricIds: stops,
          recentStops: {
            metricIds: recent,
            days: recentDaysFor(recipe.recentStops.days, lastWait)
          },
          subscription,
          ...(range
            ? {
                orders: {
                  // The order that starts it, or any order at all.
                  metricIds: start ? [start.id] : idsOf(['order']),
                  ...range
                }
              }
            : {}),
          ...(recipe.restock ? { restock: true } : {}),
          // A welcome is sent to a person once.
          reentryDays:
            recipe.reentryDays !== undefined
              ? recipe.reentryDays
              : list
                ? null
                : reentryDays,
          smartSending: input.smartSending ?? true,
          ...(texts.length
            ? {
                textSmartSending: input.textSmartSending ?? true,
                texts: texts.map((e) => ({
                  afterHours: e.waitHours,
                  afterMinutes: e.waitMinutes ?? 0,
                  body: flowTextBody(e.text!, link!)
                }))
              }
            : {}),
          emails: letters.map((e, i) => ({
            afterHours: e.waitHours,
            ...(e.waitMinutes ? { afterMinutes: e.waitMinutes } : {}),
            templateId: templates[i]!,
            subject: e.subject!.trim(),
            preview: (e.preview ?? '').trim()
          })),
          ...(lettersB.length
            ? {
                test: {
                  emails: lettersB.map((e, i) => ({
                    templateId: templates[letters.length + i]!,
                    subject: e.subject!.trim(),
                    preview: (e.preview ?? '').trim()
                  })),
                  texts: textsB.map((e) => flowTextBody(e.text!, link!))
                }
              }
            : {}),
          fromEmail: sender.fromEmail,
          // Never a name Klaviyo would read as a tag.
          fromLabel:
            sender.fromLabel && !/[{}]/.test(sender.fromLabel)
              ? sender.fromLabel
              : null
        })
      )
    } catch (error) {
      if (clearNo.has(kindOf(error) ?? '')) {
        await note({ asked: { flow: '' } })
        throw error
      }
      // No answer is not "no": look before anything else.
      flowId = await lookAgain()
    }
    // An answer GROS cannot read may still be a made flow.
    flowId ??= await lookAgain()
    // An order often has no product page; its links then lead to the store.
    const product = (
      recipe.reader.product === 'ordered'
        ? (['name', 'image'] as const)
        : (['name', 'image', 'link'] as const)
    ).every((f) => fields[f])
    return {
      outcome: 'saved',
      flowId,
      words: list
        ? `${startsFrom(list)}${recent.length || range ? '' : ' Your store sends no orders to Klaviyo, so people who order get it too.'}`
        : [
            product || recipe.reader.product === null
              ? ''
              : recipe.restock && !fields.name
                ? 'GROS found no request for a sold-out product that names the product, so the email does not say which one is back.'
                : 'The event your store sends does not carry every product detail GROS knows, so some parts use the version without them.',
            ...extra.flatMap((e) => (e.ids.length ? [] : [e.missing])),
            subscription.started.length && !subscription.cancelled.length
              ? 'Your store sends no cancelled subscriptions to Klaviyo, so nobody who ever subscribed gets these emails.'
              : '',
            // It stops on an order from any place, so one order that comes in
            // twice takes the reader out at once.
            recipe.starts === 'order' && starts.length > 1
              ? `Your Klaviyo gets orders from ${starts.length} places. ${
                  range
                    ? 'This flow counts only the orders from one of them.'
                    : 'This flow starts with an order from one of them and stops on an order from any. If the same order comes in from two of them, nobody gets these emails.'
                }`
              : '',
            recipe.starts !== 'order' && starts.length > 1
              ? `It starts with “${start!.name.slice(0, 80)}” only.`
              : ''
          ]
            .filter(Boolean)
            .join(' ')
    }
  }

  let ending: Ending
  try {
    ending = await run()
  } catch (error) {
    if (error instanceof Lost) return { state: 'busy' }
    if (error instanceof Pause)
      ending = { outcome: 'paused', flowId: null, words: error.note }
    else {
      logger.warn('journey.flow_save_failed', {
        flow: flow.id,
        kind: kindOf(error) ?? 'unknown'
      })
      ending = {
        outcome: busy(error) ? 'paused' : 'failed',
        flowId: null,
        words: saveFailureWords(error)
      }
    }
  }
  // While the flow may exist in Klaviyo the save is never "failed": a
  // failed flow can be deleted in GROS, and its draft would stay behind.
  if (ending.outcome === 'failed' && progress.asked.flow)
    ending = { ...ending, outcome: 'paused' }
  return end(ending)
}

type Db = SupabaseClient<Database>
type Rpc = (
  name: string,
  args: Record<string, unknown>
) => Promise<{
  data: unknown
  error: { code?: string; message?: string } | null
}>
const rpc = (db: Db) => db.rpc.bind(db) as unknown as Rpc

/** The save row in the database: the owner claims, only the server records. */
export function savePorts(
  db: Db,
  service: Db,
  tenantId: string,
  flowId: string
): SavePorts {
  const at = { t: tenantId, flow: flowId }
  /** The server's own record. One more try: an error is not a lost claim. */
  const twice = async (fn: string, args: Record<string, unknown>) => {
    let done = await rpc(service)(fn, args)
    if (done.error) done = await rpc(service)(fn, args)
    if (done.error)
      logger.warn('journey.flow_save_record_failed', {
        tenant: tenantId,
        flow: flowId,
        fn,
        code: done.error.code ?? 'unknown'
      })
    return done.error ? null : done.data
  }
  return {
    async claim() {
      const got = await rpc(db)('claim_journey_flow_save', at)
      if (got.error)
        return {
          error:
            got.error.code === '42501'
              ? 'Only the workspace owner can do this.'
              : got.error.code === 'PT409'
                ? /not every email/i.test(got.error.message ?? '')
                  ? 'Not every email is ready yet.'
                  : 'This flow changed. Reload the page.'
                : 'The flow could not be saved. Try again.'
        }
      const claim = z
        .object({ token: z.uuid(), progress: z.unknown() })
        .safeParse(got.data)
      return claim.success ? claim.data : null
    },
    async current() {
      return (await builtFlow(db, tenantId, flowId))?.emails ?? null
    },
    async note(token, step) {
      const done = await twice('note_journey_flow_save', {
        ...at,
        token,
        made: step
      })
      return done === true
    },
    async finish(token, outcome, klaviyoFlow, note) {
      const done = await twice('finish_journey_flow_save', {
        ...at,
        token,
        outcome,
        klaviyo_flow: klaviyoFlow,
        note
      })
      return done === true
    }
  }
}
