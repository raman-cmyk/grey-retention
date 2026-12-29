import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { localTimeCandidates } from '@/lib/local-time'
import { deliveryDb } from '@/features/campaign-workspace/delivery-store'
import { removalDb } from '@/features/campaign-workspace/removal-store'
import {
  setupPlanSummary,
  setupResultSchema
} from '@/features/campaign-workspace/setup-contract'
import { setupTable } from '@/features/campaign-workspace/setup-store'
import { designDb } from '@/features/client-design/store'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { textShareOneIn, type PlannedSlot } from '@/features/strategy/plan'
import { inTime } from './in-time'
import {
  angleLayouts,
  angleNamed,
  angleRoles,
  approvedAngle,
  nextAngles,
  pickAngle,
  type AngledEmail,
  type ApprovedAngle
} from './pick'
import { readAngles } from './read'
import { angleDb } from './store'
import type { Angle } from './view'
import { angleProblem } from './words'

/**
 * ANGLE-002: gives an email its one approved angle and remembers it. Every
 * function here answers null or its input unchanged when the brand has no
 * approved angle, and when anything fails: an angle never holds up an email.
 */
type Db = SupabaseClient<Database>

/** The emails looked back and ahead for the mix and the neighbours. */
const timelineEmails = 60
const usesRead = 100
/** Longer than this and the emails are made without: nobody waits for it. */
const angleMs = 6_000

type Use = {
  key: string
  /** When it is sent now; null without a date. */
  at: string | null
  angleId: string | null
  seq: number
  /** Deleted, or its setup was never sent off: it is no email any more. */
  gone: boolean
}
type AngleState = {
  /** The approved ones, best proven first. */
  approved: Angle[]
  decidedAt: ReadonlyMap<string, string>
  /** The emails GROS decided, the last decision first. */
  uses: Use[]
  latest: number
  /** Emails already sent, with the angle the reader found. */
  sent: AngledEmail[]
  /** The angled emails of the 15-day plan, with their local day. */
  planned: (AngledEmail & { day: string })[]
}

/** Null when it could not be read: nothing is shown or done then. */
export async function hasApprovedAngle(
  db: Db,
  tenantId: string
): Promise<boolean | null> {
  try {
    const read = await angleDb(db)
      .from('brand_angles')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('state', 'approved')
      .limit(1)
    if (read.error) throw read.error
    return read.data.length > 0
  } catch (error) {
    return failed(error)
  }
}

/** Null when the brand has no approved angle: one small read, no more. */
async function readAngleState(db: Db, t: string): Promise<AngleState | null> {
  const m = angleDb(db)
  const approved = await m
    .from('brand_angles')
    .select('id,decided_at')
    .eq('tenant_id', t)
    .eq('state', 'approved')
    .limit(60)
  if (approved.error) throw approved.error
  if (!approved.data.length) return null
  // The decisions first: one made after this read is refused by the database.
  const uses = await m
    .from('brand_angle_uses')
    .select('use_key,angle_id,send_at,seq')
    .eq('tenant_id', t)
    .order('seq', { ascending: false })
    .limit(usesRead)
  if (uses.error) throw uses.error
  const [{ angles }, sent, planned, current] = await Promise.all([
    readAngles(db, t),
    m
      .from('klaviyo_campaigns')
      .select('send_at,angle_id')
      .eq('tenant_id', t)
      .eq('status', 'sent')
      .not('angle_read_at', 'is', null)
      .not('send_at', 'is', null)
      .order('send_at', { ascending: false })
      .limit(timelineEmails),
    plannedEmails(db, t),
    emailsNow(
      db,
      t,
      uses.data.map((u) => u.use_key)
    )
  ])
  if (sent.error) throw sent.error
  return {
    approved: angles.filter((a) => a.state === 'approved'),
    decidedAt: new Map(
      approved.data.map((a) => [a.id, a.decided_at ?? ''] as const)
    ),
    uses: uses.data.map((u) => ({
      key: u.use_key,
      at: current.sendAt.get(u.use_key) ?? u.send_at,
      angleId: u.angle_id,
      seq: u.seq,
      gone: current.gone.has(u.use_key)
    })),
    latest: uses.data[0]?.seq ?? 0,
    sent: sent.data.map((e) => ({
      at: e.send_at,
      angleId: e.angle_id,
      picked: false
    })),
    planned
  }
}

