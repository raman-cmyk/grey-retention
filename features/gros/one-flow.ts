import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { htmlToText } from '@/features/email-generation/html'
import { emailBody } from '@/features/journey/email-design'
import { keepRead, keptRead } from '@/features/journey/kept-reads'
import {
  metricNames,
  resultsData,
  whoGetsIt,
  within
} from '@/features/journey/live-edit/facts'
import { placesOf } from '@/features/journey/live-edit/draft'
import { startWords } from '@/features/journey/map'
import {
  flowOf,
  memoryMs,
  ordersOf,
  storeOf,
  totalsName,
  type FlowResults,
  type JourneyParts
} from '@/features/journey/read'
import { messagesFrom, type Message } from '@/features/journey/sequence'
import { filterWords, splitQuestion, wayWords } from '@/features/journey/words'
import { liveKlaviyoClient } from '@/features/popups/lists'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  isFlowId,
  readFlowDefinition,
  readMetricNames,
  type FlowDefinition
} from '@/lib/providers/klaviyo/flow-definitions'
import {
  readFlowTotals,
  type FlowRange,
  type FlowTotals
} from '@/lib/providers/klaviyo/flow-totals'
import type { Database } from '@/lib/supabase/database.types'
import { maxChars, toolQuery, type StoreReader } from './store-reads'

/**
 * GROS-SMART-005: one flow for Ask GROS: who gets it, what each message did
 * and what its emails say. The same reads, rules and kept numbers as the
 * Flows pages, so the chat and the page never disagree. Read only.
 */
type Db = SupabaseClient<Database>
const day = 86_400_000
/** As on the Flows pages: an older copy is no longer shown. */
const oldestMs = 7 * day
/** The worker starts a tool only while 40 seconds are left. */
const budgetMs = 32_000
const namesMs = 8_000
const mostEmails = 6
const littleText = 300

export const flowQuery = z.object({
  flow: z.string().trim().min(1).max(120).optional(),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
  words: z.boolean().default(false),
  email: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,80}$/)
    .optional()
})
const help = {
  error:
    'Supply id, or id null and {flow: words of its name}. Optional: days 7, 30 or 90, words: true, email: a step this tool returned.'
}

type Listed = {
  id: string
  name: string
  status: string
  starts_when?: string
}
/** Words that are in every owner's question about a flow, not in its name. */
const loose = new Set(
  'a an the my our your of for in flow flows email emails sms text texts series sequence automation'.split(
    ' '
  )
)
const wordsOf = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** The flow he means: one name, or the only one of them that is on. */
export function namedFlow(flows: Listed[], said: string): Listed | Listed[] {
  const all = wordsOf(said)
  const telling = all.filter((w) => !loose.has(w))
  const wanted = telling.length ? telling : all
  const found = flows.filter((f) => {
    const name = wordsOf(f.name)
    return (
      wanted.every((w) => name.some((n) => n.startsWith(w))) ||
      // "Win back" is also "Winback".
      name.join('').includes(wanted.join(''))
    )
  })
  const on = found.filter((f) => f.status !== 'draft')
  return found.length === 1 ? found[0]! : on.length === 1 ? on[0]! : found
}

const listOf = (parts: JourneyParts): Listed[] =>
  [
    ...parts.flows.map((f) => ({
      id: f.id,
      name: f.name,
      status: f.status,
      starts_when: startWords(f, parts.metrics)
    })),
    ...parts.unread
  ].sort((a, b) => Number(a.status === 'draft') - Number(b.status === 'draft'))

/** Never half of an emoji. */
const cut = (text: string, max: number) =>
  text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')

const shown = (f: Listed) => ({
  ...f,
  name: cut(f.name, 90),
  open: `/journey/${f.id}`
})

/** What the flow did, from the kept numbers of today or asked once. */
async function numbersOf(
  tenant: string,
  store: string,
  currency: string | null,
  flow: FlowDefinition,
  names: Pick<JourneyParts, 'metrics' | 'metricsComplete'>,
  days: FlowRange,
  client: KlaviyoClient | null,
  until: number
): Promise<FlowResults | null> {
  // A draft sends nothing: no question to Klaviyo, as on its page.
  if (flow.status === 'draft') return null
  const none = (note: string): FlowResults => ({
    state: 'none',
    note,
    updating: false,
    at: null
  })
  const found = ordersOf(names)
  if (!('orders' in found)) return none(found.note)
  const name = totalsName(found.orders.id, days)
  const kept = await keptRead<FlowTotals>(tenant, store, name)
  const age = kept ? Date.now() - kept.at : Infinity
  const old =
    kept && kept.value.complete && kept.value.messages && age < oldestMs
      ? flowOf(kept.value, flow.id, currency, { updating: false, at: kept.at })
      : null
  // A copy without this flow's number is asked again sooner, as on its page.
  const freshMs = kept?.value.unknown.has(flow.id) ? memoryMs : day
  if (old && age < freshMs) return old
  if (client) {
    const begun = Date.now()
    // Refused, late or no answer: an older read says more than nothing.
    const value = await within(
      until - begun,
      readFlowTotals(client, found.orders.id, days)
        .then(async (value) => {
          await keepRead(tenant, store, name, {
            value,
            whole: value.complete && !value.unknown.size,
            begun
          })
          return value
        })
        .catch(() => null)
    )
    if (value?.complete)
      return flowOf(value, flow.id, currency, { updating: false, at: null })
  }
  return old ?? none('No numbers right now. Klaviyo did not answer.')
}

