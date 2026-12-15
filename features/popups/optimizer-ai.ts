import 'server-only'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, cappedAiEnv } from '@/features/ai/setup'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { popupChallengerAgent } from './challenger'
import type { Db } from './lists'
import type { CopyWriter } from './optimizer'

/** One AI call at most this long, inside the optimizer's run. */
const callMs = 20_000

/**
 * POP-AUTO-103: the headline and button words for a test, through the
 * versioned agent runtime (brand memory, prompt versions, run log) and the
 * metered budget ledger. None without a real AI provider: those tests are
 * then skipped (photo, timing and teaser tests need no AI).
 */
export function challengerWriter(
  db: Db,
  env: NodeJS.ProcessEnv = process.env
): CopyWriter | null {
  const setup = aiSetup('copy', env)
  if (!setup.ready || setup.provider === 'fake') return null
  const ledger = new SupabaseBudgetLedger(db)
  const memory = new SupabaseMemoryStore(db)
  const log = new SupabaseRunLog(db)
  return async (input, ctx) => {
    const result = await runAgent(popupChallengerAgent, input, {
      tenantId: ctx.tenantId,
      industry: null,
      callerKey: `popup:${ctx.popupId}:challenger`,
      memory,
      log,
      ai: (call) =>
        runAi(call, {
          ledger,
          env: cappedAiEnv(call.purpose, env, callMs)
        })
    })
    if (!result.ok || result.provider === 'fake') return null
    return result.output.values
  }
}
