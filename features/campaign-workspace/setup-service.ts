import { readSmsDrafts, saveSmsDraft, SmsDraftFailure } from './sms-drafts'
import { exportSmsDraft } from './sms-export'
import { liveSource } from '@/features/klaviyo-push/live'
import { readSmsReadiness } from '@/lib/providers/klaviyo/sms-readiness'
import 'server-only'
import { campaignOpeningReference } from './reference-layout'
import { z } from 'zod'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import type { Json } from '@/lib/supabase/database.types'
import type { ApprovedAngle } from '@/features/angles/pick'
import { inTime } from '@/features/angles/in-time'
import { anglesForEmails, hasApprovedAngle } from '@/features/angles/use'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { ownersAngle } from '@/features/client-design/campaign-direction'
import { storedPlan, storedPulse } from '@/features/strategy/stored'
import {
  setupInputSchema,
  setupPlanSummary,
  setupResultSchema,
  setupNeedOf,
  setupTargetSchema,
  typedBrief,
  type SetupInput,
  type SetupNeedKey,
  type SetupPreview
} from './setup-contract'
import { ownSetup, setupRpc, setupTable, type SetupDb } from './setup-store'
import { prepareSetup, setupOptions } from './setup-prepare'

export const setupRequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('options') }).strict(),
  z.object({ op: z.literal('smsReadiness') }).strict(),
  z.object({ op: z.literal('smsDrafts'), id: z.uuid() }).strict(),
  z
    .object({
      op: z.literal('exportSms'),
      id: z.uuid(),
      revision: z.number().int().positive(),
      confirmed: z.literal(true)
    })
    .strict(),
  z
    .object({
      op: z.literal('checkSmsExport'),
      id: z.uuid(),
      revision: z.number().int().positive()
    })
    .strict(),
  z
    .object({
      op: z.literal('saveSms'),
      id: z.uuid(),
      revision: z.number().int().positive(),
      body: z
        .string()
        .max(1000)
        .regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/u),
      segment: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,64}$/)
        .nullable()
    })
    .strict(),
  z.object({ op: z.literal('list') }).strict(),
  z.object({ op: z.literal('read'), id: z.uuid() }).strict(),
  z
    .object({
      op: z.literal('save'),
      request: z.uuid(),
      id: z.uuid().nullable(),
      revision: z.number().int().nonnegative(),
      input: setupInputSchema
    })
    .strict(),
  z.object({ op: z.literal('preview'), ...setupTargetSchema.shape }).strict(),
  z
    .object({
      op: z.literal('build'),
      ...setupTargetSchema.shape,
      confirmed: z.literal(true)
    })
    .strict(),
  z.object({ op: z.literal('archive'), ...setupTargetSchema.shape }).strict()
])
export class SetupFailure extends Error {
  constructor(
    message: string,
    public status = 400,
    /** What is missing, when the owner can fix it on the spot. */
    public need: SetupNeedKey | null = null
  ) {
    super(message)
  }
}
function commandError(error: { code?: string } | null) {
  if (!error) return
  if (error.code === 'PT409' || error.code === '23505')
    throw new SetupFailure(
      'This setup changed. Reopen the saved version before continuing.',
      409
    )
  if (error.code === '42501')
    throw new SetupFailure('This setup is unavailable in your workspace.', 403)
  throw new SetupFailure(
    'The setup could not be saved. Your existing version is unchanged.',
    503
  )
}
/** Existing build contracts, including registered prompts, budgets, QA, leases and unknown-outcome handling. */
export function setupPlan(
  preview: SetupPreview,
  brief: string,
  /** ANGLE-002: the approved angle of each message that has one, by index. */
  angles: ReadonlyMap<number, ApprovedAngle> = new Map()
) {
  const emails = preview.messages
    .filter((m) => !m.skipped && m.channel !== 'sms' && !m.reference)
    .sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index)
  const groups: (typeof emails)[] = []
  for (const email of emails) {
    const last = groups.at(-1)
    if (
      !last ||
      last.length >= 10 ||
      Date.parse(email.date) - Date.parse(last[0]!.date) > 14 * 86400000
    )
      groups.push([email])
    else last.push(email)
  }
  return {
    batches: groups.map((group) => {
      const start = group[0]!.date,
        end = group.at(-1)!.date
      return {
        plan: storedPlan.parse({
          start,
          end,
          dropped: 0,
          own: true,
          sample: false,
          brief: [],
          notes: [],
          source: { brief: 'code', planner: 'code', critic: 'skipped' },
          slots: group.map((m) => ({
            date: m.date,
            time: m.time,
            emailType: preview.products.length ? 'launch' : 'reminder',
            angle: [
              `${m.title}: ${m.goal}${m.goal === brief ? '' : `. ${brief}`}`,
              angles.get(m.index)?.words
            ]
              .filter(Boolean)
              .join('. Reason to buy: '),
            approvedAngle: angles.get(m.index),
            products: preview.products,
            offer: preview.offer,
            audience: preview.audience,
            ...(m.channel === 'email_text' ? { format: 'text' } : {}),
            ...(m.channel === 'email_text' && !preview.products.length
              ? { ownerMessage: brief }
              : {}),
            why: 'The campaign setup confirmed by the workspace owner.',
            evidence: []
          }))
        }),
        pulse: storedPulse.parse({
          start,
          end,
          offers: preview.offer ? [{ ...preview.offer, until: null }] : [],
          leftOut: [],
          highlights: [],
          summary: setupPlanSummary,
          source: 'code',
          own: true
        }),
        indexes: group.map((m) => m.index)
      }
    })
  }
}
/** A setup never waits longer than this to learn there is an angle. */
const setupReadMs = 3_000
/**
 * ANGLE-002: a reason to buy for each designed or text email the owner gave
 * no idea for himself. A Steal design gets its own when Claude claims it.
 */
