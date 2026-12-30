import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { designDb, type DesignJob } from '@/features/client-design/store'
import { SupabaseOfferSource } from '@/features/offers/source'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { cleanOrigin } from '@/features/popups/content'
import type { Database } from '@/lib/supabase/database.types'
import { fillCartBlock } from './cart-block'
import { missingOffer, type MissingOffer } from './flow-offer'
import {
  addedTitle,
  flowStepOf,
  flowKinds,
  messagesOf,
  recipes,
  type FlowKind
} from './recipes'
import { fallbackName } from './step'

/**
 * FLOW-102: the flows GROS is building for this store. They live in GROS
 * only: nothing here is in Klaviyo yet.
 */
export const journeyBuildOn = (env: NodeJS.ProcessEnv = process.env) =>
  env.JOURNEY_BUILD?.trim() !== 'off'
/** FLOW-103: Save in Klaviyo is offered; the owner's switch, off by default. */
export const journeySaveOn = (env: NodeJS.ProcessEnv = process.env) =>
  env.JOURNEY_SAVE?.trim() === 'on'
/** FLOW-104: Turn on and Turn off are offered; the owner's switch, off by default. */
export const journeyTurnOnOn = (env: NodeJS.ProcessEnv = process.env) =>
  env.JOURNEY_TURN_ON?.trim() === 'on'

const messageRow = z.object({
  position: z.int(),
  wait_hours: z.int(),
  // FLOW-115; not there while the database is one step behind.
  channel: z.enum(['email', 'text']).default('email'),
  wait_minutes: z.int().default(0),
  text: z.string().nullish(),
  // FLOW-121: the owner added it, and what they said it is about.
  added: z.boolean().default(false),
  about: z.string().nullish(),
  job: z.uuid(),
  status: z.string(),
  working: z.boolean(),
  revision: z.int(),
  problem: z.string().nullable(),
  subject: z.string().nullable(),
  preview: z.string().nullable(),
  html: z.string().nullable()
})
const saveStates = ['saving', 'paused', 'failed', 'saved'] as const
const sendingStates = ['live', 'off', 'gone'] as const
const flowRow = z.object({
  id: z.uuid(),
  kind: z.enum(flowKinds),
  created_at: z.string(),
  // FLOW-118; not there while the database is one step behind.
  texts: z.boolean().default(false),
  // FLOW-TEMPLATES-001: the admin's template it was built from.
  template: z.string().nullish(),
  titles: z.array(z.string()).nullish(),
  mine: z.boolean(),
  save: z
    .object({
      state: z.enum(saveStates),
      flow: z.string().nullable(),
      note: z.string(),
      held: z.boolean().default(true),
      sending: z.enum(sendingStates).nullish(),
      asked: z.enum(['live', 'off']).nullish(),
      list: z.string().nullish()
    })
    .nullish(),
  messages: z.array(messageRow)
})

/** What a flow GROS built sends, in order. */
export const builtChannels = (flow: BuiltFlow) =>
  flow.emails.map((e) => e.channel ?? 'email')

export { messageName } from './times'

