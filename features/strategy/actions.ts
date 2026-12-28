'use server'

import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { planningRefusal } from '@/features/credits/data'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { logger } from '@/lib/logger'
import { onboardedStrategyData } from '@/features/onboarding/strategy-data'
import { runStrategyRuns } from './worker'
import {
  strategyAgentsFor,
  strategyAgentsReady,
  strategyBudgetMs
} from './agents'

export type PlanFormState = { error?: string }

const ownerOnly = 'Only this workspace’s owner plans its emails.'

/** Runs this plan's next step right after the reply; the cron picks up the rest. */
function runSoon(run: string) {
  after(async () => {
    const service = createServiceClient()
    if (!service) return
    try {
      // The workspace's own store once onboarding has read enough of it
      // (ONB-057), else the sample store.
      await runStrategyRuns(service, {
        run,
        agents: strategyAgentsFor(service),
        deadline: Date.now() + strategyBudgetMs,
        data: onboardedStrategyData(service)
      })
    } catch (error) {
      logger.error('Plan step could not start', {
        code: (error as { code?: string }).code ?? 'plan_step_error'
      })
    }
  })
}

/** GROS-CREDITS-001: only while the AI team makes the plan. */
async function refusal(
  db: Parameters<typeof planningRefusal>[0],
  context: Parameters<typeof planningRefusal>[1]
) {
  return strategyAgentsReady() ? planningRefusal(db, context) : null
}

function showPlan(): never {
  revalidatePath('/plan')
  revalidatePath('/plan/strategy')
  redirect('/plan/strategy' as Route)
}

/** "Plan next 15 days" (D17): only the workspace's owner starts a plan. */
export async function startPlan(): Promise<PlanFormState> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const db = await createClient()
  if (!db) return { error: 'Planning is unavailable right now.' }
  const refused = await refusal(db, context)
  if (refused) return { error: refused }
  const { data, error } = await db.rpc('start_strategy_run', {
    t: context.tenantId
  })
  if (error || typeof data !== 'string')
    return { error: 'We could not start the plan. Try again.' }
  runSoon(data)
  return showPlan()
}

const pickForm = z.object({
  run: z.uuid(),
  mode: z.enum(['auto', 'none', 'picked']),
  offers: z.array(z.string().min(1).max(120)).max(20)
})

/**
 * The owner's optional offer pick: only the ticked offers, "you choose" or
 * "no offers". Ticks and another choice together are refused rather than
 * guessed: the owner decides which offers run (D17, D20).
 */
export async function pickOffers(
  _state: PlanFormState,
  form: FormData
): Promise<PlanFormState> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = pickForm.safeParse({
    run: form.get('run'),
    mode: form.get('mode'),
    offers: form.getAll('offers')
  })
  if (!parsed.success) return { error: 'Choose how to use your offers.' }
  const { run, mode, offers } = parsed.data
  if (mode === 'picked' && !offers.length)
    return { error: 'Tick at least one offer, or choose another option.' }
  if (mode !== 'picked' && offers.length)
    return {
      error:
        'You ticked offers: choose “Only the offers I tick”, or untick them.'
    }
  const db = await createClient()
  if (!db) return { error: 'Planning is unavailable right now.' }
  const refused = await refusal(db, context)
  if (refused) return { error: refused }
  const { error } = await db.rpc('pick_strategy_offers', {
    t: context.tenantId,
    run,
    pick: mode === 'picked' ? { mode, offers } : { mode }
  })
  // The plan moved on (or its days began): show where it is now.
  if (error?.code === 'PT409') return showPlan()
  if (error)
    return {
      error:
        error.code === '22023'
          ? 'Those offers are not in this plan. Choose again.'
          : 'We could not save your choice. Try again.'
    }
  runSoon(run)
  return showPlan()
}
