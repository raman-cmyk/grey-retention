import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import type { AgentDefinition } from '@/features/agents/runtime'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, cappedAiEnv } from '@/features/ai/setup'
import { emailWords } from '@/features/angles/email-words'
import { agentAsk, type Ask } from '@/features/intelligence/passes'
import { SupabaseOfferSource, usableNow } from '@/features/offers/source'
import { resultsSourceFor } from '@/features/results/live'
import type { ResultsSource } from '@/features/results/worker'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  readCampaignAudiences,
  readMessageBodies,
  readMessageContent
} from '@/lib/providers/klaviyo/history'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import {
  winnerReader,
  winningIdeaMaker,
  type IdeaMakerInput,
  type Problem,
  type WinnerReaderInput
} from './agents'
import { codesIn, leftOver, needsOf, type CleanFacts } from './clean'
import type { MonthIdea, WinnerParts, WinningIdeas } from './contract'
import { ideaFacts, joinIdeas, type IdeaFacts } from './read'
import { ideasDb, ideasRow, winnerRows, type WinnerRow } from './store'

type Db = SupabaseClient<Database>

const callMs = 30_000
const klaviyoCallMs = 6_000
/** Longer than a whole run: Klaviyo's reads and four AI answers. */
const leaseMs = 200_000
const mostTries = 3
const mostWords = 2_500

export type MakeDeps = {
  /** Null while no real AI is set up. */
  ask: Ask | null
  source: () => Promise<ResultsSource>
  now?: () => number
}

const liveDeps = (db: Db, tenantId: string): MakeDeps => {
  const env = cappedAiEnv('review', process.env, callMs)
  return {
    ask:
      aiSetup('review', env).provider === 'fake'
        ? null
        : agentAsk({
            ai: (call) =>
              runAi(call, { ledger: new SupabaseBudgetLedger(db), env }),
            memory: new SupabaseMemoryStore(db),
            log: new SupabaseRunLog(db),
            tenantId
          }),
    source: () => resultsSourceFor(db, tenantId, process.env, klaviyoCallMs)
  }
}

type Checked<V> = { value: V } | { problem: string }

/** Asks an agent; a second time for what its first answer got wrong. */
async function asked<I extends { fix?: Problem[] }, O, V>(
  ask: Ask,
  agent: AgentDefinition<I, O>,
  input: I,
  callerKey: string,
  /** Each ref's value, or what is wrong with it. */
  check: (answer: O) => Map<string, Checked<V>>
): Promise<Map<string, V> | null> {
  const good = new Map<string, V>()
  let fix: Problem[] = []
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await ask(
      agent,
      { ...input, ...(fix.length ? { fix } : {}) },
      { callerKey, tier: 'review', industry: null }
    ).catch(() => null)
    const read =
      answer?.ok && answer.provider !== 'fake'
        ? agent.output.safeParse(answer.content)
        : null
    // What the first answer got right is kept.
    if (!read?.success) return attempt ? good : null
    fix = []
    for (const [ref, found] of check(read.data)) {
      if (good.has(ref)) continue
      if ('value' in found) good.set(ref, found.value)
      else fix.push({ ref, problem: found.problem })
    }
    if (!fix.length) break
  }
  return good
}

type Body = { words: string; audience: string[] | null }

/** What an email says and who got it. Null: Klaviyo did not answer. */
async function readBody(
  client: KlaviyoClient,
  id: string
): Promise<string | null> {
  try {
    const content = await readMessageContent(client, id)
    const read = await readMessageBodies(
      client,
      [{ id, templateId: content.templateId, channel: content.channel }],
      () => true
    )
    const body = read.records[0]
    if (body) return emailWords(body.html, body.text)
    return read.gone || read.noTemplate || read.scopeMissing ? '' : null
  } catch (error) {
    if (!(error instanceof KlaviyoError)) throw error
    return error.kind === 'rejected' || error.kind === 'invalid_response'
      ? ''
      : null
  }
}

