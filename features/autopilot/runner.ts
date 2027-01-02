import 'server-only'
import { runAgent } from '@/features/agents/runtime'
import type { AutopilotPrompts } from '@/features/autopilot-prompts/library'
import { readAutopilotPrompts } from '@/features/autopilot-prompts/read'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { strategyAgentsFor } from '@/features/strategy/agents'
import { worthAnotherTry } from '@/features/email-build/failure-words'
import type { Json } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import {
  claimedRunSchema,
  studySchema,
  type AutopilotItem,
  type ClaimedRun
} from './contracts'
import { waitingDrafts } from './drafts'
import { gatherPlan, NotReady, readItems, upcomingCards } from './gather'
import { makeItem } from './make'
import { giveWay, type Drop, type HandChange } from './hands'
import {
  autopilotPlanner,
  ideasPlan,
  offerGapDays,
  placePlan,
  takenBack,
  withoutTaken,
  type PlanInput
} from './plan'
import { readLook } from './relook'
import { studyOf } from './study'
import { autopilotRpc, type AutopilotDb } from './store'

const minute = 60_000
/** A new look at the days ahead, once a day. */
const planEvery = 20 * 60 * minute
/** Longer than an owner's chat: nobody waits, and the plan is one answer. */
const plannerMs = 60_000
/** One campaign's letter or design needs this much of the visit. */
const makeMs = 90_000
/** Reading fails this often before GROS goes on without it. */
const patience = 6

type Patch = {
  state?: 'reviewing' | 'running'
  study?: Json
  problem?: string | null
  attempts?: number
  wait: number
}

const noPrompts = (
  key: string,
  name: string
): AutopilotPrompts & { version: string } => ({
  text: '',
  version: 'unread',
  industry: { key, name },
  strategies: []
})

/** The planner's plan, else the one code makes; both checked the same way. */
async function planned(
  db: AutopilotDb,
  run: ClaimedRun,
  input: PlanInput,
  prompts: AutopilotPrompts & { version: string }
) {
  const agents = strategyAgentsFor(db, process.env, plannerMs)
  if (agents) {
    const agent = autopilotPlanner(prompts.text)
    const answer = await runAgent(agent, input, {
      tenantId: run.tenant_id,
      industry: prompts.industry.key,
      callerKey: 'autopilot-plan',
      ...agents
    })
    if (answer.ok) {
      const drops = takenBack(answer.output, input)
      return {
        ...placePlan(answer.output, withoutTaken(input, drops)),
        drops,
        version: `${agent.version}|${prompts.version}`
      }
    }
    // Asked again on the next visit; then the store's own ideas do.
    if (run.attempts < 3) throw new Error(`planner_${answer.code}`)
  }
  return {
    ...placePlan(ideasPlan(input), input),
    drops: [] as Drop[],
    version: 'ideas'
  }
}

async function study(db: AutopilotDb, run: ClaimedRun): Promise<Patch> {
  const saved = await readKlaviyoHistory(db, run.tenant_id)
  if (!saved?.live && run.attempts < patience)
    return {
      attempts: run.attempts + 1,
      problem: 'I am still reading your past campaigns in Klaviyo.',
      wait: 10 * minute
    }
  const facts = saved?.live ? studyOf(saved.history) : null
  const [{ today, view }, items] = await Promise.all([
    upcomingCards(
      db,
      {
        tenantId: run.tenant_id,
        userId: run.actor_id,
        timezone: run.timezone
      },
      { worker: true }
    ),
    readItems(db, run.tenant_id)
  ])
  return {
    ...(facts ? { study: facts as Json } : {}),
    // Without drafts there is nothing to ask first.
    state: waitingDrafts(view.cards, items, today).length
      ? 'reviewing'
      : 'running',
    problem: null,
    attempts: 0,
    wait: 0
  }
}