/** Where the decided emails stand now: the owner moves and deletes them. */
async function emailsNow(db: Db, t: string, keys: readonly string[]) {
  const sendAt = new Map<string, string>()
  const gone = new Set<string>()
  const ids = (kind: string) => [
    ...new Set(
      keys.flatMap((k) => (k.startsWith(`${kind}:`) ? [k.split(':')[1]!] : []))
    )
  ]
  const [jobIds, setupIds] = [ids('design'), ids('setup')]
  const [jobs, setups] = await Promise.all([
    jobIds.length
      ? designDb(db)
          .from('client_design_jobs')
          .select('id,campaign_id')
          .eq('tenant_id', t)
          .in('id', jobIds)
      : null,
    setupIds.length
      ? setupTable(db)
          .select('id,state,result')
          .eq('tenant_id', t)
          .in('id', setupIds)
      : null
  ])
  const campaignIds = (jobs?.data ?? []).map((j) => j.campaign_id)
  /** The card a setup's email became on the campaigns page. */
  const cards = new Map<string, string>()
  for (const setup of setups?.data ?? []) {
    const made = setupResultSchema.safeParse(setup.result)
    for (const job of made.success ? made.data.jobs : [])
      cards.set(`setup:${setup.id}:${job.index}`, job.id)
  }
  const cardIds = [...campaignIds, ...cards.values()]
  const [campaigns, deliveries, removed] = await Promise.all([
    campaignIds.length
      ? campaignTable(db)
          .select('id,send_at')
          .eq('tenant_id', t)
          .in('id', campaignIds)
      : null,
    cards.size
      ? deliveryDb(db)
          .from('build_delivery_jobs')
          .select('build_id,send_at')
          .eq('tenant_id', t)
          .in('build_id', [...cards.values()])
      : null,
    cardIds.length
      ? removalDb(db)
          .from('campaign_list_removals')
          .select('card_id')
          .eq('tenant_id', t)
          // Klaviyo did not confirm it: the email may still be sent.
          .neq('state', 'blocked')
          .in('card_id', cardIds)
      : null
  ])
  const error =
    jobs?.error ??
    setups?.error ??
    campaigns?.error ??
    deliveries?.error ??
    removed?.error
  if (error) throw error
  const deleted = new Set((removed?.data ?? []).map((r) => r.card_id))
  const dates = new Map([
    ...(campaigns?.data ?? []).map((c) => [c.id, c.send_at] as const),
    ...(deliveries?.data ?? []).map((d) => [d.build_id, d.send_at] as const)
  ])
  for (const job of jobs?.data ?? []) {
    const date = dates.get(job.campaign_id)
    if (date) sendAt.set(`design:${job.id}`, date)
    if (deleted.has(job.campaign_id)) gone.add(`design:${job.id}`)
  }
  for (const key of keys.filter((k) => k.startsWith('setup:'))) {
    const card = cards.get(key)
    const date = card && dates.get(card)
    if (date) sendAt.set(key, date)
    if (!card || deleted.has(card)) gone.add(key)
  }
  return { sendAt, gone }
}

/** The angled emails of the 15-day plan on the calendar now. */
async function plannedEmails(
  db: Db,
  t: string
): Promise<AngleState['planned']> {
  const [run, tenant] = await Promise.all([
    db
      .from('strategy_runs')
      .select('plan')
      .eq('tenant_id', t)
      .eq('state', 'planned')
      // A campaign setup saves its emails the same way; they are in the uses.
      .neq('pulse->>summary', setupPlanSummary)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.from('tenants').select('timezone').eq('id', t).maybeSingle()
  ])
  const error = run.error ?? tenant.error
  if (error) throw error
  const slots = (run.data?.plan as { slots?: unknown } | null)?.slots
  if (!Array.isArray(slots)) return []
  return slots.flatMap((s: unknown) => {
    const slot = s as {
      date?: unknown
      time?: unknown
      approvedAngle?: { id?: unknown }
    } | null
    const id = slot?.approvedAngle?.id
    // One planned without an angle may never be made: it stands between none.
    if (typeof id !== 'string') return []
    return [
      {
        at: slotInstant(
          `${String(slot!.date)}T${String(slot!.time)}`,
          tenant.data?.timezone ?? 'UTC'
        ),
        angleId: id,
        picked: true,
        day: String(slot!.date)
      }
    ]
  })
}

/** Every other email: decided, sent, or on the 15-day plan. */
const timelineOf = (state: AngleState, but?: string): AngledEmail[] => [
  ...state.uses
    .filter((u) => u.key !== but && !u.gone)
    .map((u) => ({ at: u.at, angleId: u.angleId, picked: true })),
  ...state.sent,
  ...state.planned
]

const slotInstant = (local: string, timezone: string) =>
  localTimeCandidates(local, timezone)[0] ?? `${local}:00Z`

const code = (error: unknown) =>
  String((error as { code?: unknown } | null)?.code ?? 'angle_error').slice(
    0,
    60
  )
const failed = (error: unknown) => {
  logger.warn('Approved angle not used', { code: code(error) })
  return null
}