/** Takes the winners apart that were not read before, and keeps the parts. */
async function readWinners(
  db: Db,
  tenantId: string,
  facts: IdeaFacts,
  known: ReadonlyMap<string, WinnerRow>,
  clean: Omit<CleanFacts, 'events' | 'month'>,
  deps: { ask: Ask; source: MakeDeps['source']; now: () => number }
) {
  const due = facts.winners.filter((w) => {
    const row = known.get(w.id)
    return !row || (!row.parts && row.tries < mostTries)
  })
  if (!due.length) return known
  const source = await deps.source()
  const client = source.kind === 'live' ? source.client : null
  const m = ideasDb(db)
  const pictures = await m
    .from('klaviyo_campaigns')
    .select('message_id,picture_words')
    .eq('tenant_id', tenantId)
    .in(
      'message_id',
      due.map((w) => w.id)
    )
  if (pictures.error) throw pictures.error
  const seen = new Map(
    pictures.data.map((p) => [p.message_id, p.picture_words])
  )
  const campaigns = due.flatMap((w) => facts.lines.get(w.id)?.campaignId ?? [])
  const [words, groups] = await Promise.all([
    Promise.all(
      due.map((w) => (client ? readBody(client, w.id) : Promise.resolve(null)))
    ),
    client && campaigns.length
      ? readCampaignAudiences(client, campaigns, () => false).then(
          (read) =>
            new Map(read.records.map((r) => [r.campaignId, r.included])),
          // Who got it is worth knowing, never worth stopping for.
          () => new Map<string, string[]>()
        )
      : new Map<string, string[]>()
  ])
  const bodies = new Map<string, Body>()
  due.forEach((w, i) => {
    const text = words[i]
    const shown = seen.get(w.id)
    if (typeof text !== 'string' && !shown) return
    const campaign = facts.lines.get(w.id)?.campaignId
    const names = (campaign ? groups.get(campaign) : undefined)?.flatMap(
      (id) => facts.audiences.get(id) ?? []
    )
    bodies.set(w.id, {
      words: [shown, text].filter(Boolean).join('\n').slice(0, mostWords),
      audience: names?.length ? names.slice(0, 20) : null
    })
  })
  const read = due.filter((w) => bodies.has(w.id))
  if (!read.length) return known
  const input: WinnerReaderInput = {
    emails: read.map((w, i) => ({
      ref: `E${i + 1}`,
      campaign: w.title,
      subject: facts.lines.get(w.id)?.subject ?? null,
      preview: facts.lines.get(w.id)?.preview ?? null,
      says: bodies.get(w.id)!.words
    }))
  }
  const codes = [
    ...new Set([
      ...clean.codes,
      ...input.emails.flatMap((e) =>
        codesIn([e.campaign, e.subject, e.preview, e.says].join('\n'))
      )
    ])
  ]
  const stale = (text: string) =>
    leftOver(text, { ...clean, codes, events: [], month: null })
  const found = await asked<
    WinnerReaderInput,
    { emails: (WinnerParts & { ref: string })[] },
    WinnerParts
  >(
    deps.ask,
    winnerReader,
    input,
    `winning-emails:${tenantId}`,
    ({ emails }) =>
      new Map(
        emails.map(({ ref, ...parts }) => {
          const wrong = [
            parts.element,
            parts.angle,
            parts.layout,
            parts.structure,
            parts.cta
          ].flatMap((text) => (text && stale(text)) || [])
          return [
            ref,
            wrong.length
              ? { problem: `It still names ${[...new Set(wrong)].join(', ')}.` }
              : {
                  value: {
                    ...parts,
                    needs: needsOf(parts.element, parts.needs)
                  }
                }
          ]
        })
      )
  )
  // No answer at all (an outage, no credits) is no fault of the emails.
  if (!found) return null
  const rows: WinnerRow[] = due.map((w) => {
    // One Klaviyo did not give while it gave others counts a try too.
    const parts = found.get(`E${read.indexOf(w) + 1}`) ?? null
    return {
      tenant_id: tenantId,
      message_id: w.id,
      parts,
      audience: bodies.get(w.id)?.audience ?? null,
      tries: parts ? 0 : Math.min(mostTries, (known.get(w.id)?.tries ?? 0) + 1),
      read_at: new Date(deps.now()).toISOString()
    }
  })
  const saved = await m
    .from('winning_emails')
    .upsert(rows, { onConflict: 'tenant_id,message_id' })
  if (saved.error) throw saved.error
  return new Map([...known, ...rows.map((r) => [r.message_id, r] as const)])
}