const unread = 'not read, unknown'
async function wordsIn(
  client: KlaviyoClient | null,
  message: Message,
  most: number,
  until: number
) {
  if (message.channel !== 'email')
    return (message.body && cut(message.body, most)) ?? null
  if (!client) return unread
  const body = await within(
    until - Date.now(),
    emailBody(client, message).catch(() => null)
  )
  if (!body || 'missing' in body) return unread
  const said = htmlToText(body.html).trim()
  const pictures = body.html.match(/<img\b/gi)?.length ?? 0
  return [
    cut(said, most),
    said.length > most || body.truncated ? '… (more follows)' : '',
    // Many emails are mostly one picture: its words are not in the text.
    pictures && said.length < littleText
      ? ` (Little text and ${pictures} ${pictures === 1 ? 'picture' : 'pictures'}: words inside a picture cannot be read here.)`
      : ''
  ].join('')
}

/** Null: nothing here can say, so the caller asks in the older way. */
export async function readOneFlow(
  db: Db,
  reader: Pick<StoreReader, 'tenant'>,
  asked: { id: string | null; question: string | null },
  options: { client?: KlaviyoClient } = {}
): Promise<Record<string, unknown> | null> {
  const { tenant } = reader
  const until = Date.now() + budgetMs
  const json = asked.question?.trim().startsWith('{')
  const query = flowQuery.safeParse(
    json || !asked.question?.trim()
      ? toolQuery(asked.question)
      : { flow: asked.question.trim().slice(0, 120) }
  )
  if (!query.success) return help
  const { days, words, email } = query.data
  const connection = await db
    .from('workspace_connections')
    .select('mode,status,updated_at,account_currency')
    .eq('tenant_id', tenant)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  const it = connection.data
  if (it?.status !== 'connected' || it.mode !== 'live') return null
  const opened = options.client
    ? { client: options.client }
    : await liveKlaviyoClient(db, tenant, process.env, 12_000, 'worker')
  const client = 'client' in opened ? opened.client : null
  const store = storeOf(tenant, false, it.updated_at)
  const kept = await keptRead<JourneyParts>(tenant, store, 'journey')
  const parts = kept && Date.now() - kept.at < oldestMs ? kept.value : null

  let id = asked.id
  if (!id) {
    // Without the kept list a name says nothing; the results have every id.
    if (!parts)
      return {
        error:
          'The list of flows is not read yet. Read flow_results first, then ask again with the id it gives.'
      }
    const flows = listOf(parts)
    const found = query.data.flow ? namedFlow(flows, query.data.flow) : flows
    if (Array.isArray(found))
      return {
        note: !query.data.flow
          ? 'Ask again with the id of one of these.'
          : found.length
            ? 'More than one flow has these words in its name. Choose by what the owner said, or ask him which one, then ask again with its id.'
            : 'No flow has these words in its name. One may still be meant: choose by what starts it, then ask again with its id.',
        flows: (found.length ? found : flows).slice(0, 40).map(shown)
      }
    id = found.id
  }
  if (!isFlowId(id)) return help

  let read_at: number | null = null
  let flow: FlowDefinition | null = null
  let silent = false
  if (client)
    try {
      flow = await readFlowDefinition(client, id)
    } catch (error) {
      const status = error instanceof KlaviyoError && error.details.status
      if (status === 404 || status === 410)
        return {
          error: 'Klaviyo has no flow with this id. Read the list again.'
        }
      // A key that may not read flows: the older way has its own sign-in.
      silent = status !== 401 && status !== 403
    }
  if (!flow && kept && parts) {
    flow = parts.flows.find((f) => f.id === id) ?? null
    read_at = kept.at
  }
  if (!flow)
    // The older way would wait for the same Klaviyo once more.
    return silent
      ? { error: 'Klaviyo did not answer now, so this flow is unknown.' }
      : null
  const names =
    parts?.metricsComplete || !client
      ? {
          metrics: parts?.metrics ?? [],
          metricsComplete: !!parts?.metricsComplete
        }
      : await within(
          namesMs,
          readMetricNames(client, () => Date.now() < until - 2 * namesMs).catch(
            () => null
          )
        ).then((r) => ({
          metrics: r?.records ?? parts?.metrics ?? [],
          metricsComplete: !!r?.complete && r.skipped === 0
        }))

  const metricName = metricNames(names.metrics)
  const places = placesOf(flow)
  // In the order they are sent, over all paths.
  const messages = [...places.keys()].flatMap((step) => {
    const a = flow.actions.get(step)
    return a?.kind === 'message' ? [a] : []
  })
  const one = (m: Message) => ({
    step: m.id,
    kind: m.channel,
    goes_out: places.get(m.id)!.name,
    status:
      m.status === 'live' ? 'on' : m.status === 'manual' ? 'manual' : 'off',
    ...(m.channel === 'email' ? { subject: m.subject, preview: m.preview } : {})
  })
  const head = {
    id: flow.id,
    name: cut(flow.name, 90),
    status: flow.status,
    open: `/journey/${flow.id}`,
    ...(read_at === null ? {} : { read_at: new Date(read_at).toISOString() })
  }
  if (email) {
    const message = messages.find((m) => m.id === email)
    return message
      ? {
          ...head,
          message: {
            ...one(message),
            words: await wordsIn(client, message, 6000, until)
          }
        }
      : { error: 'This flow has no such step. Use a step this tool returned.' }
  }

  const reading = messages.filter((m) => m.channel === 'email')
  const [results, said] = await Promise.all([
    numbersOf(
      tenant,
      store,
      it.account_currency ?? null,
      flow,
      names,
      days,
      client,
      until
    ),
    words
      ? Promise.all(
          reading
            .slice(0, mostEmails)
            .map(
              async (m) =>
                [m.id, await wordsIn(client, m, 1200, until)] as const
            )
        ).then((all) => new Map(all))
      : null
  ])
  const { messages: did, ...whole } = resultsData(flow, results, days)
  const numbers = new Map(
    ((did ?? []) as Record<string, unknown>[]).map(({ step, ...n }) => [
      step,
      n
    ])
  )
  const splits = [...places.keys()].flatMap((step) => {
    const a = flow.actions.get(step)
    if (a?.kind !== 'split') return []
    return [
      {
        question: cut(splitQuestion(a, metricName), 200),
        paths: a.ways.slice(0, 8).map((w, i) => ({
          name: cut(wayWords(w, i + 1, metricName), 80),
          first_message: messagesFrom(flow, w.next)[0]?.id ?? 'none'
        }))
      }
    ]
  })
  // A test GROS cannot open, a webhook, a list change: named, never hidden.
  const others = [...flow.actions.values()].flatMap((a) =>
    a.kind === 'other' ? [a.type] : []
  )
  const report = {
    ...head,
    ...whoGetsIt(flow, names.metrics),
    results: whole,
    messages: messages.map((m) => {
      const only = filterWords(m.filters, metricName)
      const text = m.channel === 'email' ? said?.get(m.id) : m.body
      return {
        ...one(m),
        ...(only.length ? { only_if: only } : {}),
        ...numbers.get(m.id),
        ...(text ? { words: cut(text, 1300) } : {})
      }
    }),
    ...(splits.length ? { splits } : {}),
    ...(others.length
      ? {
          steps_not_read: [...new Set(others)].slice(0, 10).map((type) => ({
            type: cut(type, 40),
            count: others.filter((o) => o === type).length
          }))
        }
      : {}),
    note: `Sales are what Klaviyo credits to a message. Unknown is never zero.${words && reading.length > mostEmails ? ` Only the first ${mostEmails} emails were opened.` : ''}`
  }
  // Fewer words first, then fewer messages: never a cut result.
  for (const most of [800, 400, 150])
    if (JSON.stringify(report).length > maxChars)
      for (const m of report.messages)
        if (m.words && m.words.length > most)
          m.words = `${cut(m.words, most)}… (more follows)`
  let paths = 0
  while (splits.length && JSON.stringify(report).length > maxChars - 80) {
    splits.pop()
    paths++
  }
  let left = 0
  while (
    report.messages.length > 1 &&
    JSON.stringify(report).length > maxChars - 80
  ) {
    report.messages.pop()
    left++
  }
  return {
    ...report,
    ...(paths ? { splits_left_out: paths } : {}),
    ...(left ? { messages_left_out: left } : {})
  }
}