/** Where one message of a flow stands, in the owner's terms. */
export type EmailState = 'waiting' | 'designing' | 'stopped' | 'look' | 'ready'
/** One message of a flow: an email, or a text (FLOW-115). */
export type BuiltEmail = {
  /**
   * Its number, which never changes: its place in the plan of the flow. One
   * the owner took out leaves a gap (FLOW-118) and an added one comes after
   * the plan (FLOW-121), so it is never the same as "the second one".
   */
  position: number
  /** Not set: an email. */
  channel?: 'text'
  waitHours: number
  /** Minutes on top of the hours. */
  waitMinutes?: number
  job: string
  state: EmailState
  title: string
  /** The owner added it by chat, so no plan knows it (FLOW-121). */
  added?: true
  subject: string | null
  preview: string | null
  /** Every open point GROS's check found: notes for Claude, not the owner. */
  problem: string | null
  html: string | null
  /** The words of a text, without what Klaviyo and GROS add. */
  text?: string | null
}
export type BuiltFlow = {
  id: string
  kind: FlowKind
  name: string
  /** It has texts beside its emails (FLOW-115). */
  texts?: boolean
  /** It was built with texts, also when none is left (FLOW-118). */
  withTexts?: boolean
  /** The admin's template it was built from; null: GROS's own recipe. */
  template?: string | null
  /** Its messages in the order they are sent. */
  emails: BuiltEmail[]
  ready: number
  /** Where saving it in Klaviyo stands (FLOW-103); null: not started. */
  save: {
    state: (typeof saveStates)[number]
    /** The draft flow's id in Klaviyo, once it is saved. */
    klaviyoFlow: string | null
    note: string
    /**
     * It is saved, being saved, or may have been made in Klaviyo: then it
     * is not deleted from GROS alone.
     */
    held: boolean
    /**
     * What Klaviyo last confirmed to GROS (FLOW-104): on, off, or no longer
     * there. Null: GROS never turned it on or off.
     */
    sending: (typeof sendingStates)[number] | null
    /**
     * What GROS asked Klaviyo for and has not seen confirmed or refused:
     * the flow may or may not have changed.
     */
    asked: 'live' | 'off' | null
    /** The Klaviyo list that starts it, for a flow that has one (FLOW-109). */
    list?: string | null
  } | null
}

function emailState(m: z.infer<typeof messageRow>): EmailState {
  if (m.status === 'awaiting_approval') return 'ready'
  // A saved draft that failed a check: Claude may be gone while its hour runs.
  if (m.status === 'needs_you' || m.status === 'qa_failed') return 'look'
  if (m.status === 'queued') return 'waiting'
  return m.working ? 'designing' : 'stopped'
}

type Db = SupabaseClient<Database>
const rpc = (db: Db) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'journey_flows_built'
      | 'begin_journey_flow'
      | 'cancel_journey_flow'
      | 'set_journey_smart_sending'
      | 'set_journey_text_smart_sending'
      | 'set_journey_design_pack'
      | 'choose_design_pack'
      | 'ask_journey_flow_change'
      | 'undo_journey_flow_change'
      | 'time_journey_flow_message'
      | 'add_journey_flow_message',
    args: Record<string, unknown>
  ) => Promise<{
    data: unknown
    error: { code?: string; details?: string | null } | null
  }>
export const journeyRpc = rpc

function built(row: z.infer<typeof flowRow>): BuiltFlow {
  const recipe = recipes[row.kind]
  const texts = row.messages.some((m) => m.channel === 'text')
  const withTexts =
    row.texts || row.messages.some((m) => m.channel === 'text' && !m.added)
  const plan = messagesOf(row.kind, withTexts)
  const emails = row.messages.map((m): BuiltEmail => ({
    position: m.position,
    ...(m.channel === 'text'
      ? { channel: 'text', waitMinutes: m.wait_minutes, text: m.text ?? null }
      : m.wait_minutes
        ? { waitMinutes: m.wait_minutes }
        : {}),
    waitHours: m.wait_hours,
    job: m.job,
    state: emailState(m),
    title: m.added
      ? addedTitle(m.channel, m.about ?? null)
      : (row.titles?.[m.position - 1] ??
        plan[m.position - 1]?.step.title ??
        `${m.channel === 'text' ? 'Text' : 'Email'} ${m.position}`),
    ...(m.added ? { added: true } : {}),
    subject: m.subject,
    preview: m.preview,
    problem: m.problem,
    html: m.html
  }))
  return {
    id: row.id,
    kind: row.kind,
    name: recipe.name,
    texts,
    withTexts,
    template: row.template ?? null,
    emails,
    ready: emails.filter((e) => e.state === 'ready').length,
    save: row.save
      ? {
          state: row.save.state,
          klaviyoFlow: row.save.flow,
          note: row.save.note,
          held: row.save.held,
          sending: row.save.sending ?? null,
          asked: row.save.asked ?? null,
          list: row.save.list ?? null
        }
      : null
  }
}

/** Every flow GROS is building for the store, without the emails' designs. */
export async function builtFlows(db: Db, tenantId: string) {
  const read = await rpc(db)('journey_flows_built', { t: tenantId })
  if (read.error) return []
  return (z.array(flowRow).safeParse(read.data).data ?? []).map(built)
}