const monthName = (month: string) =>
  new Date(month + '-15T12:00:00Z').toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  })

/** One new idea for each winner, or none. Null: the AI gave no answer. */
async function monthIdeas(
  ask: Ask,
  tenantId: string,
  month: string,
  brand: string,
  facts: IdeaFacts,
  rows: ReadonlyMap<string, WinnerRow>,
  offer: IdeaMakerInput['offer'],
  clean: CleanFacts
) {
  const winners = facts.winners.flatMap((w) => {
    const parts = rows.get(w.id)?.parts
    return parts ? [{ id: w.id, parts }] : []
  })
  if (!winners.length) return []
  const dates = facts.dates.slice(0, 30)
  const products = facts.products.slice(0, 30)
  const titles = new Set<string>()
  const found = await asked<
    IdeaMakerInput,
    {
      ideas: {
        ref: string
        title: string | null
        how: string | null
        date: string | null
        product: string | null
        needs: MonthIdea['needs']
      }[]
    },
    MonthIdea | null
  >(
    ask,
    winningIdeaMaker,
    {
      brand,
      month: monthName(month),
      country: facts.country,
      days: facts.days,
      dates: dates.map((d, i) => ({
        ref: `D${i + 1}`,
        date: d.date,
        name: d.name
      })),
      products: products.map((p, i) => ({
        ref: `P${i + 1}`,
        name: p.title,
        note: p.isNew ? 'new' : p.rank && p.rank <= 5 ? 'best seller' : null
      })),
      offer,
      winners: winners.map(({ parts }, i) => ({
        ref: `W${i + 1}`,
        element: parts.element,
        angle: parts.angle,
        structure: parts.structure,
        needs: parts.needs
      }))
    },
    `winning-ideas:${tenantId}:${month}`,
    ({ ideas }) =>
      new Map(
        ideas.map((i): [string, Checked<MonthIdea | null>] => {
          if (!i.title || !i.how) return [i.ref, { value: null }]
          const problem = leftOver(`${i.title} . ${i.how}`, clean)
          if (problem) return [i.ref, { problem: `It names ${problem}.` }]
          const title = i.title.toLowerCase()
          // The same idea twice: the better seller keeps it.
          if (titles.has(title)) return [i.ref, { value: null }]
          titles.add(title)
          return [
            i.ref,
            {
              value: {
                title: i.title,
                how: i.how,
                event:
                  dates[Number(/^D(\d+)$/.exec(i.date ?? '')?.[1]) - 1]?.name ??
                  null,
                product:
                  products[Number(/^P(\d+)$/.exec(i.product ?? '')?.[1]) - 1]
                    ?.title ?? null,
                needs: needsOf(`${i.title} . ${i.how}`, i.needs)
              }
            }
          ]
        })
      )
  )
  return (
    found &&
    winners.map(({ id }, i) => ({ id, idea: found.get(`W${i + 1}`) ?? null }))
  )
}

/**
 * Makes the winning ideas of a month when they are not there yet, and gives
 * them back. Reads Klaviyo only (GET). `waiting`: another page is making
 * them now. `db`: service; the caller has authorised the workspace.
 */
