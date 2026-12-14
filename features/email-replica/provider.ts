import 'server-only'
import type { AiCall } from '@/features/agents/runtime'
import type { AiPurpose } from '@/lib/providers/gemini-pricing'
import {
  resolveDesignChoices,
  type DesignChoice
} from '@/features/ai/design-models'
import { stepProviderEnv } from '@/features/ai/step-env'
export { replicaRepairNeedsVisuals } from './section-fidelity'

/**
 * The reference designer's model. PHOTO-TAG-001: the admin chooses it on
 * the AI page (Design models); without a choice, a deployment setting
 * (`GEMINI_REPLICA_MODEL`, `GEMINI_REPLICA_REPAIR_MODEL`) or the default
 * (Gemini 4 Neon). Global strategy settings never change, and a second
 * provider is never activated just because its key exists.
 */
export function replicaProviderEnv(
  purpose: AiPurpose,
  correction: boolean,
  env: NodeJS.ProcessEnv = process.env,
  choice?: Pick<DesignChoice, 'model'>
) {
  if (choice) return stepProviderEnv(purpose, choice, env)
  // A deployment setting that is not in the price table fails closed in
  // aiSetup, as before; without one, the default model runs.
  const setting =
    (correction ? env.GEMINI_REPLICA_REPAIR_MODEL?.trim() : undefined) ||
    env.GEMINI_REPLICA_MODEL?.trim()
  return stepProviderEnv(
    purpose,
    {
      model:
        setting ||
        resolveDesignChoices([], env)[
          correction ? 'reference_repair' : 'reference_design'
        ].model
    },
    env
  )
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
