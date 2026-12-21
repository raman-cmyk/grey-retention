import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { guardedV9Ledger } from './budget'
import type { V9Context } from './run'

/** Use GROS's existing key and the design's existing accounting group. The
 * caller must come from a workspace-authorized campaign lease. */
export function v9GrosRuntime(
  db: SupabaseClient<Database>,
  design: Pick<
    V9Context,
    | 'tenant'
    | 'design'
    | 'revision'
    | 'referenceEvidence'
    | 'backend'
    | 'executionPolicy'
  >
): V9Context {
  const ledger = new SupabaseBudgetLedger(db)
  const env = { ...process.env, AI_V2_PROVIDER: 'anthropic' }
  const dispatch =
    (preparation?: true): V9Context['ai'] =>
    (call, finishingMicro = 0) =>
      runAi(call, {
        env,
        ledger: guardedV9Ledger(
          ledger,
          db,
          design.tenant,
          design.design,
          finishingMicro
        ),
        timeoutMs: 240000,
        claudePreparation: preparation
      })
  return {
    ...design,
    ai: dispatch(),
    preparationAi: dispatch(true),
    memory: new SupabaseMemoryStore(db),
    log: new SupabaseRunLog(db)
  }
}