export type EmailUse = {
  tenantId: string
  /** `design:<job>` or `setup:<setup>:<message>`. */
  key: string
  /** Null: it has no date yet. */
  sendAt: string | null
  audience: string | null
  /** The lead product's title. */
  product: string | null
  /** The titles of what the store sells: all of them. */
  catalog: readonly string[]
  /**
   * What the owner asked for this email himself: it wins. Only an approved
   * angle he names is kept then.
   */
  ownerWords?: string | null
  /** Its fixed format; missing when the design decides how to show an angle. */
  format?: 'designed' | 'text'
  /** When the campaign was planned: one older than the approval stays as it is. */
  plannedAt?: string | null
}
/** `words`: the angle as the email says it, the owner's own when he named it. */
export type EmailAngle = { approved: ApprovedAngle; words: string }

/** The approved angle that fits one email now. Undefined: leave it alone. */
function angleNow(state: AngleState, use: EmailUse) {
  const own = state.uses.find((u) => u.key === use.key)
  const since = use.plannedAt ? Date.parse(use.plannedAt) : Infinity
  const angles = state.approved.filter(
    (a) =>
      a.id === own?.angleId ||
      Date.parse(state.decidedAt.get(a.id) ?? '') <= since
  )
  // Planned before any angle was approved: nothing about it changes.
  if (!angles.length) return undefined
  const said = use.ownerWords?.trim()
  if (said) {
    const named = angleNamed(said, angles)
    const role = named && angleRoles(angles).get(named.id)
    return named && role
      ? { approved: approvedAngle({ angle: named, role }), words: said }
      : null
  }
  const picked = pickAngle({
    angles,
    email: {
      sendAt: use.sendAt,
      audience: use.audience,
      product: use.product
    },
    catalog: use.catalog,
    keep: own?.angleId,
    // A founder's reason is a plain letter; the others need a design.
    suits: (a) =>
      !use.format ||
      a.kind === 'other' ||
      (a.kind === 'founder') === (use.format === 'text'),
    timeline: timelineOf(state, use.key)
  })
  return (
    picked && { approved: approvedAngle(picked), words: picked.angle.words }
  )
}

/**
 * One approved angle for each email, in the order given, saved so the next
 * one differs. Null: that email is made as it is today. The angles are read
 * once; the first failure, or the time limit, ends it for the rest.
 */
export async function anglesForEmails(
  db: Db,
  uses: readonly EmailUse[]
): Promise<(EmailAngle | null)[]> {
  const made: (EmailAngle | null)[] = uses.map(() => null)
  let stopped = false
  const decide = async () => {
    let state: AngleState | null = null
    const mine = new Map<string, Use>()
    let tries = 0
    for (let i = 0; i < uses.length && !stopped;) {
      const use = uses[i]!
      if (!state) {
        state = await readAngleState(db, use.tenantId)
        if (!state) return
        // A setup counts once it is sent off: its own emails do already.
        for (const u of state.uses) if (mine.has(u.key)) u.gone = false
      }
      const angle = angleNow(state, use)
      if (angle === undefined) {
        i++
        continue
      }
      if (stopped) return
      const saved: {
        data: number | null
        error: { code?: string } | null
      } = await angleDb(db).rpc('use_brand_angle', {
        t: use.tenantId,
        p_key: use.key,
        p_angle: angle?.approved.id ?? null,
        p_send_at: use.sendAt,
        expected: state.latest
      })
      if (saved.error) {
        // Another email was decided, or an angle refused, meanwhile: again.
        if (saved.error.code !== 'PT409' || ++tries >= 3) throw saved.error
        state = null
        continue
      }
      const kept: Use = {
        key: use.key,
        at: use.sendAt,
        angleId: angle?.approved.id ?? null,
        seq: saved.data!,
        gone: false
      }
      mine.set(use.key, kept)
      state = {
        ...state,
        uses: [kept, ...state.uses.filter((u) => u.key !== use.key)],
        latest: saved.data!
      }
      made[i++] = angle
      tries = 0
    }
  }
  try {
    await inTime(decide(), angleMs)
  } catch (error) {
    failed(error)
  } finally {
    stopped = true
  }
  return [...made]
}

/** GROS-ASK-003: the angles these emails would get now; saves nothing. */
export async function peekAngles(
  db: Db,
  uses: readonly EmailUse[]
): Promise<(EmailAngle | null)[]> {
  const none = uses.map(() => null)
  const tenant = uses[0]?.tenantId
  if (!tenant) return none
  try {
    const state = await inTime(readAngleState(db, tenant), angleMs)
    return state ? uses.map((use) => angleNow(state, use) ?? null) : none
  } catch (error) {
    failed(error)
    return none
  }
}