export async function makeWinningIdeas(
  db: Db,
  tenantId: string,
  month: string,
  deps: MakeDeps = liveDeps(db, tenantId)
): Promise<WinningIdeas> {
  const now = deps.now ?? Date.now
  const iso = (ms: number) => new Date(ms).toISOString()
  const facts = await ideaFacts(db, tenantId, month, now())
  if (!facts) return { state: 'unavailable', why: 'not_connected', ideas: [] }
  if (!facts.winners.length) return { state: 'ready', ideas: [] }
  const ids = facts.winners.map((w) => w.id)
  const [stored, known] = await Promise.all([
    ideasRow(db, tenantId, month),
    winnerRows(db, tenantId, ids)
  ])
  if (stored?.made_from === facts.madeFrom)
    return { state: 'ready', ideas: joinIdeas(facts, known, stored) }
  if (!deps.ask) return { state: 'unavailable', why: 'ai_off', ideas: [] }

  const m = ideasDb(db)
  const made = await m
    .from('winning_ideas')
    .upsert(
      { tenant_id: tenantId, month },
      { onConflict: 'tenant_id,month', ignoreDuplicates: true }
    )
  if (made.error) throw made.error
  const lease = iso(now() + leaseMs)
  const claimed = await m
    .from('winning_ideas')
    .update({ lease_until: lease })
    .eq('tenant_id', tenantId)
    .eq('month', month)
    .or(`lease_until.is.null,lease_until.lt.${iso(now())}`)
    .select('month')
  if (claimed.error) throw claimed.error
  if (!claimed.data?.length) return { state: 'waiting', ideas: [] }

  let done: Partial<{
    made_from: string | null
    ideas: { id: string; idea: MonthIdea | null }[]
    made_at: string
  }> = {}
  let result: WinningIdeas = { state: 'unavailable', why: 'failed', ideas: [] }
  try {
    const [brand, managed] = await Promise.all([
      db
        .from('brand_profiles')
        .select('brand_name')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      new SupabaseOfferSource(db).managed(tenantId)
    ])
    if (brand.error) throw brand.error
    const codes = managed?.codes ?? []
    const clean = {
      codes: codes.map((c) => c.code),
      gone: facts.gone,
      timezone: facts.timezone
    }
    const rows = await readWinners(db, tenantId, facts, known, clean, {
      ask: deps.ask,
      source: deps.source,
      now
    })
    const working = codes.filter(
      (c) =>
        usableNow(c) &&
        (!c.expiresAt || c.expiresAt.slice(0, 10) >= facts.days.from)
    )
    const ideas =
      rows &&
      (await monthIdeas(
        deps.ask,
        tenantId,
        month,
        brand.data?.brand_name ?? '',
        facts,
        rows,
        {
          working: working.length > 0,
          ends_this_month: working.some(
            (c) => c.expiresAt && c.expiresAt.slice(0, 10) <= facts.days.to
          )
        },
        { ...clean, events: facts.dates.map((d) => d.name), month }
      ))
    if (rows && ideas) {
      // An email still to be read is tried again the next time.
      const open = ids.some((id) => {
        const row = rows.get(id)
        return !row || (!row.parts && row.tries < mostTries)
      })
      done = {
        made_from: open ? null : facts.madeFrom,
        ideas,
        made_at: iso(now())
      }
      if (!open || ideas.length)
        result = { state: 'ready', ideas: joinIdeas(facts, rows, { ideas }) }
    }
  } catch (error) {
    logger.warn('Winning ideas not made', {
      code: String(
        (error as { code?: unknown; kind?: unknown })?.kind ??
          (error as { code?: unknown })?.code ??
          'make_error'
      ).slice(0, 40)
    })
  }
  const saved = await m
    .from('winning_ideas')
    .update({ ...done, lease_until: null })
    .eq('tenant_id', tenantId)
    .eq('month', month)
    .eq('lease_until', lease)
  if (saved.error)
    logger.warn('Winning ideas not saved', { code: saved.error.code })
  return result
}