async function work(
  db: AutopilotDb,
  run: ClaimedRun,
  until: number
): Promise<Patch> {
  const due =
    !run.planned_at || Date.parse(run.planned_at) + planEvery < Date.now()
  const items = await readItems(db, run.tenant_id)
  // AUTO-RELOOK-001: what did he change by hand since the last visit?
  const hands = await readLook(db, run, items).catch((e) => {
    logger.warn('autopilot.look_failed', {
      tenantId: run.tenant_id,
      error: e instanceof Error ? e.message.slice(0, 80) : 'unknown'
    })
    return null
  })
  // Klaviyo still works on one of them: look when that is done.
  const later = !!hands?.changes.length && hands.moving && !due
  const changes: HandChange[] = later ? [] : (hands?.changes ?? [])
  const saveLook = async (drops: Drop[]) => {
    if (!hands || later) return
    const r = await autopilotRpc(db)('adjust_autopilot_plan', {
      t: run.tenant_id,
      lease: run.lease_token,
      look: {
        ...hands.look,
        ...(drops.length && hands.retry ? { retry: hands.retry } : {})
      } as unknown as Json,
      drops: drops as unknown as Json,
      days: hands.days as unknown as Json,
      ...(changes.length
        ? { note: { changes: changes.slice(0, 20) } as unknown as Json }
        : {})
    })
    if (!r.error) return
    if (changes.length) throw new Error('autopilot_look_unsaved')
    logger.warn('autopilot.look_unsaved', { tenantId: run.tenant_id })
  }
  if (due || changes.length) {
    const facts = studySchema.safeParse(run.study)
    const gather = (drops: Drop[]) =>
      gatherPlan(
        db,
        run,
        items,
        facts.success ? facts.data : null,
        hands ? { look: hands.look, changes, drops } : undefined
      )
    let { input, industry } = await gather([])
    const drops =
      hands && changes.length
        ? giveWay(hands.look, changes, {
            today: hands.today,
            weekly: input.weekly,
            offerGap: offerGapDays,
            sent: input.taken
          })
        : []
    if (drops.length) ({ input, industry } = await gather(drops))
    let prompts: AutopilotPrompts & { version: string }
    try {
      prompts = await readAutopilotPrompts(db, {
        industry: industry.key,
        words: industry.words
      })
    } catch (e) {
      // The admin's words matter for what goes out: wait for them a while.
      if (run.attempts < 3) throw e
      prompts = noPrompts(industry.key, industry.words)
    }
    input.strategies = prompts.strategies
    const plan =
      input.freeDays.length || input.coming?.length
        ? await planned(db, run, input, prompts)
        : { items: [], held: [], drops: [] as Drop[], version: 'full' }
    // First his changes, in one piece; then the plan that fits them.
    await saveLook([...drops, ...plan.drops])
    const saved = await autopilotRpc(db)('plan_autopilot_items', {
      t: run.tenant_id,
      lease: run.lease_token,
      items: plan.items as unknown as Json,
      held: plan.held as unknown as Json,
      version: plan.version
    })
    if (saved.error) throw new Error('autopilot_plan_unsaved')
  } else await saveLook([])
  // An email that failed is made again here, twice at most; the email worker
  // does the work. Without room for it, he is asked as before.
  const remade = await autopilotRpc(db)('remake_autopilot_emails', {
    t: run.tenant_id,
    lease: run.lease_token,
    codes: [...worthAnotherTry]
  })
  if (remade.error)
    logger.warn('autopilot.remake_refused', {
      tenantId: run.tenant_id,
      error: remade.error.code ?? 'unknown'
    })
  const open = (await readItems(db, run.tenant_id))
    .filter(
      (i) =>
        i.answer === 'planned' && (i.state === 'open' || i.state === 'making')
    )
    .sort((a, b) => (a.day ?? '').localeCompare(b.day ?? ''))
  let left: AutopilotItem[] = open
  for (const item of open) {
    if (Date.now() + makeMs > until) break
    await makeItem(db, run, item, until)
    left = left.filter((i) => i !== item)
  }
  const again = (await readItems(db, run.tenant_id)).some(
    (i) =>
      i.answer === 'planned' && (i.state === 'open' || i.state === 'making')
  )
  return {
    problem: null,
    attempts: 0,
    wait: left.length
      ? 0
      : later
        ? 5 * minute
        : again
          ? 15 * minute
          : 30 * minute
  }
}

/**
 * AUTOPILOT-001: one visit of the worker. It reads the past campaigns, waits
 * for the owner's answers, then plans and makes. It never schedules: that
 * stays with the campaign sweep (`runCampaignAutomation`) and its checks.
 */
export async function runAutopilot(
  db: AutopilotDb,
  options: { tenant?: string; deadline: number }
) {
  const rpc = autopilotRpc(db)
  let visited = 0
  let failed = 0
  // One tenant's fresh state may be ready at once (studied, now running).
  for (let turn = 0; turn < 20; turn++) {
    if (Date.now() + makeMs > options.deadline) break
    const claimed = await rpc('claim_autopilot_run', {
      target: options.tenant
    })
    if (claimed.error) throw new Error('autopilot_unclaimable')
    if (!claimed.data) break
    const run = claimedRunSchema.parse(claimed.data)
    visited++
    let patch: Patch
    try {
      patch =
        run.state === 'studying'
          ? await study(db, run)
          : await work(db, run, options.deadline)
    } catch (e) {
      failed++
      if (!(e instanceof NotReady))
        logger.warn('autopilot.visit_failed', {
          tenantId: run.tenant_id,
          state: run.state,
          error: e instanceof Error ? e.message.slice(0, 80) : 'unknown'
        })
      patch = {
        problem:
          e instanceof NotReady
            ? e.message
            : 'I could not finish my plan. I try again by myself.',
        attempts: run.attempts + 1,
        wait: Math.min(120, 10 * (run.attempts + 1)) * minute
      }
    }
    const { wait, ...rest } = patch
    // A lost lease (he switched to Manual) is no error: there is nothing to save.
    await rpc('save_autopilot_run', {
      t: run.tenant_id,
      lease: run.lease_token,
      patch: {
        ...rest,
        available_at: new Date(Date.now() + wait).toISOString()
      } as Json
    })
  }
  return { visited, failed }
}