/** The same for one email. */
export const angleForEmail = async (db: Db, use: EmailUse) =>
  (await anglesForEmails(db, [use]))[0] ?? null

/**
 * CAMP-NEXT-001: the approved angles in the order the next emails get them,
 * each with its newest email, sent or planned.
 */
export async function anglesNext(
  db: Db,
  tenantId: string
): Promise<{ id: string; words: string; usedAt: string | null }[]> {
  try {
    const state = await readAngleState(db, tenantId)
    // One for some people only waits for an email to them.
    const angles =
      state?.approved.filter((a) => !a.niche && !angleProblem(a.words)) ?? []
    if (!state || !angles.length) return []
    const timeline = timelineOf(state)
    const order = [
      ...nextAngles(angles, timeline, 16),
      ...angles.map((a) => a.id)
    ]
    return [...new Set(order)].flatMap((id) => {
      const angle = angles.find((a) => a.id === id)
      if (!angle) return []
      const used = timeline.flatMap((e) =>
        e.angleId === id && e.at ? [e.at] : []
      )
      return [
        {
          id: angle.id,
          words: angle.words,
          usedAt: used.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null
        }
      ]
    })
  } catch (error) {
    failed(error)
    return []
  }
}

export type ChatAngles = {
  angles: {
    ref: string
    angle: string
    role: ApprovedAngle['role']
    only_for: string | null
    design: string | null
  }[]
  /** The angle of each next email by send date; null: one without. */
  next_in_order: (string | null)[]
}

/** For a plan made in the chat: the approved angles and which come next. */
export async function anglesForChat(
  db: Db,
  tenantId: string
): Promise<ChatAngles | null> {
  try {
    const state = await readAngleState(db, tenantId)
    const angles = state?.approved.filter((a) => !angleProblem(a.words)) ?? []
    if (!state || !angles.length) return null
    const refs = new Map(angles.map((a, i) => [a.id, `A${i + 1}`]))
    const roles = angleRoles(angles)
    return {
      angles: angles.map((a) => ({
        ref: refs.get(a.id)!,
        angle: a.words,
        role: roles.get(a.id)!,
        only_for: a.niche,
        design: angleLayouts[a.kind]?.layout ?? null
      })),
      next_in_order: nextAngles(angles, timelineOf(state), 16).map((id) =>
        id ? refs.get(id)! : null
      )
    }
  } catch (error) {
    return failed(error)
  }
}

/**
 * The 15-day plan's emails, each with its approved angle where one fits its
 * segment, product and format. The design follows the angle: a founder's
 * reason is a plain letter, the others need a designed email.
 */
export async function anglesForPlan(
  db: Db,
  plan: {
    tenantId: string
    timezone: string
    catalog: readonly string[]
    noTextEmails: boolean
  },
  slots: PlannedSlot[]
): Promise<PlannedSlot[]> {
  try {
    const state = await readAngleState(db, plan.tenantId)
    if (!state) return slots
    const start = slots.reduce(
      (first, s) => (s.date < first ? s.date : first),
      '9999'
    )
    // The plan before this one is replaced from this plan's first day on.
    const timeline = timelineOf({
      ...state,
      planned: state.planned.filter((e) => e.day < start)
    })
    const letters = plan.noTextEmails
      ? 0
      : Math.floor(slots.length / textShareOneIn)
    let written = slots.filter((s) => s.format === 'text').length
    const made = [...slots]
    slots
      .map((slot, i) => ({
        slot,
        i,
        at: slotInstant(`${slot.date}T${slot.time}`, plan.timezone)
      }))
      .sort((a, b) => a.at.localeCompare(b.at))
      .forEach(({ slot, i, at }) => {
        const text = slot.format === 'text'
        // A letter of another kind (a question, a story) keeps its own idea.
        const founderLetter = text
          ? !slot.letterKind || slot.letterKind === 'founder_note'
          : written < letters && slot.products.length <= 1
        const picked = pickAngle({
          angles: state.approved,
          email: {
            sendAt: at,
            audience: slot.audience.label,
            product: slot.products[0]?.title ?? null
          },
          catalog: plan.catalog,
          timeline,
          suits: (a) =>
            a.kind === 'founder'
              ? founderLetter
              : !text || (a.kind === 'other' && !slot.letterKind)
        })
        timeline.push({ at, angleId: picked?.angle.id ?? null, picked: true })
        if (!picked) return
        // A plain letter of no kind: the store may have no founder's note.
        const letter = picked.angle.kind === 'founder'
        if (letter && !text) written++
        made[i] = {
          ...slot,
          angle: picked.angle.words,
          approvedAngle: approvedAngle(picked),
          ...(letter ? { format: 'text' as const } : {})
        }
      })
    return made
  } catch (error) {
    failed(error)
    return slots
  }
}
