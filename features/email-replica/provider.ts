import 'server-only'
import { aiSetup } from '@/features/ai/setup'
import type { AiCall } from '@/features/agents/runtime'
import type { AiPurpose } from '@/lib/providers/gemini-pricing'
export { replicaRepairNeedsVisuals } from './section-fidelity'

export const replicaVisualModel = 'gemini-3.5-flash-lite' as const

/** Reference structure is already measured and inspected in code. Keep its
 * visual writer on a dedicated priced model instead of the global strategy
 * tier, and do not activate a second provider just because its key exists. */
export function replicaProviderEnv(
  purpose: AiPurpose,
  correction: boolean,
  env: NodeJS.ProcessEnv = process.env
) {
  const setup = aiSetup(purpose, env)
  if (!setup.ready || setup.provider !== 'gemini') return env
  const model =
    (correction ? env.GEMINI_REPLICA_REPAIR_MODEL?.trim() : undefined) ||
    env.GEMINI_REPLICA_MODEL?.trim() ||
    replicaVisualModel
  // Prompt purpose edits cannot accidentally move this workflow back to an
  // expensive planning model. aiSetup still rejects every unpriced override.
  return {
    ...env,
    GEMINI_LABEL_MODEL: model,
    GEMINI_COPY_MODEL: model,
    GEMINI_PLAN_MODEL: model,
    GEMINI_REVIEW_MODEL: model
  }
}

/** Never remove pictures from an initial visual build. On a text-only
 * correction the candidate already contains the saved composition. */
export function replicaProviderCall(
  call: Parameters<AiCall>[0],
  correction: boolean,
  provider: string
): Parameters<AiCall>[0] {
  return correction && provider === 'openai'
    ? { ...call, request: { ...call.request, images: undefined } }
    : call
}
