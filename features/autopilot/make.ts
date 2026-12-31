import 'server-only'
import { z } from 'zod'
import { peekAngles } from '@/features/angles/use'
import { designsNaming } from '@/features/campaign-workspace/design-find'
import {
  anyEmailTerms,
  likeTerms
} from '@/features/campaign-workspace/holiday-match'
import { previewLetter } from '@/features/campaign-workspace/letter-preview'
import {
  SetupNeed,
  setupInputSchema,
  setupResultSchema,
  type SetupInput
} from '@/features/campaign-workspace/setup-contract'
import { setupPlan } from '@/features/campaign-workspace/setup-plan'
import { prepareSetup } from '@/features/campaign-workspace/setup-prepare'
import { setupAngles } from '@/features/campaign-workspace/setup-service'
import { setupRpc } from '@/features/campaign-workspace/setup-store'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { runEmailBuilds } from '@/features/email-build/worker'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
import { draftPusherFor } from '@/features/klaviyo-push/live'
import type { Json } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import {
  plannedSchema,
  type AutopilotItem,
  type ClaimedRun,
  type Planned
} from './contracts'
import { autopilotRpc, type AutopilotDb } from './store'

const startedSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().positive(),
  state: z.string(),
  result: z.unknown().nullable()
})
const again = 'This campaign was not made yet. I try again by myself.'
const noWriter =
  'I could not write this one yet. I never send words nobody wrote for you.'

/** A design like it from the library that this store did not use lately. */
async function designFor(db: AutopilotDb, tenant: string, plan: Planned) {
  const terms = likeTerms(plan.words.join(','))
  if (!terms.length) return null
  const [found, used] = await Promise.all([
    designsNaming(terms, anyEmailTerms, { db, tenant, service: db }),
    campaignTable(db)
      .select('reference_id')
      .eq('tenant_id', tenant)
      .order('created_at', { ascending: false })
      .limit(20)
  ])
  const lately = new Set((used.data ?? []).map((r) => r.reference_id))
  return found.items.find((d) => !lately.has(d.id))?.id ?? null
}

const inputOf = (plan: Planned, reference: string | null): SetupInput =>
  setupInputSchema.parse({
    mode: 'single',
    title: plan.title,
    brief: plan.brief,
    date: plan.date,
    time: plan.time,
    channel: reference ? 'email_design' : 'email_text',
    playbook: null,
    intensity: 'balanced',
    productIds: plan.productIds,
    audience: plan.audience,
    offerCode: plan.offer,
    reference,
    references: {},
    skipped: []
  })

/**
 * One planned campaign becomes a real one, by the same steps as "Send an
 * email": a saved setup, the current store checks, then the build. A text
 * email is written first, so a plain fallback letter never goes out.
 */
export async function makeItem(
  db: AutopilotDb,
  run: ClaimedRun,
  item: AutopilotItem,
  until: number
) {
  const rpc = autopilotRpc(db)
  const t = run.tenant_id
  const settle = (card: string | null, problem?: string) =>
    rpc('settle_autopilot_item', {
      t,
      lease: run.lease_token,
      item: item.id,
      card: card ?? undefined,
      problem
    })
  // It ended a visit three times without a word: it never holds up the rest.
  if (item.tries >= 3) return void (await settle(null, item.error ?? again))
  try {
    const plan = plannedSchema.parse(item.plan)
    const reference =
      plan.format === 'design' ? await designFor(db, t, plan) : null
    let input = inputOf(plan, reference)
    const start = async () => {
      const r = await rpc('start_autopilot_item', {
        t,
        lease: run.lease_token,
        item: item.id,
        input: input as unknown as Json
      })
      if (r.error) throw new Error('autopilot_item_changed')
      return startedSchema.parse(r.data)
    }
    let setup = await start()
    // Made on an earlier visit that ended before it was noted.
    let result =
      setup.state === 'submitted' ? setupResultSchema.parse(setup.result) : null
    if (!result) {
      const preview = await prepareSetup(
        db,
        t,
        run.timezone,
        input,
        Date.now(),
        () => db
      )
      if (!reference) {
        const letter = await previewLetter(db, t, {
          request: item.id,
          input,
          preview,
          angles: await setupAngles(
            db,
            t,
            { id: setup.id, input },
            preview,
            peekAngles
          ).catch(() => new Map())
        })
        if (!letter) return void (await settle(null, noWriter))
        input = { ...input, letter }
        setup = await start()
      }
      const plan = setupPlan(
        preview,
        input.brief,
        await setupAngles(db, t, { id: setup.id, input }, preview).catch(
          () => new Map()
        ),
        input.letter
      )
      const sent = await setupRpc(db)('submit_client_design_setup', {
        t,
        actor: run.actor_id,
        target: setup.id,
        expected: setup.revision,
        prepared: { preview, plan } as unknown as Json
      })
      if (sent.error) throw new Error('autopilot_setup_refused')
      result = setupResultSchema.parse(sent.data)
    }
    const job = result.jobs[0]
    if (!job) throw new Error('autopilot_no_job')
    await settle(job.id)
    // The scheduled sweeps carry on with whatever does not fit in this visit.
    if (Date.now() + 65_000 < until)
      try {
        if (job.kind === 'reference') await runReferenceCampaign(db, job.id)
        else
          await runEmailBuilds(db, {
            build: job.id,
            deadline: until,
            pusher: draftPusherFor(db, { deadline: until })
          })
      } catch {
        /* Its own worker keeps the checkpoint. */
      }
  } catch (e) {
    logger.warn('autopilot.make_failed', {
      tenantId: t,
      error: e instanceof Error ? e.message.slice(0, 80) : 'unknown'
    })
    // Its words are for the owner only where the setup wrote them for him.
    await settle(null, e instanceof SetupNeed ? e.message : again)
  }
}