async function setupAngles(
  db: SetupDb,
  tenantId: string,
  setup: { id: string; input: SetupInput },
  preview: SetupPreview
) {
  const angles = new Map<number, ApprovedAngle>()
  // GROS-ASK-001: a message without a product sells nothing, so it has no
  // reason to buy.
  if (!preview.products.length) return angles
  // In date order, so each email knows the one before it.
  const emails = preview.messages
    .filter((m) => !m.skipped && m.channel !== 'sms' && !m.reference)
    .sort((a, b) => a.instant.localeCompare(b.instant))
  if (!emails.length) return angles
  // Which product an angle is about is only told by the whole store.
  const store = await inTime(
    hasApprovedAngle(db, tenantId).then((approved) =>
      approved ? listCatalog(db, tenantId, { synthetic: false }) : null
    ),
    setupReadMs
  )
  if (!store) return angles
  const catalog = store.map((p) => p.title)
  const ownerWords = ownersAngle(
    null,
    typedBrief(setup.input, setup.input.brief)
  )
  const made = await anglesForEmails(
    db,
    emails.map((m) => ({
      tenantId,
      key: `setup:${setup.id}:${m.index}`,
      sendAt: m.instant,
      audience: preview.audience.label,
      product: preview.products[0]?.title ?? null,
      catalog,
      ownerWords,
      format: m.channel === 'email_text' ? 'text' : 'designed'
    }))
  )
  made.forEach((angle, i) => {
    if (angle) angles.set(emails[i]!.index, angle.approved)
  })
  return angles
}
export async function campaignSetupRequest(
  raw: unknown,
  context: ClientRequestContext,
  db: SetupDb,
  deps: {
    service: () => SetupDb | null
    kick: (jobs: z.infer<typeof setupResultSchema>['jobs']) => void
  }
) {
  const x = setupRequestSchema.parse(raw)
  if (context.tenantRole !== 'owner')
    throw new SetupFailure(
      'Only the workspace owner manages campaign setups.',
      403
    )
  const t = context.tenantId,
    actor = context.userId
  if (x.op === 'exportSms' || x.op === 'checkSmsExport') {
    try {
      return {
        draft: await exportSmsDraft(db, t, actor, x, {
          service: deps.service,
          client: () => liveSource(db).client(t)
        })
      }
    } catch (e) {
      if (e instanceof SmsDraftFailure)
        throw new SetupFailure(e.message, e.status)
      throw e
    }
  }
  if (x.op === 'saveSms') {
    try {
      return { draft: await saveSmsDraft(db, t, actor, x) }
    } catch (e) {
      if (e instanceof SmsDraftFailure)
        throw new SetupFailure(e.message, e.status)
      throw e
    }
  }
  if (x.op === 'smsReadiness') {
    const client = await liveSource(db).client(t)
    if (!client)
      return {
        sms: {
          configured: false,
          complete: false,
          countries: [],
          reason: 'Connect Klaviyo to check SMS readiness.'
        }
      }
    return { sms: await readSmsReadiness(client) }
  }
  if (x.op === 'options') {
    try {
      return { options: await setupOptions(db, t, deps.service) }
    } catch (e) {
      const need = setupNeedOf(e)
      if (need) throw new SetupFailure((e as Error).message, 409, need)
      throw e
    }
  }
  if (x.op === 'list') {
    const r = await setupTable(db)
      .select('id,revision,state,input,timezone,result,created_at,updated_at')
      .eq('tenant_id', t)
      .eq('actor_id', actor)
      .neq('state', 'archived')
      .order('updated_at', { ascending: false })
      .limit(50)
    if (r.error)
      throw new SetupFailure(
        'Saved setups could not be read. Refresh to retry.',
        503
      )
    return { setups: r.data ?? [] }
  }
  if (x.op === 'save') {
    if ((x.id === null) !== (x.revision === 0))
      throw new SetupFailure('Reopen the current setup before saving.')
    const r = await setupRpc(db)('save_campaign_setup', {
      t,
      request: x.request,
      target: x.id ?? undefined,
      expected: x.revision,
      input: x.input as Json
    })
    commandError(r.error)
    if (typeof r.data !== 'string')
      throw new SetupFailure('The saved setup could not be read.', 503)
    return { setup: await ownSetup(db, t, actor, r.data) }
  }
  const row = await ownSetup(db, t, actor, x.id)
  if (x.op === 'read') {
    const reference =
      row.state === 'draft' && row.input.reference
        ? await campaignOpeningReference(
            t,
            row.input.reference,
            deps.service() ?? db
          ).catch(() => null)
        : null
    return { setup: row, reference }
  }
  if (x.op === 'smsDrafts')
    return { drafts: await readSmsDrafts(db, t, actor, row.id) }
  if (row.revision !== x.revision)
    throw new SetupFailure('This setup changed. Reopen the saved version.', 409)
  if (x.op === 'archive') {
    const r = await setupRpc(db)('archive_campaign_setup', {
      t,
      target: x.id,
      expected: x.revision
    })
    commandError(r.error)
    return { archived: true }
  }
  // Return an accepted submission before checking dates: retries hours later must never create another batch.
  if (row.state === 'submitted' && x.op === 'build')
    return { setup: row, result: setupResultSchema.parse(row.result) }
  if (row.state !== 'draft')
    throw new SetupFailure(
      'This setup has already been submitted or archived.',
      409
    )
  let preview: SetupPreview
  try {
    preview = await prepareSetup(
      db,
      t,
      row.timezone,
      row.input,
      Date.now(),
      deps.service
    )
  } catch (e) {
    throw new SetupFailure(
      e instanceof Error ? e.message : 'Review the current campaign choices.',
      400,
      setupNeedOf(e)
    )
  }
  if (x.op === 'preview') return { preview }
  const service = deps.service()
  if (!service)
    throw new SetupFailure(
      'The background worker is unavailable. Your draft is saved.',
      503
    )
  const plan = setupPlan(
    preview,
    row.input.brief,
    // Never holds the setup: without an answer its emails are as before.
    await setupAngles(service, t, row, preview).catch(() => new Map())
  )
  const r = await setupRpc(service)('submit_client_design_setup', {
    t,
    actor,
    target: row.id,
    expected: row.revision,
    prepared: { preview, plan } as unknown as Json
  })
  commandError(r.error)
  const result = setupResultSchema.parse(r.data)
  deps.kick(result.jobs)
  return { setup: await ownSetup(db, t, actor, row.id), result }
}