export async function builtFlow(db: Db, tenantId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null
  const read = await rpc(db)('journey_flows_built', {
    t: tenantId,
    only_flow: id
  })
  if (read.error) return null
  const row = z.array(flowRow).safeParse(read.data).data?.[0]
  return row ? built(row) : null
}

/**
 * FLOW-NOTES-001: what Claude asks the owner to decide on, per message. The
 * other open points of a draft (`problem`) are notes for Claude and never
 * show on the page. Only for a flow the reader may see: these rows are not
 * open to members. None when they cannot be read.
 */
export async function reportedProblems(
  service: Db | null,
  tenantId: string,
  flow: BuiltFlow
): Promise<Record<string, string>> {
  const jobs = flow.emails.filter((e) => e.state === 'look').map((e) => e.job)
  // A saved flow is changed in Klaviyo: this page shows it as it was.
  if (!service || !jobs.length || flow.save?.held) return {}
  if (flow.save?.state === 'saved') return {}
  try {
    const { data } = await designDb(service)
      .from('client_design_jobs')
      .select('id,problem')
      .eq('tenant_id', tenantId)
      .in('id', jobs)
    return Object.fromEntries(
      (data ?? []).flatMap(({ id, problem }) =>
        problem?.trim() ? [[id, problem.trim()]] : []
      )
    )
  } catch {
    return {}
  }
}

/**
 * FLOW-SHARP-001: which emails should carry a discount and do not, and what
 * the owner can do. An email Claude has not made yet is not one. None when
 * something cannot be read.
 */
export async function missingOffers(
  service: Db | null,
  tenantId: string,
  flow: BuiltFlow
): Promise<Record<string, MissingOffer>> {
  const jobs = flow.emails.filter((e) => e.html).map((e) => e.job)
  // A saved flow is changed in Klaviyo: this page shows it as it was.
  if (!service || !jobs.length || flow.save?.held) return {}
  if (flow.save?.state === 'saved') return {}
  try {
    const [read, offers] = await Promise.all([
      designDb(service)
        .from('client_design_jobs')
        .select('id,campaign_id,playbook')
        .eq('tenant_id', tenantId)
        .in('id', jobs),
      new SupabaseOfferSource(service).offers(tenantId)
    ])
    const rows = (read.data ?? []) as Pick<
      DesignJob,
      'id' | 'campaign_id' | 'playbook'
    >[]
    if (!rows.length || !offers) return {}
    const campaigns = await campaignTable(service)
      .select('id,checkpoint')
      .eq('tenant_id', tenantId)
      .in(
        'id',
        rows.map((row) => row.campaign_id)
      )
    const steps = new Map(
      (campaigns.data ?? []).map((c) => [c.id, flowStepOf(c.checkpoint)])
    )
    const eligible = offers.codes.filter(
      ({ percent }) => percent <= (offers.maxDiscountPercent ?? 0)
    )
    return Object.fromEntries(
      rows.flatMap(({ id, campaign_id, playbook }) => {
        const step = steps.get(campaign_id)
        const missing =
          step &&
          missingOffer(
            step,
            eligible,
            playbook?.campaign_direction?.offer,
            flow.emails.find((e) => e.job === id)?.html ?? ''
          )
        return missing ? [[id, missing]] : []
      })
    )
  } catch {
    return {}
  }
}

/** The store's name and site, for the footer and the links of a preview. */
export async function builtStore(db: Db, tenantId: string) {
  const brand = await db
    .from('brand_profiles')
    .select('domain,brand_name')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const host = brand.data?.domain
    ?.trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
  return {
    name: brand.data?.brand_name ?? null,
    site: host ? cleanOrigin(`https://${host}`) : null
  }
}

/**
 * An email's design, safe to show. `sample` shows the stand-in product
 * Claude designed with; `plain` is what a reader gets when Klaviyo has no
 * details of their product.
 */
export function builtPreview(
  html: string,
  version: 'sample' | 'plain',
  store: { name: string | null; site: string | null }
) {
  const shown =
    version === 'plain'
      ? fillCartBlock(html, { name: fallbackName, link: store.site })
      : html
  return originalPreviewHtml(previewFooterTags(shown, store.name))
}
